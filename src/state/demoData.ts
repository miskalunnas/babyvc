import { dateKey, formatLongDate } from './time';
import type { CheckIn, DayState, HistoryDay } from './types';

/** Repeated-question counts for the six days before today, oldest first. */
const HISTORY_REPEATS = [1, 0, 2, 1, 3, 2];

function daysBefore(now: Date, days: number): Date {
  const d = new Date(now);
  d.setDate(d.getDate() - days);
  return d;
}

function atClock(now: Date, hours: number, minutes: number): Date {
  const d = new Date(now);
  d.setHours(hours, minutes, 0, 0);
  return d;
}

/** A time earlier today: `minutesAgo` before now, but never before midnight. */
function earlierToday(now: Date, minutesAgo: number): Date {
  const midnight = atClock(now, 0, 0);
  return new Date(Math.max(midnight.getTime(), now.getTime() - minutesAgo * 60000));
}

/** A realistic day for Martha, used on first load and by "Reset demo data". */
export function createDemoState(now: Date = new Date()): DayState {
  const breakfastAt = new Date(Math.min(atClock(now, 8, 40).getTime(), earlierToday(now, 5).getTime()));

  const history: HistoryDay[] = HISTORY_REPEATS.map((repeats, index) => ({
    date: dateKey(daysBefore(now, HISTORY_REPEATS.length - index)),
    repeats,
  }));

  const checkIns: CheckIn[] = [
    {
      id: 'seed-1',
      at: earlierToday(now, 130).toISOString(),
      heard: 'What day is it today?',
      reply: `Today is ${formatLongDate(now)}. You have a calm day ahead.`,
      completedItemIds: [],
      topic: 'orientation',
      mood: 'unsure',
      source: 'local',
    },
    {
      id: 'seed-2',
      at: earlierToday(now, 55).toISOString(),
      heard: 'When is Anna coming over?',
      reply: 'Your daughter Anna is visiting at 4:00 PM with groceries. It will be lovely to have company.',
      completedItemIds: [],
      topic: 'visit',
      mood: 'calm',
      source: 'local',
    },
  ];

  return {
    version: 1,
    date: dateKey(now),
    seniorName: 'Martha',
    items: [
      { id: 'med-morning', kind: 'medication', text: 'Morning pills', time: '08:00', done: false },
      {
        id: 'meal-breakfast',
        kind: 'meal',
        text: 'Breakfast',
        time: '08:30',
        done: true,
        doneAt: breakfastAt.toISOString(),
        doneBy: 'senior',
      },
      { id: 'meal-lunch', kind: 'meal', text: 'Lunch', time: '12:30', done: false },
      {
        id: 'visit-anna',
        kind: 'visit',
        text: 'Your daughter Anna is visiting at 4:00 PM with groceries',
        time: '16:00',
        done: false,
      },
      { id: 'med-evening', kind: 'medication', text: 'Blood pressure pill', time: '18:00', done: false },
    ],
    checkIns,
    history,
  };
}
