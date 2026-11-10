import dotenv from 'dotenv';

dotenv.config();

const DEFAULT_ALARM_NOTIFICATION_SCHEDULE = [0, 5, 10, 20, 30, 40, 50, 60];
const configuredAlarmSchedule = (process.env.ALARM_NOTIFICATION_SCHEDULE_MINUTES || '')
  .split(',')
  .filter((value) => value.trim() !== '')
  .map((value) => Number(value.trim()))
  .filter((value) => Number.isInteger(value) && value >= 0);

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
  alarmNotificationScheduleMinutes: configuredAlarmSchedule.length > 0
    ? configuredAlarmSchedule
    : DEFAULT_ALARM_NOTIFICATION_SCHEDULE,
  alarmNotificationIntervalMinutes: Number(process.env.ALARM_NOTIFICATION_INTERVAL_MINUTES || 1)
};

export default env;