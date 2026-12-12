import { sortByTime } from '../state/items';
import { formatClock, formatLongDate, formatTime, hasTimeInText, minutesNow, minutesOf } from '../state/time';
import type { CompanionResult, DayItem, Mood, Topic } from '../state/types';

/**
 * The built-in reply engine. It answers from today's items with simple keyword matching, so the
 * app works with no API key and no network. It follows the same rules as the Claude prompt:
 * short, warm, grounded in today's notes, and it never remarks that a question was asked before
 * (it keeps no memory of earlier questions at all).
 */

export interface LocalContext {
  seniorName: string;
  items: DayItem[];
}

const MED = /\b(pill|pills|tablet|tablets|medicine|medicines|medication|medications|meds|dose)\b/;
const MEAL = /\b(breakfast|lunch|dinner|supper|meal|meals|eat|eaten|ate|eating|food|hungry|snack)\b/;
const VISIT = /\b(visit|visiting|visits|visitor|visitors|coming|come over|comes|arrive|arrives|arriving|stopping by|drop by|see me)\b/;
const ORIENTATION = /\b(what|which)('s| is)? (the )?(day|date|time|year|month)\b|\btoday's date\b/;
const SCHEDULE = /\b(happening|schedule|plan|plans|planned|agenda|today|next|later|doing|supposed to)\b/;
const ANXIOUS = /\b(scared|afraid|frightened|worried|anxious|lonely|alone|lost|sad|upset|nervous)\b/;
const UNSURE = /\b(confused|don't know|do not know|can't remember|cannot remember|not sure|forgot|forget|forgotten)\b/;
const THANKS = /\b(thank you|thanks)\b/;
const GREETING = /^(hello|hi|hey|good (morning|afternoon|evening))\b|\bhow are you\b/;
const CHEERFUL = /\b(happy|lovely|wonderful|great|glad)\b/;

const QUESTION_START =
  /^(did|have|has|do|does|am|is|are|was|were|when|what|what's|who|who's|where|which|how|can|could|should|shall|will|would|may)\b/;
const DONE_VERB = /\b(took|taken|had|ate|eaten|finished|swallowed)\b/;
const NEGATION = /\b(not|never|haven't|havent|didn't|didnt|forgot|forget|can't|cannot)\b/;

/** Words too common to tell one item from another. */
const GENERIC_WORDS = new Set([
  'the', 'a', 'an', 'my', 'your', 'our', 'his', 'her', 'is', 'are', 'was', 'be', 'at', 'with', 'and', 'or',
  'to', 'for', 'of', 'in', 'on', 'it', 'i', 'me', 'you', 'we', 'she', 'he', 'they', 'them', 'take',
  'taking', 'took', 'taken', 'pill', 'tablet', 'medicine', 'medication', 'meds', 'visit', 'visiting',
  'coming', 'come', 'over', 'today', 'tonight', 'am', 'pm', 'did', 'do', 'does', 'have', 'has', 'had',
  'when', 'what', 'who', 'where', 'how', 'will', 'just', 'some', 'this', 'that', 'time', 'eat', 'ate',
  'eaten', 'not', 'yet', 'if', 'can', 'but', 'so', 'from', 'by', 'there', 'here', 'please', 'tell', 'about',
]);

/** "pills" -> "pill", "Anna's" -> "anna" */
function stem(word: string): string {
  const bare = word.replace(/'s$/, '').replace(/'/g, '');
  return bare.length > 3 && bare.endsWith('s') ? bare.slice(0, -1) : bare;
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^a-z0-9':\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Distinctive words of a text, lightly stemmed so "pills" matches "pill" and "Anna's" matches "Anna". */
function keywords(text: string): string[] {
  return normalize(text)
    .split(' ')
    .filter((word) => !GENERIC_WORDS.has(word))
    .map(stem)
    .filter((word) => word.length > 1 && !/^\d/.test(word) && !GENERIC_WORDS.has(word));
}

/** The item that shares the most distinctive words with what was said, if any. */
function bestMatch(spoken: Set<string>, items: DayItem[]): DayItem | undefined {
  let best: DayItem | undefined;
  let bestScore = 0;
  for (const item of items) {
    const score = keywords(item.text).filter((word) => spoken.has(word)).length;
    if (score > bestScore) {
      best = item;
      bestScore = score;
    }
  }
  return best;
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const TIME_PHRASE = /\s*\b(?:(?:at|by|around)\s+)?\d{1,2}(?:[:.]\d{2})?\s*[ap]\.?m\b\.?|\s*\b(?:at|by|around)\s+\d{1,2}:\d{2}\b/gi;

/** "Take blood pressure pill at 6:00 PM" -> "blood pressure pill" */
function nounPhrase(item: DayItem): string {
  const text = item.text
    .replace(TIME_PHRASE, '')
    .replace(/[.!?]+$/, '')
    .trim()
    .replace(/^(?:please\s+)?(?:take|have|eat)\s+(?:(?:your|the|my|a|an)\s+)?/i, '');
  if (!text) return item.kind === 'meal' ? 'meal' : 'medication';
  return text.charAt(0).toLowerCase() + text.slice(1);
}

const isPlural = (noun: string) => /[^s]s$/.test(noun);
const isAre = (noun: string) => (isPlural(noun) ? 'are' : 'is');

/** The family's note as one spoken sentence, with its time added if the text does not already say it. */
function sentence(item: DayItem): string {
  const text = item.text.trim().replace(/[.!?]+$/, '');
  const withTime = item.time && !hasTimeInText(text) ? `${text} at ${formatClock(item.time)}` : text;
  return `${capitalize(withTime)}.`;
}

/** True when the item's time has arrived. Items with no time count as due. */
function isDue(item: DayItem, now: Date, graceMinutes = 0): boolean {
  const due = minutesOf(item.time);
  return due === null || due <= minutesNow(now) + graceMinutes;
}

function doneTime(item: DayItem): string {
  return item.doneAt ? ` at ${formatTime(new Date(item.doneAt))}` : '';
}

/** A gentle sense of how far away something is: "That is in about 4 hours." */
function relative(item: DayItem, now: Date): string {
  if (item.done) return 'That has already happened today.';
  const due = minutesOf(item.time);
  if (due === null) return '';
  const diff = due - minutesNow(now);
  if (diff >= 75) {
    const halfHours = Math.round(diff / 30);
    const whole = Math.floor(halfHours / 2);
    if (halfHours % 2 === 0) return `That is in about ${whole} hours.`;
    return whole === 1 ? 'That is in about an hour and a half.' : `That is in about ${whole} and a half hours.`;
  }
  if (diff >= 50) return 'That is in about an hour.';
  if (diff >= 10) return `That is in about ${Math.round(diff / 5) * 5} minutes.`;
  if (diff >= -10) return 'That is very soon.';
  return 'That was planned for earlier today.';
}

/** One sentence about a pending item, for "What's happening today?". */
function scheduleSentence(item: DayItem, now: Date): string {
  const noun = nounPhrase(item);
  const due = isDue(item, now);
  if (item.kind === 'medication') {
    if (due) return `Your ${noun} ${isAre(noun)} still waiting for you.`;
    return `Your ${noun} ${isAre(noun)} at ${formatClock(item.time!)}.`;
  }
  if (item.kind === 'meal') {
    if (!item.time) return `${capitalize(noun)} is still to come.`;
    if (due && minutesOf(item.time)! < minutesNow(now) - 30) return `You have not had ${noun} yet.`;
    return `${capitalize(noun)} is at ${formatClock(item.time)}.`;
  }
  return sentence(item);
}

function join(...parts: string[]): string {
  return parts.filter(Boolean).join(' ');
}

export function localReply(utterance: string, context: LocalContext, now: Date = new Date()): CompanionResult {
  const text = normalize(utterance);
  const spoken = new Set(keywords(utterance));
  const name = context.seniorName;
  const items = sortByTime(context.items);
  const meds = items.filter((i) => i.kind === 'medication');
  const meals = items.filter((i) => i.kind === 'meal');
  const visits = items.filter((i) => i.kind === 'visit');

  const mood: Mood = ANXIOUS.test(text)
    ? 'anxious'
    : UNSURE.test(text)
      ? 'unsure'
      : THANKS.test(text) || GREETING.test(text) || CHEERFUL.test(text)
        ? 'cheerful'
        : 'calm';

  const result = (reply: string, topic: Topic, completedItemIds: string[] = []): CompanionResult => ({
    reply,
    topic,
    // Telling the companion that something got done is a small win.
    mood: completedItemIds.length > 0 && mood === 'calm' ? 'cheerful' : mood,
    completedItemIds,
    source: 'local',
  });

  const isQuestion = utterance.includes('?') || QUESTION_START.test(text);
  const saysItIsDone = !isQuestion && DONE_VERB.test(text) && !NEGATION.test(text);

  // "I just took my pills"
  if (saysItIsDone && MED.test(text)) {
    if (meds.length === 0) {
      return result(`Thank you for telling me, ${name}. I do not have any pills written down for today.`, 'medication');
    }
    // Only tick off a pill that is due about now, unless they named a specific one.
    const target = bestMatch(spoken, meds) ?? meds.find((i) => !i.done && isDue(i, now, 60));
    if (target && !target.done) {
      const noun = nounPhrase(target);
      return result(`Wonderful, ${name}. I have noted that you took your ${noun}. Well done.`, 'medication', [target.id]);
    }
    const taken = target ?? [...meds].reverse().find((i) => i.done);
    const next = meds.find((i) => !i.done);
    return result(
      join(
        `Thank you for telling me, ${name}.`,
        taken ? `Your ${nounPhrase(taken)} ${isAre(nounPhrase(taken))} already marked as taken.` : '',
        next?.time ? `Your ${nounPhrase(next)} ${isAre(nounPhrase(next))} for ${formatClock(next.time)}.` : '',
      ),
      'medication',
    );
  }

  // "I ate lunch"
  if (saysItIsDone && MEAL.test(text)) {
    const target = bestMatch(spoken, meals) ?? meals.find((i) => !i.done && isDue(i, now, 90));
    if (target && !target.done) {
      return result(
        `Lovely, ${name}. I have noted that you had ${nounPhrase(target)}. I hope it was tasty.`,
        'meal',
        [target.id],
      );
    }
    if (target) return result(`Thank you, ${name}. Yes, ${nounPhrase(target)} is already marked as done.`, 'meal');
    return result(`That is good to hear, ${name}. Thank you for telling me.`, 'meal');
  }

  // "What day is it?"
  if (ORIENTATION.test(text)) {
    return result(`Today is ${formatLongDate(now)}, ${now.getFullYear()}. The time is ${formatTime(now)}.`, 'orientation');
  }

  // "Did I take my morning pills?"
  if (MED.test(text)) {
    if (meds.length === 0) {
      return result(`I do not have any pills written down for today, ${name}. Your family can add them for you.`, 'medication');
    }
    const target = bestMatch(spoken, meds) ?? meds.find((i) => !i.done && isDue(i, now));
    if (target) {
      const noun = nounPhrase(target);
      if (target.done) {
        return result(`Yes, ${name}. You took your ${noun}${doneTime(target)}. You are all set.`, 'medication');
      }
      if (isDue(target, now)) {
        // State the facts only. Whether to take a late dose is not for the companion to decide.
        return result(
          join(
            `Not yet, ${name}. Your ${noun} ${isAre(noun)} still waiting for you.`,
            target.time ? `${isPlural(noun) ? 'They were' : 'It was'} for ${formatClock(target.time)}.` : '',
          ),
          'medication',
        );
      }
      return result(`Not yet, and that is all right. Your ${noun} ${isAre(noun)} for ${formatClock(target.time!)}.`, 'medication');
    }
    const lastTaken = [...meds].reverse().find((i) => i.done);
    const next = meds.find((i) => !i.done);
    if (lastTaken) {
      const noun = nounPhrase(lastTaken);
      return result(
        join(
          `Yes, you took your ${noun}${doneTime(lastTaken)}.`,
          next?.time
            ? `Your ${nounPhrase(next)} ${isAre(nounPhrase(next))} next, at ${formatClock(next.time)}.`
            : 'You are all set for today.',
        ),
        'medication',
      );
    }
    // Nothing taken and nothing due: `next` exists and has a future time.
    const noun = nounPhrase(next!);
    return result(`It is not time yet, ${name}. Your ${noun} ${isAre(noun)} for ${formatClock(next!.time!)}.`, 'medication');
  }

  // "When is Anna coming over?"
  const namedVisit = bestMatch(spoken, visits);
  if (namedVisit || VISIT.test(text)) {
    if (visits.length === 0) {
      return result(`I do not see a visit written down for today, ${name}. I am here to keep you company.`, 'visit');
    }
    const stillAhead = (v: DayItem) => !v.done && !isDue(v, now, -10);
    const pendingVisits = visits.filter((v) => !v.done);
    // "Who is coming today?" with two visits planned: mention both.
    if (!namedVisit && pendingVisits.length > 1) {
      const [first, second] = pendingVisits;
      return result(
        join(sentence(first), sentence(second), stillAhead(second) ? 'It will be lovely to have company.' : ''),
        'visit',
      );
    }
    const target = namedVisit ?? pendingVisits[0] ?? visits[0];
    return result(
      join(sentence(target), relative(target, now), stillAhead(target) ? 'It will be lovely to have company.' : ''),
      'visit',
    );
  }

  // "Did I eat lunch?"
  if (MEAL.test(text)) {
    if (meals.length === 0) return result(`I do not have any meals written down for today, ${name}.`, 'meal');
    const namedMeal = bestMatch(spoken, meals);
    const nextMeal = meals.find((i) => !i.done);
    if (!namedMeal && !nextMeal) return result(`All the meals on today's list are done, ${name}.`, 'meal');
    // A question ("Did I eat?") is about the latest mealtime; "I am hungry" is about the next meal.
    const latestMeal = isQuestion ? [...meals].reverse().find((i) => isDue(i, now)) : undefined;
    const target = namedMeal ?? latestMeal ?? nextMeal ?? meals[0];
    const noun = nounPhrase(target);
    const notYet = isQuestion ? 'Not yet. ' : '';
    if (target.done) {
      const next = meals.find((i) => !i.done && i.time);
      return result(
        join(`Yes, you had ${noun}${doneTime(target)}.`, next ? `${capitalize(nounPhrase(next))} is at ${formatClock(next.time!)}.` : ''),
        'meal',
      );
    }
    if (!target.time) return result(`${notYet}${capitalize(noun)} is still to come.`, 'meal');
    if (isDue(target, now)) {
      return result(`${notYet}${capitalize(noun)} was planned for ${formatClock(target.time)}. Now is a nice time to eat.`, 'meal');
    }
    return result(`${notYet}${capitalize(noun)} is at ${formatClock(target.time)}.`, 'meal');
  }

  const upcomingVisit = visits.find((v) => !v.done && !isDue(v, now));

  if (mood === 'anxious') {
    return result(
      join(`I am right here with you, ${name}. Take a slow, easy breath.`, upcomingVisit ? sentence(upcomingVisit) : ''),
      'other',
    );
  }

  // Anything else that names something on today's list, e.g. "When does the doctor call?"
  const namedItem = bestMatch(spoken, items);
  if (namedItem) return result(join(sentence(namedItem), relative(namedItem, now)), 'schedule');

  // "What's happening today?"
  if (SCHEDULE.test(text)) {
    const pending = items.filter((i) => !i.done);
    const overdueMeds = pending.filter((i) => i.kind === 'medication' && isDue(i, now));
    const rest = pending.filter((i) => !overdueMeds.includes(i));
    const upNext = [...overdueMeds, ...rest].slice(0, 3);
    if (items.length === 0) {
      return result(`I do not have anything written down for today, ${name}. It looks like a quiet day.`, 'schedule');
    }
    if (upNext.length === 0) {
      return result(`Everything on today's list is done, ${name}. You can relax and enjoy the rest of your day.`, 'schedule');
    }
    return result(upNext.map((i) => scheduleSentence(i, now)).join(' '), 'schedule');
  }

  if (mood === 'unsure') {
    const next = items.find((i) => !i.done && !isDue(i, now));
    return result(
      join(`That is all right, ${name}. I am here to help you remember.`, next ? scheduleSentence(next, now) : ''),
      'other',
    );
  }

  if (THANKS.test(text)) return result(`You are very welcome, ${name}.`, 'other');

  if (GREETING.test(text)) {
    return result(`Hello, ${name}. It is good to hear from you. You can ask me about your day any time.`, 'other');
  }

  return result(
    `I am here with you, ${name}. You can ask me about your pills, your meals, or who is visiting today.`,
    'other',
  );
}
