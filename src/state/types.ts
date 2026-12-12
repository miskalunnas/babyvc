export type ItemKind = 'medication' | 'meal' | 'visit' | 'note';

export interface DayItem {
  id: string;
  kind: ItemKind;
  /** Free text written by the family, e.g. "Anna is visiting at 4:00 PM with groceries". */
  text: string;
  /** 24-hour "HH:MM", used for ordering and for "is it due yet". */
  time?: string;
  done: boolean;
  /** ISO timestamp of when it was marked done. */
  doneAt?: string;
  doneBy?: 'senior' | 'family';
}

export type Topic = 'medication' | 'visit' | 'meal' | 'schedule' | 'orientation' | 'other';
export type Mood = 'calm' | 'cheerful' | 'unsure' | 'anxious';
export type ReplySource = 'claude' | 'local';

export const TOPICS: readonly Topic[] = ['medication', 'visit', 'meal', 'schedule', 'orientation', 'other'];
export const MOODS: readonly Mood[] = ['calm', 'cheerful', 'unsure', 'anxious'];

/** What either reply path (Claude or the local engine) returns for one utterance. */
export interface CompanionResult {
  reply: string;
  completedItemIds: string[];
  topic: Topic;
  mood: Mood;
  source: ReplySource;
}

export interface CheckIn extends CompanionResult {
  id: string;
  /** ISO timestamp. */
  at: string;
  heard: string;
}

export interface HistoryDay {
  /** Local date, "YYYY-MM-DD". */
  date: string;
  repeats: number;
}

export interface DayState {
  version: 1;
  /** Local date this state belongs to, "YYYY-MM-DD". */
  date: string;
  seniorName: string;
  items: DayItem[];
  checkIns: CheckIn[];
  /** Repeated-question counts for the six days before today. */
  history: HistoryDay[];
}

/** Body of POST /api/companion. */
export interface CompanionRequest {
  utterance: string;
  seniorName: string;
  /** Human-readable local date and time, e.g. "Saturday, December 12, 2026, 11:30 AM". */
  nowLabel: string;
  items: DayItem[];
  /** The last few exchanges, oldest first, so short follow-ups like "yes" make sense. */
  recent: { heard: string; reply: string }[];
}
