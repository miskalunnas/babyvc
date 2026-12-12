import type { IncomingMessage, ServerResponse } from 'node:http';
import Anthropic from '@anthropic-ai/sdk';
// The Vite config loads this file directly, so imports here carry their .ts extension.
import { MOODS, TOPICS } from '../src/state/types.ts';
import type { CompanionRequest, CompanionResult, DayItem, ItemKind, Mood, Topic } from '../src/state/types.ts';
import { buildSystemPrompt } from './systemPrompt.ts';

/**
 * POST /api/companion: turns one utterance plus today's context into a spoken reply, using Claude.
 * It runs inside the Vite server so the API key never reaches the browser.
 * Any non-200 answer makes the browser fall back to its built-in reply engine.
 */

export interface CompanionApiConfig {
  apiKey?: string;
  model?: string;
  /** Override the API endpoint, e.g. for a proxy or a local test server. */
  baseURL?: string;
}

// Fastest current model, and one that accepts a forced tool call (which also skips thinking).
const DEFAULT_MODEL = 'claude-haiku-5-5';
/** Slightly longer than the browser waits before falling back. */
const REQUEST_TIMEOUT_MS = 5000;
const MAX_BODY_BYTES = 64 * 1024;
const ITEM_KINDS: readonly ItemKind[] = ['medication', 'meal', 'visit', 'note'];

const RESPOND_TOOL: Anthropic.Tool = {
  name: 'respond',
  description:
    'Deliver your spoken reply to the person and record what the exchange was about. Call this exactly once for every message. The reply is read aloud and shown as captions; the other fields are shown only to the family, never spoken.',
  input_schema: {
    type: 'object',
    properties: {
      reply: {
        type: 'string',
        description: 'What to say out loud. At most three short sentences of plain, speakable words.',
      },
      completed_item_ids: {
        type: 'array',
        items: { type: 'string' },
        description:
          "Ids of items from today's notes that the person has clearly just said they did. Use an empty array when they asked a question or did not report doing anything.",
      },
      topic: {
        type: 'string',
        enum: [...TOPICS],
        description:
          'What the person was mainly asking or talking about: medication (pills), visit (who is coming and when), meal (food), schedule (the day in general or another planned item), orientation (the day, date or time), or other.',
      },
      mood: {
        type: 'string',
        enum: [...MOODS],
        description:
          'How the person seems, judged only from their words: calm, cheerful, unsure (confused or doubtful), or anxious (worried, frightened or upset). Use calm when there is no clear sign.',
      },
    },
    required: ['reply', 'completed_item_ids', 'topic', 'mood'],
  },
};

function text(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

function parseItem(value: unknown): DayItem | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const id = text(v.id, 80);
  const itemText = text(v.text, 300);
  if (!id || !itemText || !ITEM_KINDS.includes(v.kind as ItemKind)) return null;
  return {
    id,
    kind: v.kind as ItemKind,
    text: itemText,
    time: typeof v.time === 'string' && /^\d{1,2}:\d{2}$/.test(v.time) ? v.time : undefined,
    done: v.done === true,
    doneAt: typeof v.doneAt === 'string' && !Number.isNaN(Date.parse(v.doneAt)) ? v.doneAt : undefined,
  };
}

function parseRequest(body: unknown): CompanionRequest | null {
  if (typeof body !== 'object' || body === null) return null;
  const v = body as Record<string, unknown>;
  const utterance = text(v.utterance, 500);
  const seniorName = text(v.seniorName, 60);
  const nowLabel = text(v.nowLabel, 80);
  if (!utterance || !seniorName || !nowLabel || !Array.isArray(v.items)) return null;

  const items = v.items.slice(0, 40).map(parseItem);
  if (items.some((item) => item === null)) return null;

  const recent = (Array.isArray(v.recent) ? v.recent.slice(-4) : []).flatMap((turn) => {
    if (typeof turn !== 'object' || turn === null) return [];
    const t = turn as Record<string, unknown>;
    const heard = text(t.heard, 500);
    const reply = text(t.reply, 600);
    return heard && reply ? [{ heard, reply }] : [];
  });

  return { utterance, seniorName, nowLabel, items: items as DayItem[], recent };
}

/** Checks the model's tool input and keeps only what the app can trust. */
function toResult(input: unknown, items: DayItem[]): CompanionResult | null {
  if (typeof input !== 'object' || input === null) return null;
  const v = input as Record<string, unknown>;
  const reply = text(v.reply, 600);
  if (!reply) return null;

  const pendingIds = new Set(items.filter((item) => !item.done).map((item) => item.id));
  const completed = Array.isArray(v.completed_item_ids)
    ? v.completed_item_ids.filter((id): id is string => typeof id === 'string' && pendingIds.has(id))
    : [];

  return {
    reply,
    completedItemIds: [...new Set(completed)],
    topic: TOPICS.includes(v.topic as Topic) ? (v.topic as Topic) : 'other',
    mood: MOODS.includes(v.mood as Mood) ? (v.mood as Mood) : 'calm',
    source: 'claude',
  };
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createCompanionHandler(config: CompanionApiConfig) {
  const apiKey = config.apiKey?.trim();
  const baseURL = config.baseURL?.trim();
  const model = config.model?.trim() || DEFAULT_MODEL;
  const client = apiKey
    ? new Anthropic({ apiKey, maxRetries: 0, timeout: REQUEST_TIMEOUT_MS, ...(baseURL ? { baseURL } : {}) })
    : null;

  return async function handleCompanionRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' });
    if (!client) return send(res, 503, { error: 'not_configured' });

    let request: CompanionRequest | null = null;
    try {
      request = parseRequest(JSON.parse(await readBody(req)));
    } catch {
      // Unreadable or oversized body: handled as a bad request below.
    }
    if (!request) return send(res, 400, { error: 'bad_request' });

    try {
      const message = await client.messages.create({
        model,
        max_tokens: 400,
        system: buildSystemPrompt(request),
        messages: [
          ...request.recent.flatMap((turn): Anthropic.MessageParam[] => [
            { role: 'user', content: turn.heard },
            { role: 'assistant', content: turn.reply },
          ]),
          { role: 'user', content: request.utterance },
        ],
        tools: [RESPOND_TOOL],
        tool_choice: { type: 'tool', name: RESPOND_TOOL.name },
      });

      const call = message.content.find((block) => block.type === 'tool_use' && block.name === RESPOND_TOOL.name);
      const result = call?.type === 'tool_use' ? toResult(call.input, request.items) : null;
      if (!result) {
        console.error(`[companion] ${model} returned no usable reply (stop_reason: ${message.stop_reason}).`);
        return send(res, 502, { error: 'bad_model_output' });
      }
      send(res, 200, result);
    } catch (error) {
      console.error(`[companion] Claude request failed (${model}): ${describeError(error)}`);
      send(res, 502, { error: 'upstream_failed' });
    }
  };
}
