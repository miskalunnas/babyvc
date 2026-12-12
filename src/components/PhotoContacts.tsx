import { useEffect, useState, type FormEvent } from 'react';
import {
  ContactsNotAllowedError,
  fetchContacts,
  fetchMacContacts,
  saveContacts,
  type Contact,
  type MacContact,
} from '../contacts/contactsApi';

/** How many search results to show at once; typing narrows the list. */
const MAX_RESULTS = 25;

/** True when two phone numbers or emails are the same apart from spacing and punctuation. */
function sameHandle(a: string, b: string): boolean {
  return a.replace(/[^\w@.+]/g, '').toLowerCase() === b.replace(/[^\w@.+]/g, '').toLowerCase();
}

interface PickerProps {
  existing: Contact[];
  onAdd: (name: string, handle: string) => Promise<boolean>;
}

/** Search this Mac's Contacts app and add someone with one tap. */
function MacContactPicker({ existing, onAdd }: PickerProps) {
  const [macContacts, setMacContacts] = useState<MacContact[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      setMacContacts(await fetchMacContacts());
    } catch (cause) {
      setError(
        cause instanceof ContactsNotAllowedError
          ? 'This Mac did not allow access to Contacts. Turn it on in System Settings \u2192 Privacy & Security \u2192 Contacts (and Automation), for the app running npm run dev, then try again.'
          : 'Contacts could not be read just now. Check that a macOS permission window is not waiting, then try again.',
      );
    } finally {
      setLoading(false);
    }
  };

  if (!macContacts) {
    return (
      <div className="mac-picker">
        <button type="button" className="btn" onClick={() => void load()} disabled={loading}>
          {loading ? 'Reading contacts\u2026' : 'Choose from this Mac\u2019s contacts'}
        </button>
        {loading && <p className="muted small">If macOS asks for permission to use Contacts, click OK.</p>}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = macContacts.filter((c) => words.every((w) => c.name.toLowerCase().includes(w)));

  return (
    <div className="mac-picker">
      <div className="field">
        <label htmlFor="mac-search">Search this Mac&rsquo;s contacts ({macContacts.length})</label>
        <input
          id="mac-search"
          type="search"
          value={query}
          placeholder="Type a name"
          autoComplete="off"
          autoFocus
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <ul className="mac-results">
        {matches.length === 0 && <li className="muted">No one by that name.</li>}
        {matches.slice(0, MAX_RESULTS).map((person) => (
          <li key={`${person.name}-${person.handles[0]}`} className="mac-result">
            <p className="context-text">{person.name}</p>
            <div className="mac-handles">
              {person.handles.map((handle) => {
                const added = existing.some((c) => sameHandle(c.handle, handle));
                return (
                  <button
                    key={handle}
                    type="button"
                    className="btn"
                    disabled={added}
                    aria-label={added ? `${person.name} at ${handle} is added` : `Add ${person.name} at ${handle}`}
                    onClick={() => void onAdd(person.name, handle)}
                  >
                    {added ? `Added \u00B7 ${handle}` : `Add \u00B7 ${handle}`}
                  </button>
                );
              })}
            </div>
          </li>
        ))}
        {matches.length > MAX_RESULTS && (
          <li className="muted small">Showing {MAX_RESULTS} of {matches.length}. Type more of the name to narrow it down.</li>
        )}
      </ul>
      <button type="button" className="btn btn--quiet" onClick={() => setMacContacts(null)}>
        Close contacts
      </button>
    </div>
  );
}

interface Props {
  seniorName: string;
}

/** Family view card: who the senior can text pictures to by iMessage. */
export function PhotoContacts({ seniorName }: Props) {
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    fetchContacts()
      .then(setContacts)
      .catch(() => {
        setContacts([]);
        setError('Contacts could not be loaded. They need the app to be running with npm run dev.');
      });
  }, []);

  const store = async (next: Contact[]) => {
    try {
      setContacts(await saveContacts(next));
      setError('');
      return true;
    } catch {
      setError('That did not save. Check the phone number or email and try again.');
      return false;
    }
  };

  const add = async (newName: string, newHandle: string) => {
    if (!contacts) return false;
    return store([...contacts, { id: crypto.randomUUID(), name: newName.trim(), handle: newHandle.trim() }]);
  };

  const onAdd = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !handle.trim() || !contacts) return;
    const added = await add(name, handle);
    if (added) {
      setName('');
      setHandle('');
    }
  };

  return (
    <section className="card" aria-labelledby="contacts-heading">
      <h2 id="contacts-heading">Photo contacts</h2>
      <p className="muted">
        After taking a picture, {seniorName} can say &ldquo;send it to Anna&rdquo;. The companion asks to confirm,
        then sends it by iMessage from the Messages app on this Mac. Pictures can only go to people listed here.
      </p>

      <ul className="context-list">
        {contacts?.length === 0 && <li className="context-row muted">No one is listed yet.</li>}
        {contacts?.map((contact) => (
          <li key={contact.id} className="context-row contact-row">
            <div className="context-main">
              <p className="context-text">{contact.name}</p>
              <p className="muted small">{contact.handle}</p>
            </div>
            <div className="context-actions">
              <button
                type="button"
                className="btn btn--quiet"
                aria-label={`Remove ${contact.name}`}
                onClick={() => void store(contacts.filter((c) => c.id !== contact.id))}
              >
                Remove
              </button>
            </div>
          </li>
        ))}
      </ul>

      <h3>Add someone</h3>
      {contacts && <MacContactPicker existing={contacts} onAdd={add} />}
      <p className="muted small">Or type their details:</p>
      <form className="item-form" onSubmit={(event) => void onAdd(event)}>
        <div className="field">
          <label htmlFor="contact-name">Name {seniorName} will say</label>
          <input
            id="contact-name"
            type="text"
            value={name}
            placeholder="Anna"
            autoComplete="off"
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="contact-handle">iMessage phone number or email</label>
          <input
            id="contact-handle"
            type="text"
            value={handle}
            placeholder="+1 555 123 4567"
            autoComplete="off"
            onChange={(event) => setHandle(event.target.value)}
          />
        </div>
        <div className="item-form-actions">
          <button type="submit" className="btn btn--primary" disabled={!name.trim() || !handle.trim() || !contacts}>
            Add
          </button>
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </section>
  );
}
