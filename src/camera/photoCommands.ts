/** True when the senior is asking to take a picture, e.g. "take a picture", "can you snap a photo of me", "open the camera". */
export function wantsPhoto(text: string): boolean {
  const said = text.toLowerCase();
  return (
    /\b(take|taking|took|snap|make|get|want|like|need|capture|shoot)\b.*\b(picture|pictures|photo|photos|photograph|photographs|pic|pics|selfie|selfies|snapshot|snapshots)\b/.test(
      said,
    ) || /\b(selfie|selfies|camera)\b/.test(said)
  );
}

/** Words that take the picture once the camera is open. */
export function isShutterCommand(text: string): boolean {
  return /\b(cheese|take it|take (the|a|my) (picture|photo)|snap|click|shoot|now)\b/i.test(text);
}

/** Words that leave the camera. Checked before the shutter words, so "go back now" closes. */
export function isCloseCommand(text: string): boolean {
  return /\b(close|cancel|stop|done|go back|never mind|nevermind|exit|finished|that's all)\b/i.test(text);
}

export function isRetakeCommand(text: string): boolean {
  return /\b(again|another|retake|one more)\b/i.test(text);
}

export function isSaveCommand(text: string): boolean {
  return /\b(save|keep)\b/i.test(text);
}

/** The listed contact whose name was said ("Anna", "to Anna please"), or null. */
export function findNamedContact<T extends { name: string }>(text: string, contacts: T[]): T | null {
  const said = text.toLowerCase();
  const words = (name: string) => name.toLowerCase().split(/\s+/).filter(Boolean);
  const has = (word: string) => new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(said);
  // A full-name match wins over a first-name match ("Anna Smith" over "Anna Jones" when both are listed).
  const full = contacts.find((c) => words(c.name).every(has));
  if (full) return full;
  return contacts.find((c) => has(words(c.name)[0] ?? '')) ?? null;
}

/** Asking to send, as in "send it to Anna", "text this to Peter" or just "send it". */
export function isSendRequest(text: string): boolean {
  return /\b(send|text|share|message|show)\b/i.test(text);
}

/**
 * For "send it to Anna" or "text this to Peter": the contact whose name was said.
 * Returns 'unknown' when sending was asked for but no listed name was heard, and null when it was not asked for.
 */
export function findSendTarget<T extends { name: string }>(text: string, contacts: T[]): T | 'unknown' | null {
  if (!isSendRequest(text)) return null;
  return findNamedContact(text, contacts) ?? 'unknown';
}

export function isYes(text: string): boolean {
  return /\b(yes|yeah|yep|sure|okay|ok|please|go ahead|do it|correct|right)\b/i.test(text);
}

export function isNo(text: string): boolean {
  return /\b(no|nope|don't|do not|not|wait|cancel|wrong)\b/i.test(text);
}
