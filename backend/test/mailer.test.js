import { beforeEach, describe, expect, it, vi } from 'vitest';

const { sendMail, reserveEmailCapacity, updateAttempt } = vi.hoisted(() => ({
  sendMail: vi.fn(),
  reserveEmailCapacity: vi.fn(),
  updateAttempt: vi.fn()
}));

vi.mock('nodemailer', () => ({
  default: {
    createTransport: vi.fn(() => ({ sendMail }))
  }
}));

vi.mock('../src/config/prisma.js', () => ({
  default: {
    emailSendAttempt: { update: updateAttempt }
  }
}));

vi.mock('../src/services/email-send-cap.service.js', () => ({
  reserveEmailCapacity
}));

import { sendEmail } from '../src/services/mailer.service.js';

beforeEach(() => {
  vi.clearAllMocks();
  reserveEmailCapacity.mockResolvedValue({ allowed: true, attemptId: 'attempt-1' });
  sendMail.mockResolvedValue({ messageId: 'message-1' });
  updateAttempt.mockResolvedValue({});
});

describe('mailer cap enforcement', () => {
  it('reserves capacity by unique recipient count before sending', async () => {
    await sendEmail({
      to: ['ops@example.com', ' OPS@example.com ', 'qa@example.com'],
      subject: 'Test',
      text: 'Body',
      source: 'report',
      dedupeKey: 'report:1:minute:1'
    });

    expect(reserveEmailCapacity).toHaveBeenCalledWith({
      source: 'report',
      dedupeKey: 'report:1:minute:1',
      recipientCount: 2
    });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'OPS@example.com,qa@example.com' })
    );
    expect(updateAttempt).toHaveBeenCalledWith({
      where: { id: 'attempt-1' },
      data: { status: 'SENT' }
    });
  });

  it('never contacts SMTP when capacity is denied', async () => {
    reserveEmailCapacity.mockResolvedValue({
      allowed: false,
      reason: 'hourly-limit'
    });

    await expect(sendEmail({
      to: ['ops@example.com'],
      subject: 'Test',
      text: 'Body'
    })).rejects.toThrow('Email send blocked: hourly-limit');

    expect(sendMail).not.toHaveBeenCalled();
  });

  it('fails closed without contacting SMTP when the database reservation fails', async () => {
    reserveEmailCapacity.mockRejectedValue(new Error('database unavailable'));

    await expect(sendEmail({
      to: ['ops@example.com'],
      subject: 'Test',
      text: 'Body'
    })).rejects.toThrow('database unavailable');

    expect(sendMail).not.toHaveBeenCalled();
  });

  it('keeps the send reserved and does not retry if SMTP fails ambiguously', async () => {
    sendMail.mockRejectedValue(new Error('SMTP timeout'));

    await expect(sendEmail({
      to: ['ops@example.com'],
      subject: 'Test',
      text: 'Body'
    })).rejects.toThrow('SMTP timeout');

    expect(updateAttempt).toHaveBeenCalledWith({
      where: { id: 'attempt-1' },
      data: { status: 'FAILED' }
    });
  });
});
