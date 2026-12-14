import cron from 'node-cron';
import prisma from '../config/prisma.js';

import {
  exportReadingsToCsv,
  exportReadingsToXlsx,
  exportMonthlyPdfReport
} from './export.service.js';
import { getMonthlyReportData } from './reports.service.js';
import { sendReportEmail } from './mailer.service.js';

// HARDCODED TIMEZONE FOR CHILE
const CHILE_TIMEZONE = 'America/Santiago';

const scheduledJobs = new Map();

function isEveryMinute(expressionParts) {
  return expressionParts[0] === '*' && expressionParts[1] === '*' && expressionParts.slice(2).every((part) => part === '*');
}

function isEveryHour(expressionParts) {
  return expressionParts[1] === '*' && expressionParts.slice(2).every((part) => part === '*');
}

function isDaily(expressionParts) {
  return expressionParts[2] === '*' && expressionParts[3] === '*' && expressionParts[4] === '*';
}

function getRangeForCronExpression(cronExpression, now = new Date()) {
  const parts = cronExpression.trim().split(/\s+/);

  if (parts.length !== 5) {
    return getLast24HoursRange(now);
  }

  if (isEveryMinute(parts)) {
    const to = new Date(now);
    const from = new Date(to);
    from.setMinutes(from.getMinutes() - 1);
    return { from, to };
  }

  if (isEveryHour(parts)) {
    const to = new Date(now);
    const from = new Date(to);
    from.setHours(from.getHours() - 1);
    return { from, to };
  }

  if (isDaily(parts)) {
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const from = new Date(end);
    from.setDate(from.getDate() - 1);
    return { from, to: end };
  }

  return getLast24HoursRange(now);
}

function getLast24HoursRange(now = new Date()) {
  const to = new Date(now);
  const from = new Date(to);
  from.setHours(from.getHours() - 24);
  return { from, to };
}

async function buildAttachment(schedule, from, to) {
  // Si el reporte programado es de formato PDF, genera el nuevo Reporte Mensual PDF de 2 páginas
  if (schedule.format === 'PDF') {
    const reportData = await getMonthlyReportData(to);
    const { buffer, filename, contentType } = await exportMonthlyPdfReport(reportData);

    return {
      filename,
      content: buffer,
      contentType
    };
  }

  // Para CSV o XLSX mantiene la exportación de lecturas según el rango seleccionado
  const exportFn = schedule.format === 'XLSX' ? exportReadingsToXlsx : exportReadingsToCsv;
  const result = await exportFn('all', from.toISOString(), to.toISOString(), {
    fridgeIds: schedule.fridgeIds
  });

  return {
    filename: result.filename,
    content: result.buffer,
    contentType: result.contentType
  };
}

export async function executeReportSchedule(schedule, now = new Date()) {
  if (!schedule || !schedule.active) {
    return null;
  }

  const { from, to } = getRangeForCronExpression(schedule.cronExpression, now);
  const attachment = await buildAttachment(schedule, from, to);

  await sendReportEmail({
    to: schedule.recipients,
    subject: `Reporte ${schedule.name}`,
    text: `Adjunto encontrará el reporte programado: ${schedule.name}`,
    attachments: [attachment],
    source: 'report',
    dedupeKey: `report:${schedule.id}:${Math.floor(now.getTime() / 60000)}`
  });

  return { from, to, attachment };
}

export async function reloadReportSchedules() {
  for (const job of scheduledJobs.values()) {
    job.stop();
  }

  scheduledJobs.clear();

  const schedules = await prisma.reportSchedule.findMany({
    where: { active: true },
    orderBy: { createdAt: 'asc' }
  });

  for (const schedule of schedules) {
    const job = cron.schedule(
      schedule.cronExpression,
      async () => {
        executeReportSchedule(schedule).catch((error) => {
          // eslint-disable-next-line no-console
          console.error(`Report schedule ${schedule.id} failed`, error);
        });
      },
      { timezone: CHILE_TIMEZONE }
    );

    scheduledJobs.set(schedule.id, job);
  }

  return scheduledJobs.size;
}

export function stopAllReportScheduleJobs() {
  for (const job of scheduledJobs.values()) {
    job.stop();
  }

  scheduledJobs.clear();
}