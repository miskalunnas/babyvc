import { useState, type FormEvent } from 'react';
import { PhotoContacts } from '../components/PhotoContacts';
import { guessKind, sortByTime } from '../state/items';
import { repeatStats } from '../state/signals';
import { extractTime, formatAgo, formatClock, formatLongDate, formatTime, formatWeekdayShort } from '../state/time';
import type { DayItem, ItemKind, Mood, ReplySource, Topic } from '../state/types';
import type { DayStore, NewItem } from '../state/useDayState';
import { useNow } from '../state/useNow';

interface Props {
  store: DayStore;
  onClose: () => void;
}

const KIND_LABEL: Record<ItemKind, string> = {
  medication: 'Medication',
  meal: 'Meal',
  visit: 'Visit',
  note: 'Other',
};

const TOPIC_LABEL: Record<Topic, string> = {
  medication: 'Medication',
  visit: 'Visits',
  meal: 'Meals',
  schedule: 'Plans for the day',
  orientation: 'Day and time',
  other: 'Other',
};

const MOOD_LABEL: Record<Mood, string> = {
  calm: 'Calm',
  cheerful: 'Cheerful',
  unsure: 'A little unsure',
  anxious: 'Anxious',
};

const SOURCE_LABEL: Record<ReplySource, string> = {
  claude: 'Answered by Claude',
  local: 'Answered by the built-in engine',
};

/** "2026-12-12" -> local Date */
function parseDateKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function doneLabel(item: DayItem): string {
  const verb = item.kind === 'medication' ? 'Taken' : item.kind === 'meal' ? 'Eaten' : 'Done';
  return item.doneAt ? `${verb} ${formatTime(new Date(item.doneAt))}` : verb;
}

interface ItemFormProps {
  initial?: DayItem;
  submitLabel: string;
  onSubmit: (item: NewItem) => void;
  onCancel?: () => void;
}

function ItemForm({ initial, submitLabel, onSubmit, onCancel }: ItemFormProps) {
  const [kind, setKind] = useState<ItemKind>(initial?.kind ?? 'note');
  // Until the family picks a type themselves, it follows what they type.
  const [kindChosen, setKindChosen] = useState(initial !== undefined);
  const [text, setText] = useState(initial?.text ?? '');
  const [time, setTime] = useState(initial?.time ?? '');
  const idPrefix = initial ? `edit-${initial.id}` : 'add';

  const onTextChange = (value: string) => {
    setText(value);
    if (!kindChosen) setKind(guessKind(value));
    // A time written in the sentence ("at 4:00 PM") fills the time field, so the two cannot disagree.
    const written = extractTime(value);
    if (written) setTime(written);
  };

  const onFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    onSubmit({ kind, text: clean, time: time || undefined });
    if (!initial) {
      setText('');
      setTime('');
      setKind('note');
      setKindChosen(false);
    }
  };

  return (
    <form className="item-form" onSubmit={onFormSubmit}>
      <div className="field field--text">
        <label htmlFor={`${idPrefix}-text`}>What should {initial ? 'this say' : 'the companion know'}?</label>
        <input
          id={`${idPrefix}-text`}
          type="text"
          value={text}
          placeholder="Anna is visiting at 4:00 PM with groceries"
          autoComplete="off"
          onChange={(event) => onTextChange(event.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor={`${idPrefix}-kind`}>Type</label>
        <select
          id={`${idPrefix}-kind`}
          value={kind}
          onChange={(event) => {
            setKind(event.target.value as ItemKind);
            setKindChosen(true);
          }}
        >
          {(Object.keys(KIND_LABEL) as ItemKind[]).map((option) => (
            <option key={option} value={option}>
              {KIND_LABEL[option]}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${idPrefix}-time`}>Time (optional)</label>
        <input id={`${idPrefix}-time`} type="time" value={time} onChange={(event) => setTime(event.target.value)} />
      </div>
      <div className="item-form-actions">
        <button type="submit" className="btn btn--primary" disabled={!text.trim()}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

export function FamilyView({ store, onClose }: Props) {
  const { state } = store;
  const now = useNow();
  const [editingId, setEditingId] = useState<string | null>(null);

  const name = state.seniorName;
  const items = sortByTime(state.items);
  const tracked = items.filter((item) => item.kind === 'medication' || item.kind === 'meal');
  const lastCheckIn = state.checkIns[state.checkIns.length - 1];
  const stats = repeatStats(state.checkIns);
  const week = [...state.history, { date: state.date, repeats: stats.total }];
  const weekMax = Math.max(4, ...week.map((day) => day.repeats));
  const itemText = (id: string) => state.items.find((item) => item.id === id)?.text ?? 'an item';

  return (
    <main className="family">
      <header className="family-header">
        <button type="button" className="btn btn--back" onClick={onClose}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
          Back to {name}&rsquo;s screen
        </button>
        <div>
          <h1>Family view</h1>
          <p className="muted">
            {formatLongDate(now)} · {formatTime(now)}
          </p>
        </div>
      </header>

      <section className="card" aria-labelledby="today-heading">
        <h2 id="today-heading">Today</h2>
        <div className="today-grid">
          <ul className="status-list">
            {tracked.length === 0 && <li className="muted">No medication or meals are listed for today.</li>}
            {tracked.map((item) => (
              <li key={item.id} className="status-row">
                <div>
                  <p className="status-name">{item.text}</p>
                  <p className="muted small">
                    {KIND_LABEL[item.kind]}
                    {item.time ? ` · ${formatClock(item.time)}` : ''}
                    {item.done && item.doneBy === 'senior' ? ` · ${name} told the companion` : ''}
                    {item.done && item.doneBy === 'family' ? ' · Marked by family' : ''}
                  </p>
                </div>
                <span className={`badge ${item.done ? 'badge--done' : 'badge--pending'}`}>
                  {item.done ? doneLabel(item) : 'Pending'}
                </span>
              </li>
            ))}
          </ul>
          <dl className="tiles">
            <div className="tile">
              <dt>Mood at last check-in</dt>
              <dd>{lastCheckIn ? MOOD_LABEL[lastCheckIn.mood] : 'No check-ins yet'}</dd>
            </div>
            <div className="tile">
              <dt>Last talked</dt>
              <dd>{lastCheckIn ? formatTime(new Date(lastCheckIn.at)) : 'Not yet today'}</dd>
              {lastCheckIn && <dd className="muted small">{formatAgo(new Date(lastCheckIn.at), now)}</dd>}
            </div>
          </dl>
        </div>
      </section>

      <section className="card" aria-labelledby="context-heading">
        <h2 id="context-heading">Today&rsquo;s context</h2>
        <p className="muted">
          The companion answers {name} from these notes. Changes apply to the very next question.
        </p>

        <ul className="context-list">
          {items.length === 0 && <li className="muted">Nothing is written down for today yet.</li>}
          {items.map((item) =>
            editingId === item.id ? (
              <li key={item.id} className="context-row context-row--editing">
                <ItemForm
                  initial={item}
                  submitLabel="Save"
                  onSubmit={(changes) => {
                    store.updateItem(item.id, changes);
                    setEditingId(null);
                  }}
                  onCancel={() => setEditingId(null)}
                />
              </li>
            ) : (
              <li key={item.id} className={`context-row${item.done ? ' is-done' : ''}`}>
                <input
                  type="checkbox"
                  className="context-check"
                  checked={item.done}
                  aria-label={`${item.text}: done`}
                  onChange={(event) => store.setItemDone(item.id, event.target.checked)}
                />
                <div className="context-main">
                  <p className="context-text">{item.text}</p>
                  <p className="muted small">
                    {KIND_LABEL[item.kind]}
                    {item.time ? ` · ${formatClock(item.time)}` : ''}
                    {item.done ? ` · ${doneLabel(item)}` : ''}
                  </p>
                </div>
                <div className="context-actions">
                  <button
                    type="button"
                    className="btn btn--quiet"
                    aria-label={`Edit: ${item.text}`}
                    onClick={() => setEditingId(item.id)}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn--quiet"
                    aria-label={`Remove: ${item.text}`}
                    onClick={() => store.removeItem(item.id)}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ),
          )}
        </ul>

        <h3>Add something for today</h3>
        <ItemForm submitLabel="Add" onSubmit={store.addItem} />
      </section>

      <PhotoContacts seniorName={name} />

      <section className="card" aria-labelledby="signal-heading">
        <h2 id="signal-heading">Activity and memory signal</h2>

        <div className="signal">
          <div className="signal-count">
            <p className="signal-number">{stats.total}</p>
            <p>
              repeated {stats.total === 1 ? 'question' : 'questions'} today
            </p>
            {stats.repeatedTopics.length > 0 && (
              <ul className="chips">
                {stats.repeatedTopics.map((entry) => (
                  <li key={entry.topic} className="chip">
                    {TOPIC_LABEL[entry.topic]} · asked {entry.asked} times
                  </li>
                ))}
              </ul>
            )}
          </div>

          <figure className="week">
            <ol className="week-bars">
              {week.map((day, index) => {
                const isToday = index === week.length - 1;
                const label = isToday ? 'Today' : formatWeekdayShort(parseDateKey(day.date));
                return (
                  <li key={day.date} className={`week-day${isToday ? ' is-today' : ''}`}>
                    <span className="week-value">{day.repeats}</span>
                    <span className="week-track" aria-hidden="true">
                      <span className="week-bar" style={{ height: `${(day.repeats / weekMax) * 100}%` }} />
                    </span>
                    <span className="week-label">{label}</span>
                  </li>
                );
              })}
            </ol>
            <figcaption className="muted small">Repeated questions per day, last 7 days</figcaption>
          </figure>
        </div>

        <p className="muted small">
          A question counts as repeated when {name} asks about the same topic more than once in a day. {name} is
          never told. This is a gentle signal for the family, not a medical assessment.
        </p>

        <h3>Today&rsquo;s check-ins</h3>
        <ol className="log">
          {state.checkIns.length === 0 && <li className="muted">No check-ins yet today.</li>}
          {[...state.checkIns].reverse().map((checkIn) => (
            <li key={checkIn.id} className="log-entry">
              <p className="log-time">{formatTime(new Date(checkIn.at))}</p>
              <div>
                <p className="log-heard">
                  {name}: &ldquo;{checkIn.heard}&rdquo;
                </p>
                <p className="log-reply">Companion: {checkIn.reply}</p>
                <ul className="chips">
                  <li className="chip">{TOPIC_LABEL[checkIn.topic]}</li>
                  <li className="chip">{MOOD_LABEL[checkIn.mood]}</li>
                  {checkIn.completedItemIds.map((id) => (
                    <li key={id} className="chip chip--done">
                      Marked as done: {itemText(id)}
                    </li>
                  ))}
                  <li className="chip chip--quiet">{SOURCE_LABEL[checkIn.source]}</li>
                </ul>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <footer className="family-footer">
        <button type="button" className="btn btn--quiet" onClick={store.resetDemo}>
          Reset demo data
        </button>
      </footer>
    </main>
  );
}
