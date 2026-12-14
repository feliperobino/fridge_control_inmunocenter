import { randomUUID } from 'node:crypto';
import prisma from '../config/prisma.js';

export const MAX_EMAIL_RECIPIENTS_PER_HOUR = 10;
export const MAX_EMAIL_RECIPIENTS_PER_DAY = 30;

const EMAIL_SEND_LOCK_ID = 741201100;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export async function reserveEmailCapacity({ source, dedupeKey, recipientCount }) {
  if (!Number.isSafeInteger(recipientCount) || recipientCount < 1) {
    throw new Error('A positive recipient count is required to reserve email capacity');
  }

  const reservationKey = dedupeKey || `email:${randomUUID()}`;
  const result = await prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw`
      WITH acquired AS MATERIALIZED (
        SELECT pg_advisory_xact_lock(CAST(${EMAIL_SEND_LOCK_ID} AS BIGINT))
      )
      SELECT 1::INTEGER AS locked FROM acquired
    `;

    const existing = await transaction.emailSendAttempt.findUnique({
      where: { dedupeKey: reservationKey },
      select: { id: true }
    });
    if (existing) {
      return { allowed: false, reason: 'duplicate', attemptId: existing.id };
    }

    const [databaseClock] = await transaction.$queryRaw`SELECT clock_timestamp() AS "now"`;
    const now = new Date(databaseClock.now);
    const hourAgo = new Date(now.getTime() - HOUR_MS);
    const dayAgo = new Date(now.getTime() - DAY_MS);

    await transaction.emailSendAttempt.deleteMany({
      where: { createdAt: { lt: dayAgo } }
    });

    const [hourTotal, dayTotal] = await Promise.all([
      transaction.emailSendAttempt.aggregate({
        where: { createdAt: { gte: hourAgo }, status: { not: 'BLOCKED' } },
        _sum: { recipientCount: true }
      }),
      transaction.emailSendAttempt.aggregate({
        where: { createdAt: { gte: dayAgo }, status: { not: 'BLOCKED' } },
        _sum: { recipientCount: true }
      })
    ]);

    const hourlyRecipients = hourTotal._sum.recipientCount || 0;
    const dailyRecipients = dayTotal._sum.recipientCount || 0;
    let reason;
    if (hourlyRecipients + recipientCount > MAX_EMAIL_RECIPIENTS_PER_HOUR) {
      reason = 'hourly-limit';
    } else if (dailyRecipients + recipientCount > MAX_EMAIL_RECIPIENTS_PER_DAY) {
      reason = 'daily-limit';
    }

    const attempt = await transaction.emailSendAttempt.create({
      data: {
        dedupeKey: reservationKey,
        source,
        recipientCount,
        status: reason ? 'BLOCKED' : 'RESERVED',
        createdAt: now
      },
      select: { id: true }
    });

    return {
      allowed: !reason,
      reason,
      attemptId: attempt.id,
      hourlyRecipients,
      dailyRecipients
    };
  }, { isolationLevel: 'ReadCommitted' });

  if (!result.allowed && result.reason !== 'duplicate') {
    console.warn(
      `[email-cap] blocked source=${source} reason=${result.reason} recipients=${recipientCount}`
    );
  }

  return result;
}
