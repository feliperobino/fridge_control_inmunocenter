import dotenv from 'dotenv';

dotenv.config();

const DEFAULT_ALARM_NOTIFICATION_SCHEDULE = [0, 5, 10, 20, 30, 40, 50, 60];

export function normalizeAlarmNotificationSchedule(value) {
  const stages = String(value || '')
    .split(',')
    .filter((stage) => stage.trim() !== '')
    .map((stage) => Number(stage.trim()))
    .filter((stage) => Number.isInteger(stage) && stage >= 0 && stage <= 60);

  if (stages.length === 0) {
    return [...DEFAULT_ALARM_NOTIFICATION_SCHEDULE];
  }

  return [...new Set([0, ...stages])]
    .sort((a, b) => a - b)
    .slice(0, DEFAULT_ALARM_NOTIFICATION_SCHEDULE.length);
}

export const env = {
  port: process.env.PORT || 3000,
  databaseUrl: process.env.DATABASE_URL || '',
  ingestApiKey: process.env.INGEST_API_KEY || 'dev-ingest-api-key',
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET || 'dev-access-secret',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || 'dev-refresh-secret',
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  smtpSecure: process.env.SMTP_SECURE === 'true',
  smtpFrom: process.env.SMTP_FROM || 'no-reply@fridge-monitor.local',
  timezone: process.env.TZ || 'UTC',
  ingestTimezone: process.env.INGEST_TIMEZONE || process.env.TZ || 'America/Santiago',
  readingRetentionMonths: Number(process.env.READING_RETENTION_MONTHS || 24),
  alarmNotificationScheduleMinutes: normalizeAlarmNotificationSchedule(
    process.env.ALARM_NOTIFICATION_SCHEDULE_MINUTES
  ),
  alarmNotificationIntervalMinutes: Number(process.env.ALARM_NOTIFICATION_INTERVAL_MINUTES || 1)
};

export default env;