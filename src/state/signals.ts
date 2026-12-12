import type { CheckIn, Topic } from './types';

export interface TopicRepeat {
  topic: Topic;
  /** How many times a question on this topic was asked today. */
  asked: number;
}

export interface RepeatStats {
  /** Questions beyond the first on each topic, summed. */
  total: number;
  /** Topics asked about more than once, most asked first. */
  repeatedTopics: TopicRepeat[];
}

/**
 * The memory signal: how often the same kind of question came back today.
 * Statements that completed something ("I took my pills") and small talk are not questions,
 * so they are left out.
 */
export function repeatStats(checkIns: CheckIn[]): RepeatStats {
  const asked = new Map<Topic, number>();
  for (const checkIn of checkIns) {
    if (checkIn.topic === 'other' || checkIn.completedItemIds.length > 0) continue;
    asked.set(checkIn.topic, (asked.get(checkIn.topic) ?? 0) + 1);
  }
  const repeatedTopics = [...asked.entries()]
    .filter(([, count]) => count > 1)
    .map(([topic, count]) => ({ topic, asked: count }))
    .sort((a, b) => b.asked - a.asked);
  const total = repeatedTopics.reduce((sum, t) => sum + (t.asked - 1), 0);
  return { total, repeatedTopics };
}
