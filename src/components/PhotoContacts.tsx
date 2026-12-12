import { useEffect, useState, type FormEvent } from 'react';
import { fetchContacts, saveContacts, type Contact } from '../contacts/contactsApi';

interface Props {
  seniorName: string;
}

/** Family view card: who the senior can text pictures to by iMessage. */
export function PhotoContacts({ seniorName }: Props) {
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [demo, setDemo] = useState(false);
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

  const onAdd = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || (!handle.trim() && !demo) || !contacts) return;
    const added = await store([
      ...contacts,
      { id: crypto.randomUUID(), name: name.trim(), handle: handle.trim(), ...(demo ? { demo } : {}) },
    ]);
    if (added) {
      setName('');
      setHandle('');
      setDemo(false);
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
              <p className="muted small">
                {contact.demo ? 'Demo \u00B7 pictures are not really sent' : contact.handle}
              </p>
            </div>
            <div className="context-actions">
              <label className="demo-toggle">
                <input
                  type="checkbox"
                  checked={contact.demo === true}
                  disabled={!contact.demo && !contact.handle}
                  onChange={(event) =>
                    void store(
                      contacts.map((c) => {
                        if (c.id !== contact.id) return c;
                        const { demo: _old, ...rest } = c;
                        return event.target.checked ? { ...rest, demo: true } : rest;
                      }),
                    )
                  }
                />
                Pretend to send
              </label>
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
          <label htmlFor="contact-handle">iMessage phone number or email{demo ? ' (optional)' : ''}</label>
          <input
            id="contact-handle"
            type="text"
            value={handle}
            placeholder="+1 555 123 4567"
            autoComplete="off"
            onChange={(event) => setHandle(event.target.value)}
          />
        </div>
        <label className="demo-toggle">
          <input type="checkbox" checked={demo} onChange={(event) => setDemo(event.target.checked)} />
          Pretend to send (for demos: looks real, but nothing is sent)
        </label>
        <div className="item-form-actions">
          <button
            type="submit"
            className="btn btn--primary"
            disabled={!name.trim() || (!handle.trim() && !demo) || !contacts}
          >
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
