/** A family member the senior can send pictures to. Mirrors server/messagesApi.ts. */
export interface Contact {
  id: string;
  name: string;
  /** Phone number or email address used for iMessage. */
  handle: string;
}

export async function fetchContacts(): Promise<Contact[]> {
  const response = await fetch('/api/contacts');
  if (!response.ok) throw new Error(`Contacts answered ${response.status}`);
  const body = (await response.json()) as { contacts: Contact[] };
  return body.contacts;
}

export async function saveContacts(contacts: Contact[]): Promise<Contact[]> {
  const response = await fetch('/api/contacts', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contacts }),
  });
  if (!response.ok) throw new Error(`Saving contacts answered ${response.status}`);
  const body = (await response.json()) as { contacts: Contact[] };
  return body.contacts;
}

/** Sends a JPEG data URL to a contact by iMessage, through the Messages app on this Mac. */
export async function sendPhoto(contactId: string, image: string): Promise<void> {
  const response = await fetch('/api/send-photo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contactId, image }),
  });
  if (!response.ok) throw new Error(`Sending answered ${response.status}`);
}

/** Someone from this Mac's Contacts app. */
export interface MacContact {
  name: string;
  /** Phone numbers and emails. */
  handles: string[];
}

export class ContactsNotAllowedError extends Error {}

/** Reads this Mac's address book. The first time, macOS asks for permission. */
export async function fetchMacContacts(): Promise<MacContact[]> {
  const response = await fetch('/api/mac-contacts', { headers: { 'X-BabyVC': '1' } });
  if (response.status === 403) throw new ContactsNotAllowedError('Contacts access is not allowed');
  if (!response.ok) throw new Error(`Mac contacts answered ${response.status}`);
  const body = (await response.json()) as { contacts: MacContact[] };
  return body.contacts;
}
