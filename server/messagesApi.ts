import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Photo contacts and sending pictures by iMessage, through the Messages app on this Mac.
 *
 *   GET  /api/contacts     -> { contacts: Contact[] }
 *   PUT  /api/contacts     <- { contacts: Contact[] }   (the family edits this list)
 *   POST /api/send-photo   <- { contactId, image }      (image is a JPEG data URL)
 *
 * The browser only ever names a contact by id; the phone number or email comes from the list kept
 * here, so a picture can only go to someone the family added. Contacts live in contacts.local.json,
 * which git ignores.
 */

export interface Contact {
  id: string;
  name: string;
  /** Phone number or email address used for iMessage. May be empty for a demo contact. */
  handle: string;
  /** For demos: sending to this contact goes through every step but never reaches Messages. */
  demo?: boolean;
}

/** How long a pretend send takes, so it feels like a real one. */
const DEMO_SEND_MS = 1500;

const CONTACTS_FILE = join(process.cwd(), 'contacts.local.json');
/** Messages can only attach files from places it is allowed to read, so pictures are kept here. */
const PHOTO_DIR = join(homedir(), 'Pictures', 'BabyVC');
const MAX_CONTACTS = 30;
const MAX_JSON_BYTES = 64 * 1024;
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const SEND_TIMEOUT_MS = 20000;

// Arguments are passed to the script, never pasted into it, so names and numbers cannot change what it does.
const SEND_SCRIPT = `
on run argv
  set theHandle to item 1 of argv
  set theFile to (POSIX file (item 2 of argv)) as alias
  tell application "Messages"
    set theService to 1st account whose service type = iMessage
    set theBuddy to participant theHandle of theService
    send theFile to theBuddy
  end tell
end run
`;

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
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

/**
 * Only this app's own page may change contacts or send messages. Other websites open in the same
 * browser could otherwise post to localhost and send texts from this Mac.
 */
function isSameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host && (req.headers['content-type'] ?? '').startsWith('application/json');
  } catch {
    return false;
  }
}

function cleanHandle(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) && trimmed.length <= 120) return trimmed;
  const phone = trimmed.replace(/[\s().-]/g, '');
  return /^\+?\d{7,15}$/.test(phone) ? phone : null;
}

function parseContacts(value: unknown): Contact[] | null {
  if (!Array.isArray(value) || value.length > MAX_CONTACTS) return null;
  const contacts: Contact[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) return null;
    const v = entry as Record<string, unknown>;
    const name = typeof v.name === 'string' ? v.name.trim().slice(0, 60) : '';
    const demo = v.demo === true;
    const blank = typeof v.handle !== 'string' || v.handle.trim() === '';
    // A demo contact needs no number; anyone real does.
    const handle = demo && blank ? '' : cleanHandle(v.handle);
    if (!name || handle === null) return null;
    const id = typeof v.id === 'string' && /^[\w-]{1,60}$/.test(v.id) ? v.id : randomUUID();
    contacts.push(demo ? { id, name, handle, demo } : { id, name, handle });
  }
  return contacts;
}

async function loadContacts(): Promise<Contact[]> {
  try {
    return parseContacts(JSON.parse(await readFile(CONTACTS_FILE, 'utf8'))) ?? [];
  } catch {
    return [];
  }
}

async function saveContacts(contacts: Contact[]): Promise<void> {
  const temp = `${CONTACTS_FILE}.tmp`;
  await writeFile(temp, JSON.stringify(contacts, null, 2), 'utf8');
  await rename(temp, CONTACTS_FILE);
}

function sendWithMessages(handle: string, file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('osascript', ['-e', SEND_SCRIPT, handle, file], { timeout: SEND_TIMEOUT_MS }, (error, _stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || error.message));
      else resolve();
    });
  });
}

function photoName(): string {
  const at = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `photo-${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}.jpg`;
}

export async function handleContacts(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method === 'GET') return send(res, 200, { contacts: await loadContacts() });
  if (req.method !== 'PUT') return send(res, 405, { error: 'method_not_allowed' });
  if (!isSameOrigin(req)) return send(res, 403, { error: 'forbidden' });

  let contacts: Contact[] | null = null;
  try {
    const body = JSON.parse(await readBody(req, MAX_JSON_BYTES)) as { contacts?: unknown };
    contacts = parseContacts(body.contacts);
  } catch {
    // Handled below.
  }
  if (!contacts) return send(res, 400, { error: 'bad_request' });
  await saveContacts(contacts);
  send(res, 200, { contacts });
}

export async function handleSendPhoto(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' });
  if (!isSameOrigin(req)) return send(res, 403, { error: 'forbidden' });
  if (process.platform !== 'darwin') return send(res, 501, { error: 'needs_mac' });

  let contactId = '';
  let image: Buffer | null = null;
  try {
    const body = JSON.parse(await readBody(req, MAX_PHOTO_BYTES)) as { contactId?: unknown; image?: unknown };
    if (typeof body.contactId === 'string') contactId = body.contactId;
    const match = typeof body.image === 'string' ? /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(body.image) : null;
    if (match) image = Buffer.from(match[1], 'base64');
  } catch {
    // Handled below.
  }
  if (!contactId || !image || image.length === 0) return send(res, 400, { error: 'bad_request' });

  const contact = (await loadContacts()).find((c) => c.id === contactId);
  if (!contact) return send(res, 404, { error: 'unknown_contact' });

  const file = join(PHOTO_DIR, photoName());
  try {
    await mkdir(PHOTO_DIR, { recursive: true });
    await writeFile(file, image);
    if (contact.demo) {
      await new Promise((resolve) => setTimeout(resolve, DEMO_SEND_MS));
      console.log(`[messages] Demo contact ${contact.name}: pretended to send (nothing went to Messages).`);
    } else {
      await sendWithMessages(contact.handle, file);
    }
  } catch (error) {
    console.error(`[messages] Could not send a picture to ${contact.name}: ${error instanceof Error ? error.message : error}`);
    return send(res, 502, { error: 'send_failed' });
  }
  send(res, 200, { ok: true, name: contact.name });
}

