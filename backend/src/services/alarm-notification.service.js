import prisma from '../config/prisma.js';
import env from '../config/env.js';
import { sendEmail } from './mailer.service.js';

function formatDateTime(value) {
  return new Intl.DateTimeFormat('es-CL', {
    dateStyle: 'short',
    timeStyle: 'medium',
    timeZone: 'America/Santiago'
  }).format(new Date(value));
}

function getAlarmDetails(alarmType, fridge, reading) {
  const details = {
    TEMP_HIGH: ['Temperatura', reading.temperature, `${fridge.tempMin} a ${fridge.tempMax} °C`],
    TEMP_LOW: ['Temperatura', reading.temperature, `${fridge.tempMin} a ${fridge.tempMax} °C`],
    HUM_HIGH: ['Humedad', reading.humidity, `${fridge.humMin} a ${fridge.humMax} %`],
    HUM_LOW: ['Humedad', reading.humidity, `${fridge.humMin} a ${fridge.humMax} %`]
  };

  return details[alarmType] || ['Desconocida', 'N/D', 'N/D'];
}

function getStageLabel(stageMinute) {
  if (stageMinute === 0) return 'Alarma inicial';
  if (stageMinute === 60) return 'Último aviso (60 minutos)';
  return `Recordatorio (${stageMinute} minutos)`;
}

export async function notifyAlarmStage({ alarm, fridge, reading, stageMinute, recipientEmails }) {
  const recipients = recipientEmails
    ? recipientEmails.map((email) => ({ email }))
    : await prisma.alarmRecipient.findMany({
      where: { active: true },
      select: { email: true }
    });

  if (recipients.length === 0) {
    return { sent: false, reason: 'no-active-recipients' };
  }

  const [variable, value, allowedRange] = getAlarmDetails(alarm.type, fridge, reading);
  const durationMinutes = Math.max(
    0,
    Math.round((new Date(reading.recordedAt).getTime() - new Date(alarm.startedAt).getTime()) / 60000)
  );
  const label = getStageLabel(stageMinute);

  await sendEmail({
    to: recipients.map(({ email }) => email),
    subject: `[${label}] ${fridge.name} - ${variable}`,
    priority: 'high',
    source: 'alarm',
    dedupeKey: `alarm:${alarm.id}:stage:${stageMinute}`,
    text: [
      `${label} en Fridge Monitor.`,
      '',
      `Refrigerador: ${fridge.name}`,
      `Ubicación: ${fridge.location || 'No especificada'}`,
      `Variable: ${variable}`,
      `Valor: ${value}`,
      `Rango permitido: ${allowedRange}`,
      `Fecha/hora: ${formatDateTime(reading.recordedAt)}`,
      `Duración de la alarma: ${durationMinutes} minutos`,
      `Tipo: ${alarm.type}`,
      `ID de alarma: ${alarm.id}`
    ].join('\n')
  });

  return { sent: true };
}

async function claimAndSendAlarmStage({ alarm, fridge, reading, stageMinute, recipientEmails }) {
  let claim;
  try {
    claim = await prisma.alarmNotification.create({
      data: { alarmEventId: alarm.id, stageMinute }
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      return { sent: false, reason: 'already-claimed' };
    }
    throw error;
  }

  const notification = await notifyAlarmStage({
    alarm,
    fridge,
    reading,
    stageMinute,
    recipientEmails
  });
  if (!notification.sent) {
    await prisma.alarmNotification.delete({ where: { id: claim.id } });
    return notification;
  }

  if (stageMinute === 0) {
    await prisma.alarmEvent.update({ where: { id: alarm.id }, data: { notified: true } });
  }

  return notification;
}

export async function notifyAlarmCreated({ alarm, fridge, reading, recipientEmails }) {
  return claimAndSendAlarmStage({ alarm, fridge, reading, stageMinute: 0, recipientEmails });
}

export async function processDueAlarmNotifications(now = new Date(), {
  alarmEventId,
  recipientEmails
} = {}) {
  const alarms = await prisma.alarmEvent.findMany({
    where: {
      resolvedAt: null,
      ...(alarmEventId ? { id: alarmEventId } : {})
    },
    include: {
      fridge: true,
      notifications: { select: { stageMinute: true } }
    },
    orderBy: { startedAt: 'asc' }
  });

  let processed = 0;
  const schedule = [...new Set(env.alarmNotificationScheduleMinutes)].sort((a, b) => a - b);

  for (const alarm of alarms) {
    const elapsedMinutes = Math.floor((now.getTime() - alarm.startedAt.getTime()) / 60000);
    const sentStages = new Set(alarm.notifications.map(({ stageMinute }) => stageMinute));
    const stageMinute = schedule.find((stage) => stage <= elapsedMinutes && !sentStages.has(stage));

    if (stageMinute === undefined) continue;

    const reading = await prisma.reading.findFirst({
      where: { fridgeId: alarm.fridgeId, recordedAt: { lte: now } },
      orderBy: { recordedAt: 'desc' }
    });
    if (!reading) continue;

    try {
      const notification = await claimAndSendAlarmStage({
        alarm,
        fridge: alarm.fridge,
        reading,
        stageMinute,
        recipientEmails
      });

      if (notification.sent) processed += 1;
    } catch (error) {
      console.error(`Alarm notification failed for ${alarm.id} stage ${stageMinute}`, error);
    }
  }

  return processed;
}
