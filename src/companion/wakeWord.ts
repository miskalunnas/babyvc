/** Saying this wakes the companion from the family photo screensaver, e.g. "Birdie, take a picture". */
export const WAKE_WORD = 'Birdie';

/**
 * Every way speech recognition may write the wake word. Only these whole words wake the companion,
 * so everyday words like "bird" or "birds" do not.
 */
export const WAKE_WORD_SPELLINGS: readonly string[] = [
  'birdie',
  'birdy',
  'birdee',
  'birdi',
  'burdie',
  'burdy',
  'bertie',
  'berty',
  'birdies',
  "birdie's",
];
