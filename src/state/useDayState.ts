import { useCallback, useEffect, useRef, useState } from 'react';
import { createDemoState } from './demoData';
import { dateKey } from './time';
import type { CheckIn, CompanionResult, DayItem, DayState } from './types';

const STORAGE_KEY = 'companion.day.v1';

function isDayState(value: unknown): value is DayState {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<DayState>;
  return (
    v.version === 1 &&
    typeof v.date === 'string' &&
    typeof v.seniorName === 'string' &&
    Array.isArray(v.items) &&
    Array.isArray(v.checkIns) &&
    Array.isArray(v.history)
  );
}

function parseStored(raw: string | null): DayState | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    // A saved day from yesterday is stale, so the demo starts fresh each morning.
    return isDayState(parsed) && parsed.date === dateKey(new Date()) ? parsed : null;
  } catch {
    return null;
  }
}

function load(): DayState {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage can be unavailable (private mode); the app still works for this session.
  }
  return parseStored(raw) ?? createDemoState();
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export type NewItem = Pick<DayItem, 'kind' | 'text' | 'time'>;

export interface DayStore {
  state: DayState;
  /** Latest state, for async code that must not read a stale render. */
  getState: () => DayState;
  addItem: (item: NewItem) => void;
  updateItem: (id: string, changes: NewItem) => void;
  removeItem: (id: string) => void;
  setItemDone: (id: string, done: boolean) => void;
  recordCheckIn: (heard: string, result: CompanionResult, at: Date) => void;
  resetDemo: () => void;
}

/** Today's shared state for both views, persisted to localStorage. */
export function useDayState(): DayStore {
  const [state, setState] = useState<DayState>(load);
  const latest = useRef(state);

  useEffect(() => {
    latest.current = state;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore: see load().
    }
  }, [state]);

  // Keep a second tab (for example the Family view on another screen) in sync.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      const next = parseStored(event.newValue);
      if (next) setState(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const getState = useCallback(() => latest.current, []);

  const addItem = useCallback((item: NewItem) => {
    setState((s) => ({ ...s, items: [...s.items, { ...item, id: newId('item'), done: false }] }));
  }, []);

  const updateItem = useCallback((id: string, changes: NewItem) => {
    setState((s) => ({ ...s, items: s.items.map((i) => (i.id === id ? { ...i, ...changes } : i)) }));
  }, []);

  const removeItem = useCallback((id: string) => {
    setState((s) => ({ ...s, items: s.items.filter((i) => i.id !== id) }));
  }, []);

  const setItemDone = useCallback((id: string, done: boolean) => {
    setState((s) => ({
      ...s,
      items: s.items.map((i) => {
        if (i.id !== id) return i;
        return done
          ? { ...i, done: true, doneAt: new Date().toISOString(), doneBy: 'family' }
          : { ...i, done: false, doneAt: undefined, doneBy: undefined };
      }),
    }));
  }, []);

  const recordCheckIn = useCallback((heard: string, result: CompanionResult, at: Date) => {
    const iso = at.toISOString();
    setState((s) => {
      // Only items that exist and are still pending can be completed by a check-in.
      const completed = result.completedItemIds.filter((id) => s.items.some((i) => i.id === id && !i.done));
      const checkIn: CheckIn = { ...result, completedItemIds: completed, id: newId('checkin'), at: iso, heard };
      return {
        ...s,
        items: s.items.map((i) =>
          completed.includes(i.id) ? { ...i, done: true, doneAt: iso, doneBy: 'senior' } : i,
        ),
        checkIns: [...s.checkIns, checkIn],
      };
    });
  }, []);

  const resetDemo = useCallback(() => setState(createDemoState()), []);

  return { state, getState, addItem, updateItem, removeItem, setItemDone, recordCheckIn, resetDemo };
}
