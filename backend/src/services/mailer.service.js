import nodemailer from 'nodemailer';
import env from '../config/env.js';
import prisma from '../config/prisma.js';
import { reserveEmailCapacity } from './email-send-cap.service.js';

let transporter;

function getTransporter() {
  if (transporter) {
    return transporter;
  }

  if (env.smtpHost) {
    transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpSecure,
      auth: env.smtpUser ? { user: env.smtpUser, pass: env.smtpPass } : undefined
    });
    return transporter;
  }

  transporter = nodemailer.createTransport({ jsonTransport: true });
  return transporter;
}

export async function sendEmail({
  to,
  subject,
  text,
  attachments = [],
  priority = 'normal',
  source = 'application',
  dedupeKey
}) {
  if (!Array.isArray(to) || to.length === 0) {
    throw new Error('Recipients are required');
  }

  const recipients = [...new Map(to.map((recipient) => {
    if (typeof recipient !== 'string' || recipient.trim() === '') {
      throw new Error('Recipients must be non-empty email addresses');
    }
    const normalized = recipient.trim();
    return [normalized.toLowerCase(), normalized];
  })).values()];

  const reservation = await reserveEmailCapacity({
    source,
    dedupeKey,
    recipientCount: recipients.length
  });
  if (!reservation.allowed) {
    throw new Error(`Email send blocked: ${reservation.reason}`);
  }

  const isHighPriority = priority === 'high';

  let info;
  try {
    info = await getTransporter().sendMail({
      from: env.smtpFrom,
      to: recipients.join(','),
      subject,
      text,
      attachments,
      priority,
      headers: isHighPriority
        ? {
            'X-Priority': '1',
            'X-MSMail-Priority': 'High',
            Importance: 'high'
          }
        : undefined
    });
  } catch (error) {
    try {
      await prisma.emailSendAttempt.update({
        where: { id: reservation.attemptId },
        data: { status: 'FAILED' }
      });
    } catch (statusError) {
      console.error(`Failed to update email attempt ${reservation.attemptId}`, statusError);
    }
    throw error;
  }

  await prisma.emailSendAttempt.update({
    where: { id: reservation.attemptId },
    data: { status: 'SENT' }
  });
  return info;
}

export async function sendReportEmail(options) {
  return sendEmail(options);
}