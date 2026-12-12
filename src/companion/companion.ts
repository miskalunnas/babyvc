import { formatNowLabel } from '../state/time';
import { MOODS, TOPICS } from '../state/types';
import type { CompanionRequest, CompanionResult, DayState } from '../state/types';
import { localReply } from './localEngine';

/** How long to wait for Claude before answering with the built-in engine instead. */
const CLAUDE_TIMEOUT_MS = 4000;
/** Earlier exchanges are sent only if they are this recent, so short follow-ups make sense. */
const RECENT_WINDOW_MS = 10 * 60 * 1000;
const RECENT_TURNS = 3;

function isResult(value: unknown): value is CompanionResult {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<CompanionResult>;
  return (
    typeof v.reply === 'string' &&
    v.reply.trim().length > 0 &&
    Array.isArray(v.completedItemIds) &&
    v.completedItemIds.every((id) => typeof id === 'string') &&
    TOPICS.includes(v.topic as CompanionResult['topic']) &&
    MOODS.includes(v.mood as CompanionResult['mood'])
  );
}

async function askClaude(utterance: string, state: DayState, now: Date): Promise<CompanionResult> {
  const request: CompanionRequest = {
    utterance,
    seniorName: state.seniorName,
    nowLabel: formatNowLabel(now),
    items: state.items,
    recent: state.checkIns
      .filter((c) => now.getTime() - new Date(c.at).getTime() < RECENT_WINDOW_MS)
      .slice(-RECENT_TURNS)
      .map((c) => ({ heard: c.heard, reply: c.reply })),
  };

  const response = await fetch('/api/companion', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(CLAUDE_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Companion API answered ${response.status}`);

  const result: unknown = await response.json();
  if (!isResult(result)) throw new Error('Companion API returned an unexpected shape');
  return { ...result, source: 'claude' };
}

/**
 * Answers one thing the senior said. Tries Claude first; if there is no key, no network, an error
 * or a slow response, the built-in engine answers instead, so the senior always gets a reply.
 */
export async function ask(utterance: string, state: DayState, now: Date = new Date()): Promise<CompanionResult> {
  try {
    return await askClaude(utterance, state, now);
  } catch {
    return localReply(utterance, state, now);
  }
}
