import { beforeEach, describe, expect, it, vi } from 'vitest';

const { transaction, prisma } = vi.hoisted(() => ({
  transaction: {
    $queryRaw: vi.fn(),
    emailSendAttempt: {
      findUnique: vi.fn(),
      deleteMany: vi.fn(),
      aggregate: vi.fn(),
      create: vi.fn()
    }
  },
  prisma: {
    $transaction: vi.fn()
  }
}));

vi.mock('../src/config/prisma.js', () => ({ default: prisma }));

import {
  MAX_EMAIL_RECIPIENTS_PER_DAY,
  MAX_EMAIL_RECIPIENTS_PER_HOUR,
  reserveEmailCapacity
} from '../src/services/email-send-cap.service.js';

const databaseNow = new Date('2026-12-13T12:00:00.000Z');

beforeEach(() => {
  vi.clearAllMocks();
  transaction.$queryRaw
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ now: databaseNow }]);
  transaction.emailSendAttempt.findUnique.mockResolvedValue(null);
  transaction.emailSendAttempt.deleteMany.mockResolvedValue({ count: 0 });
  transaction.emailSendAttempt.aggregate
    .mockResolvedValueOnce({ _sum: { recipientCount: 0 } })
    .mockResolvedValueOnce({ _sum: { recipientCount: 0 } });
  transaction.emailSendAttempt.create.mockResolvedValue({ id: 'attempt-1' });
  prisma.$transaction.mockImplementation((callback) => callback(transaction));
});

describe('global email send cap', () => {
  it('uses the fixed 10-recipient hourly and 30-recipient daily ceilings', () => {
    expect(MAX_EMAIL_RECIPIENTS_PER_HOUR).toBe(10);
    expect(MAX_EMAIL_RECIPIENTS_PER_DAY).toBe(30);
  });

  it('reserves capacity while holding the shared PostgreSQL advisory lock', async () => {
    const result = await reserveEmailCapacity({
      source: 'alarm',
      dedupeKey: 'alarm:1:stage:0',
      recipientCount: 1
    });

    expect(result).toMatchObject({ allowed: true, attemptId: 'attempt-1' });
    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: 'ReadCommitted' }
    );
    expect(transaction.$queryRaw).toHaveBeenCalledTimes(2);
    expect(transaction.$queryRaw.mock.invocationCallOrder[0])
      .toBeLessThan(transaction.emailSendAttempt.aggregate.mock.invocationCallOrder[0]);
    expect(transaction.emailSendAttempt.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        source: 'alarm',
        recipientCount: 1,
        status: 'RESERVED',
        createdAt: databaseNow
      }),
      select: { id: true }
    });
  });

  it('blocks a request that would exceed the hourly recipient cap', async () => {
    transaction.emailSendAttempt.aggregate
      .mockReset()
      .mockResolvedValueOnce({ _sum: { recipientCount: 9 } })
      .mockResolvedValueOnce({ _sum: { recipientCount: 12 } });

    const result = await reserveEmailCapacity({
      source: 'report',
      dedupeKey: 'report:1:minute:1',
      recipientCount: 2
    });

    expect(result).toMatchObject({ allowed: false, reason: 'hourly-limit' });
    expect(transaction.emailSendAttempt.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: 'BLOCKED', recipientCount: 2 }),
      select: { id: true }
    });
  });

  it('blocks a request that would exceed the daily recipient cap', async () => {
    transaction.emailSendAttempt.aggregate
      .mockReset()
      .mockResolvedValueOnce({ _sum: { recipientCount: 4 } })
      .mockResolvedValueOnce({ _sum: { recipientCount: 30 } });

    const result = await reserveEmailCapacity({
      source: 'report',
      dedupeKey: 'report:1:minute:2',
      recipientCount: 1
    });

    expect(result).toMatchObject({ allowed: false, reason: 'daily-limit' });
    expect(transaction.emailSendAttempt.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: 'BLOCKED' }),
      select: { id: true }
    });
  });

  it('does not count the same idempotency key twice', async () => {
    transaction.emailSendAttempt.findUnique.mockResolvedValue({ id: 'prior-attempt' });

    const result = await reserveEmailCapacity({
      source: 'report',
      dedupeKey: 'report:1:minute:3',
      recipientCount: 1
    });

    expect(result).toMatchObject({
      allowed: false,
      reason: 'duplicate',
      attemptId: 'prior-attempt'
    });
    expect(transaction.emailSendAttempt.aggregate).not.toHaveBeenCalled();
    expect(transaction.emailSendAttempt.create).not.toHaveBeenCalled();
  });

  it('fails closed when the database reservation cannot be made', async () => {
    prisma.$transaction.mockRejectedValue(new Error('database unavailable'));

    await expect(reserveEmailCapacity({
      source: 'alarm',
      dedupeKey: 'alarm:2:stage:0',
      recipientCount: 1
    })).rejects.toThrow('database unavailable');
  });
});
