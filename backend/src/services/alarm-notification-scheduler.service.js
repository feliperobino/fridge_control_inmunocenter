import cron from 'node-cron';
import env from '../config/env.js';
import { processDueAlarmNotifications } from './alarm-notification.service.js';

let job;

export function initAlarmNotificationScheduler() {
  if (job) return;

  const intervalMinutes = Number.isInteger(env.alarmNotificationIntervalMinutes)
    ? Math.min(59, Math.max(1, env.alarmNotificationIntervalMinutes))
    : 1;
  const expression = intervalMinutes === 1 ? '* * * * *' : `*/${intervalMinutes} * * * *`;

  job = cron.schedule(expression, () => {
    processDueAlarmNotifications().catch((error) => {
      console.error('Alarm notification scheduler failed', error);
    });
  }, { timezone: 'America/Santiago' });

  console.log(`Alarm notification scheduler initialized (cada ${intervalMinutes} minuto(s))`);
}

export function stopAlarmNotificationScheduler() {
  job?.stop();
  job = undefined;
}
