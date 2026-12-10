import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/config/prisma.js', () => ({
  default: {
    alarmEvent: { findMany: vi.fn(), update: vi.fn() },
    alarmNotification: { create: vi.fn(), delete: vi.fn() },
    alarmRecipient: { findMany: vi.fn() },
    reading: { findFirst: vi.fn() }
  }
}));

vi.mock('../src/services/mailer.service.js', () => ({
  sendEmail: vi.fn()
}));

import prisma from '../src/config/prisma.js';
import { normalizeAlarmNotificationSchedule, default as env } from '../src/config/env.js';
import {
  notifyAlarmCreated,
  processDueAlarmNotifications
} from '../src/services/alarm-notification.service.js';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('alarm notification schedule', () => {
  it('uses the bounded escalation schedule through the one-hour mark', () => {
    expect(env.alarmNotificationScheduleMinutes).toEqual([0, 5, 10, 20, 30, 40, 50, 60]);
    expect(env.alarmNotificationScheduleMinutes.at(-1)).toBe(60);
  });

  it('does not define stages after one hour by default', () => {
    expect(env.alarmNotificationScheduleMinutes.every((minutes) => minutes <= 60)).toBe(true);
  });

  it('always includes the initial stage and caps configured schedules at eight stages', () => {
    expect(normalizeAlarmNotificationSchedule('10, 0, 1, 2, 3, 4, 5, 6, 60, 90'))
      .toEqual([0, 1, 2, 3, 4, 5, 6, 10]);
  });

  it('does not retry a claimed stage after an ambiguous SMTP failure', async () => {
    const smtpError = new Error('SMTP response timed out');
    prisma.alarmRecipient.findMany.mockResolvedValue([{ email: 'ops@example.com' }]);
    prisma.alarmNotification.create
      .mockResolvedValueOnce({ id: 'claim-1' })
      .mockRejectedValueOnce({ code: 'P2002' });
    const { sendEmail } = await import('../src/services/mailer.service.js');
    sendEmail.mockRejectedValueOnce(smtpError);

    const notification = {
      alarm: {
        id: 'alarm-1',
        type: 'TEMP_HIGH',
        startedAt: new Date('2026-08-07T12:00:00.000Z')
      },
      fridge: {
        name: 'Fridge 1',
        location: 'Lab',
        tempMin: 2,
        tempMax: 8,
        humMin: 20,
        humMax: 90
      },
      reading: {
        temperature: 9,
        humidity: 50,
        recordedAt: new Date('2026-08-07T12:00:00.000Z')
      }
    };

    await expect(notifyAlarmCreated(notification)).rejects.toBe(smtpError);
    await expect(notifyAlarmCreated(notification)).resolves.toEqual({
      sent: false,
      reason: 'already-claimed'
    });

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(prisma.alarmNotification.delete).not.toHaveBeenCalled();
  });

  it('sends a test notification only to the explicitly supplied recipient', async () => {
    prisma.alarmNotification.create.mockResolvedValue({ id: 'claim-1' });
    const { sendEmail } = await import('../src/services/mailer.service.js');
    sendEmail.mockResolvedValue({ messageId: 'test-message' });

    await notifyAlarmCreated({
      alarm: {
        id: 'alarm-2',
        type: 'TEMP_HIGH',
        startedAt: new Date('2026-08-07T12:00:00.000Z')
      },
      fridge: {
        name: 'Fridge 1',
        location: 'Lab',
        tempMin: 2,
        tempMax: 8,
        humMin: 20,
        humMax: 90
      },
      reading: {
        temperature: 9,
        humidity: 50,
        recordedAt: new Date('2026-08-07T12:00:00.000Z')
      },
      recipientEmails: ['sistemas@inmunocenter.cl']
    });

    expect(prisma.alarmRecipient.findMany).not.toHaveBeenCalled();
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: ['sistemas@inmunocenter.cl'] })
    );
  });

  it('can scope scheduled test notifications to one alarm event', async () => {
    prisma.alarmEvent.findMany.mockResolvedValue([]);

    await processDueAlarmNotifications(new Date(), {
      alarmEventId: 'alarm-test',
      recipientEmails: ['sistemas@inmunocenter.cl']
    });

    expect(prisma.alarmEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { resolvedAt: null, id: 'alarm-test' }
      })
    );
  });
});
