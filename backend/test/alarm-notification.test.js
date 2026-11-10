import { describe, expect, it } from 'vitest';
import env from '../src/config/env.js';

describe('alarm notification schedule', () => {
  it('uses the bounded escalation schedule through the one-hour mark', () => {
    expect(env.alarmNotificationScheduleMinutes).toEqual([0, 5, 10, 20, 30, 40, 50, 60]);
    expect(env.alarmNotificationScheduleMinutes.at(-1)).toBe(60);
  });

  it('does not define stages after one hour by default', () => {
    expect(env.alarmNotificationScheduleMinutes.every((minutes) => minutes <= 60)).toBe(true);
  });
});
