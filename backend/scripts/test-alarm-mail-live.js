import env from '../src/config/env.js';
import prisma from '../src/config/prisma.js';
import {
  notifyAlarmCreated,
  processDueAlarmNotifications
} from '../src/services/alarm-notification.service.js';

const TEST_EMAIL = 'sistemas@inmunocenter.cl';
const REPEATED_STAGE_ATTEMPTS = 30;

if (!process.argv.includes('--send-live')) {
  throw new Error('Live email test blocked. Re-run with --send-live to confirm real email delivery.');
}

if (!env.smtpHost) {
  throw new Error('SMTP_HOST must be configured to run the live email test.');
}

let fridgeId;
let alarmEventId;
let readingId;

async function run() {
  await prisma.$connect();

  const now = new Date();
  const fridge = await prisma.fridge.create({
    data: {
      name: 'LIVE EMAIL CAP TEST',
      location: 'Temporary test record',
      modbusSlaveId: Math.floor(Math.random() * 1000000000) + 1000000000,
      tempMin: 2,
      tempMax: 8,
      humMin: 20,
      humMax: 90
    }
  });
  fridgeId = fridge.id;

  const alarm = await prisma.alarmEvent.create({
    data: {
      fridgeId,
      type: 'TEMP_HIGH',
      startedAt: new Date(now.getTime() - 61 * 60 * 1000)
    }
  });
  alarmEventId = alarm.id;

  const reading = await prisma.reading.create({
    data: {
      fridgeId,
      temperature: 9,
      humidity: 50,
      recordedAt: now
    }
  });
  readingId = reading.id;

  console.log(`Sending live alarm test to ${TEST_EMAIL}.`);
  console.log(`Configured alarm stages: ${env.alarmNotificationScheduleMinutes.join(', ')}`);

  const recipientEmails = [TEST_EMAIL];
  const initialNotification = await notifyAlarmCreated({
    alarm,
    fridge,
    reading,
    recipientEmails
  });
  if (!initialNotification.sent) {
    throw new Error(`Initial test notification was not sent: ${initialNotification.reason}`);
  }

  let duplicateAttempts = 0;
  for (let attempt = 0; attempt < REPEATED_STAGE_ATTEMPTS; attempt += 1) {
    const result = await notifyAlarmCreated({
      alarm,
      fridge,
      reading,
      recipientEmails
    });
    duplicateAttempts += 1;
    if (result.sent) {
      throw new Error('The initial alarm stage was sent more than once; the cap is not working.');
    }
  }

  let scheduledNotifications = 0;
  let hasMoreDueNotifications = true;
  while (hasMoreDueNotifications) {
    const processed = await processDueAlarmNotifications(now, {
      alarmEventId: alarm.id,
      recipientEmails
    });
    if (processed === 0) {
      hasMoreDueNotifications = false;
    } else {
      scheduledNotifications += processed;
    }
  }

  const totalNotifications = 1 + scheduledNotifications;
  const stageCap = env.alarmNotificationScheduleMinutes.length;
  if (totalNotifications > stageCap) {
    throw new Error(`Email cap exceeded: ${totalNotifications} sends for ${stageCap} configured stages.`);
  }

  console.log(`Duplicate attempts blocked: ${duplicateAttempts}.`);
  console.log(`Notification stages sent: ${totalNotifications}/${stageCap}.`);
}

try {
  await run();
} finally {
  if (readingId) {
    await prisma.reading.deleteMany({ where: { id: readingId } });
  }
  if (alarmEventId) {
    await prisma.alarmEvent.deleteMany({ where: { id: alarmEventId } });
  }
  if (fridgeId) {
    await prisma.fridge.deleteMany({ where: { id: fridgeId } });
  }
  await prisma.$disconnect();
}
