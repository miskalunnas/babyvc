import { minutesOf } from './time';
import type { DayItem, ItemKind } from './types';

/** Items in the order of the day: timed items by time, then untimed ones in the order they were added. */
export function sortByTime(items: DayItem[]): DayItem[] {
  return items
    .map((item, index) => ({ item, index, minutes: minutesOf(item.time) }))
    .sort((a, b) => {
      if (a.minutes === null && b.minutes === null) return a.index - b.index;
      if (a.minutes === null) return 1;
      if (b.minutes === null) return -1;
      return a.minutes - b.minutes || a.index - b.index;
    })
    .map((entry) => entry.item);
}

/** A best guess at what kind of note the family is typing, so they rarely need to pick it by hand. */
export function guessKind(text: string): ItemKind {
  const t = text.toLowerCase();
  if (/\b(pills?|tablets?|medicine|medication|meds|dose|drops|inhaler|vitamins?)\b/.test(t)) return 'medication';
  if (/\b(breakfast|lunch|dinner|supper|meal|snack)\b/.test(t)) return 'meal';
  if (/\b(visit|visiting|visits|coming|comes|arrives?|arriving|stopping by|dropping by)\b/.test(t)) return 'visit';
  return 'note';
}
