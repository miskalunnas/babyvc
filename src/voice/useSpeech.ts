import { useCallback, useEffect, useRef, useState } from 'react';

export type VoiceStatus = 'idle' | 'listening' | 'thinking' | 'speaking';

/** A gentle hint shown when voice input did not work out. */
export type VoiceNotice = 'none' | 'not-heard' | 'mic-blocked' | 'voice-unavailable';

export interface Caption {
  text: string;
  /** How many characters of `text` have been spoken so far. */
  spokenChars: number;
}

/** Calm and slightly slower than normal speech. */
const SPEECH_RATE = 0.9;
/** Used to pace captions when the browser gives no word timing, and to estimate when speech ends. */
const MS_PER_WORD = 60000 / (150 * SPEECH_RATE);
/** The last reply stays on screen this long after it was spoken, then clears so it cannot go stale. */
const CAPTION_LINGER_MS = 45000;
const FALLBACK_REPLY = 'I am sorry, I had a little trouble just now. Please ask me again.';

// --- Minimal typings for the Web Speech recognition API, which TypeScript's DOM library may lack. ---
interface RecognitionAlternative {
  transcript: string;
}
interface RecognitionResult {
  isFinal: boolean;
  [index: number]: RecognitionAlternative;
}
interface RecognitionEvent {
  resultIndex: number;
  results: { length: number; [index: number]: RecognitionResult };
}
export interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onspeechstart?: (() => void) | null;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
export type RecognitionCtor = new () => Recognition;

export function getRecognitionCtor(): RecognitionCtor | undefined {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export function getSynth(): SpeechSynthesis | undefined {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window
    ? window.speechSynthesis
    : undefined;
}

/** Warm, natural English voices first; any English voice otherwise. */
const VOICE_PREFERENCES = [
  /(aria|jenny|sonia|libby|emma|ava).*natural/i,
  /natural/i,
  /google uk english female|google us english/i,
  /samantha|karen|moira|serena/i,
  /zira|hazel|susan/i,
];

export function pickVoice(synth: SpeechSynthesis): SpeechSynthesisVoice | undefined {
  const english = synth.getVoices().filter((voice) => voice.lang.toLowerCase().startsWith('en'));
  for (const pattern of VOICE_PREFERENCES) {
    const match = english.find((voice) => pattern.test(voice.name));
    if (match) return match;
  }
  return english.find((voice) => voice.lang.toLowerCase() === 'en-us') ?? english[0];
}

/** Character offsets where each word of `text` ends. */
function wordEnds(text: string): number[] {
  const ends: number[] = [];
  const pattern = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) ends.push(match.index + match[0].length);
  return ends;
}

/** Lowercase words with punctuation removed, e.g. "Birdie, take a picture!" -> ["birdie", "take", "a", "picture"]. */
function wordsOf(text: string): string[] {
  return text.toLowerCase().replace(/[^\p{L}\p{N}'\s]/gu, ' ').split(/\s+/).filter(Boolean);
}

/**
 * Where the wake word ends in `text`, or -1 if it was not said. `spellings` lists every way it may be
 * written ("Birdie", "Birdy", "Bertie"). Only whole words count, so "bird" or "birds" never wake it.
 */
function wakeWordEnd(text: string, spellings: readonly string[]): number {
  const targets = spellings.flatMap((s) => wordsOf(s).slice(0, 1));
  if (targets.length === 0) return -1;
  const pattern = /[\p{L}\p{N}']+/gu;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const word = match[0].toLowerCase();
    if (targets.includes(word)) {
      return match.index + match[0].length;
    }
  }
  return -1;
}

/** What was said after the wake word, e.g. "Birdie, take a picture" -> "take a picture". */
function afterWakeWord(text: string, spellings: readonly string[]): string {
  const end = wakeWordEnd(text, spellings);
  return end < 0 ? '' : text.slice(end).replace(/^[\s,.!?;:-]+/, '').trim();
}

interface Options {
  /** Produces the companion's reply to what was said. */
  respond: (utterance: string) => Promise<string>;
  /** Return true to take over what was said (for example, opening the camera) instead of replying. */
  intercept?: (utterance: string) => boolean;
  /** Return true to stop listening as soon as this much has been heard, without waiting for silence. */
  endEarly?: (heardSoFar: string) => boolean;
  /**
   * When true, listen quietly in the background and call `onWake` once someone says the wake word
   * (or, without one, as soon as anyone speaks).
   */
  standby?: boolean;
  /** Ways of writing the word that wakes the screen from standby, e.g. ["birdie", "birdy"]. */
  wakeWords?: readonly string[];
  onWake?: () => void;
}

/**
 * One voice conversation turn at a time: listen, think, speak with live captions.
 * In standby mode (while the photo screensaver is showing), listens quietly in the background
 * so speaking wakes the screen and immediately captures the question.
 * Falls back gracefully: without speech recognition the caller can `submit` typed text,
 * and without speech synthesis the reply is shown as captions only.
 */
export function useSpeech({ respond, intercept, endEarly, standby = false, wakeWords, onWake }: Options) {
  const [status, setStatus] = useState<VoiceStatus>('idle');
  const [heard, setHeard] = useState('');
  const [caption, setCaption] = useState<Caption | null>(null);
  const [notice, setNotice] = useState<VoiceNotice>('none');
  // True once the microphone was blocked or voice input broke, until it works again.
  const [voiceInputFailed, setVoiceInputFailed] = useState(false);
  // True while background voice-wake is actively listening on the screensaver.
  const [standbyListening, setStandbyListening] = useState(false);

  const [canListen] = useState(() => getRecognitionCtor() !== undefined);

  // Each new turn gets a number; callbacks from an older turn check it and do nothing.
  const turn = useRef(0);
  const recognition = useRef<Recognition | null>(null);
  // Distinguishes a background standby session from an active listening turn.
  const isStandbySession = useRef(false);
  // Set if background auto-start is refused (e.g. needs a click first); cleared on user gesture.
  const standbyBlocked = useRef(false);
  // Held in a ref so the browser cannot garbage-collect it mid-speech (which drops its end event).
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  const timers = useRef<number[]>([]);
  const respondRef = useRef(respond);
  const interceptRef = useRef(intercept);
  const endEarlyRef = useRef(endEarly);
  const standbyRef = useRef(standby);
  const wakeWordsRef = useRef(wakeWords);
  const onWakeRef = useRef(onWake);

  useEffect(() => {
    respondRef.current = respond;
    interceptRef.current = intercept;
    endEarlyRef.current = endEarly;
    standbyRef.current = standby;
    wakeWordsRef.current = wakeWords;
    onWakeRef.current = onWake;
  }, [respond, intercept, endEarly, standby, wakeWords, onWake]);

  const clearTimers = useCallback(() => {
    for (const id of timers.current) window.clearTimeout(id);
    timers.current = [];
  }, []);

  /** Starts a new turn, silencing whatever the previous one was doing. */
  const beginTurn = useCallback(() => {
    turn.current += 1;
    clearTimers();
    isStandbySession.current = false;
    setStandbyListening(false);
    if (recognition.current) {
      const active = recognition.current;
      recognition.current = null;
      active.onspeechstart = active.onresult = active.onerror = active.onend = null;
      try {
        active.abort();
      } catch {
        // Already stopped.
      }
    }
    const synth = getSynth();
    if (synth && (synth.speaking || synth.pending)) synth.cancel();
    utterance.current = null;
    return turn.current;
  }, [clearTimers]);

  const speak = useCallback(
    (text: string, thisTurn: number) => {
      const ends = wordEnds(text);
      const synth = getSynth();
      let hasWordTiming = false;
      let wordsShown = 0;

      setCaption({ text, spokenChars: 0 });
      setStatus('speaking');

      const finish = () => {
        if (thisTurn !== turn.current) return;
        clearTimers();
        utterance.current = null;
        setCaption({ text, spokenChars: text.length });
        setStatus('idle');
        timers.current.push(
          window.setTimeout(() => {
            if (thisTurn === turn.current) setCaption(null);
          }, CAPTION_LINGER_MS),
        );
      };

      // Paces the captions by estimate. Real word timing from the browser takes over when it arrives.
      const pace = () => {
        if (thisTurn !== turn.current || hasWordTiming) return;
        wordsShown += 1;
        const shown = Math.min(wordsShown, ends.length);
        setCaption({ text, spokenChars: ends[shown - 1] ?? 0 });
        if (wordsShown < ends.length) {
          timers.current.push(window.setTimeout(pace, MS_PER_WORD));
        } else if (!synth) {
          timers.current.push(window.setTimeout(finish, MS_PER_WORD * 2));
        }
      };
      timers.current.push(window.setTimeout(pace, MS_PER_WORD / 2));

      if (!synth) return;

      const next = new SpeechSynthesisUtterance(text);
      const voice = pickVoice(synth);
      if (voice) next.voice = voice;
      next.lang = voice?.lang ?? 'en-US';
      next.rate = SPEECH_RATE;
      next.pitch = 1;
      next.onboundary = (event) => {
        if (thisTurn !== turn.current || (event.name && event.name !== 'word')) return;
        hasWordTiming = true;
        const end = ends.find((offset) => offset > event.charIndex) ?? text.length;
        setCaption((current) => ({ text, spokenChars: Math.max(end, current?.spokenChars ?? 0) }));
      };
      next.onend = finish;
      next.onerror = finish;
      utterance.current = next;
      synth.speak(next);

      // Some browsers never fire `end`. Do not leave the screen stuck in the speaking state.
      timers.current.push(
        window.setTimeout(() => {
          if (thisTurn !== turn.current) return;
          synth.cancel();
          finish();
        }, ends.length * MS_PER_WORD * 2 + 8000),
      );
    },
    [clearTimers],
  );

  /** Handles something the senior said, typed or tapped. */
  const submit = useCallback(
    async (raw: string) => {
      const said = raw.trim();
      if (!said) return;
      const thisTurn = beginTurn();
      if (interceptRef.current?.(said)) {
        setHeard('');
        setCaption(null);
        setNotice('none');
        setStatus('idle');
        return;
      }
      setHeard(said);
      setCaption(null);
      setNotice('none');
      setStatus('thinking');

      let reply: string;
      try {
        reply = await respondRef.current(said);
      } catch {
        reply = FALLBACK_REPLY;
      }
      if (thisTurn !== turn.current) return;
      speak(reply, thisTurn);
    },
    [beginTurn, speak],
  );

  const listen = useCallback(() => {
    const Ctor = getRecognitionCtor();
    if (!Ctor) return;
    const thisTurn = beginTurn();
    const active = new Ctor();
    active.lang = 'en-US';
    active.continuous = false;
    active.interimResults = true;
    active.maxAlternatives = 1;

    let finalText = '';
    let latestText = '';
    let errorCode = '';

    active.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) finalText += result[0].transcript;
        else interim += result[0].transcript;
      }
      latestText = `${finalText} ${interim}`.trim();
      if (thisTurn === turn.current) setHeard(latestText);
      if (endEarlyRef.current?.(latestText)) {
        try {
          active.stop();
        } catch {
          // Already stopping.
        }
      }
    };
    active.onerror = (event) => {
      errorCode = event.error;
    };
    active.onend = () => {
      if (thisTurn !== turn.current) return;
      recognition.current = null;
      const said = (finalText || latestText).trim();
      if (said) {
        standbyBlocked.current = false;
        setVoiceInputFailed(false);
        void submit(said);
        return;
      }
      setStatus('idle');
      if (errorCode === 'not-allowed' || errorCode === 'service-not-allowed') {
        standbyBlocked.current = true;
        setNotice('mic-blocked');
        setVoiceInputFailed(true);
      } else if (errorCode === 'network' || errorCode === 'audio-capture' || errorCode === 'language-not-supported') {
        setNotice('voice-unavailable');
        setVoiceInputFailed(true);
      } else if (errorCode !== 'aborted') {
        setNotice('not-heard');
      }
    };

    recognition.current = active;
    setHeard('');
    setCaption(null);
    setNotice('none');
    setStatus('listening');
    try {
      active.start();
      // A manual tap succeeded in opening the mic, so background voice-wake can run next time too.
      standbyBlocked.current = false;
    } catch {
      recognition.current = null;
      setStatus('idle');
      setNotice('voice-unavailable');
      setVoiceInputFailed(true);
    }
  }, [beginTurn, submit]);

  /** Says something on the companion's own initiative, such as a greeting, with live captions. */
  const announce = useCallback(
    (text: string) => {
      const thisTurn = beginTurn();
      setHeard('');
      setNotice('none');
      speak(text, thisTurn);
    },
    [beginTurn, speak],
  );

  /** Background listening during the photo screensaver: wakes and captures the first spoken sentence. */
  const startStandby = useCallback(() => {
    const Ctor = getRecognitionCtor();
    if (!Ctor || !standbyRef.current) return;

    const thisTurn = beginTurn();
    setCaption(null);
    const active = new Ctor();
    active.lang = 'en-US';
    active.continuous = false;
    active.interimResults = true;
    active.maxAlternatives = 1;

    let woke = false;
    let finalText = '';
    let latestText = '';
    let errorCode = '';

    const wakeNow = () => {
      if (woke || thisTurn !== turn.current) return;
      woke = true;
      // Promote this recognition session to an active turn before notifying the view.
      isStandbySession.current = false;
      setStandbyListening(false);
      setHeard('');
      setCaption(null);
      setNotice('none');
      setStatus('listening');
      onWakeRef.current?.();
    };

    const word = wakeWordsRef.current && wakeWordsRef.current.length > 0 ? wakeWordsRef.current : null;
    /** With a wake word, only what comes after it is the request. */
    const requestIn = (text: string) => (word ? afterWakeWord(text, word) : text);

    // Without a wake word, any speech wakes the screen at once.
    if (!word) {
      active.onspeechstart = () => {
        wakeNow();
      };
    }
    active.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) finalText += result[0].transcript;
        else interim += result[0].transcript;
      }
      latestText = `${finalText} ${interim}`.trim();
      if (thisTurn !== turn.current || !latestText) return;
      // Other talking in the room is ignored until the wake word is heard.
      if (!woke && word && wakeWordEnd(latestText, word) < 0) return;
      wakeNow();
      const request = requestIn(latestText);
      setHeard(request);
      if (request && endEarlyRef.current?.(request)) {
        try {
          active.stop();
        } catch {
          // Already stopping.
        }
      }
    };
    active.onerror = (event) => {
      errorCode = event.error;
    };
    active.onend = () => {
      if (thisTurn !== turn.current) return;
      recognition.current = null;
      isStandbySession.current = false;

      const said = (finalText || latestText).trim();
      if (woke) {
        standbyBlocked.current = false;
        setVoiceInputFailed(false);
        const request = requestIn(said);
        // "Birdie, take a picture" is handled at once; "Birdie" on its own listens for the request.
        if (request) void submit(request);
        else listen();
        return;
      }

      if (
        errorCode === 'not-allowed' ||
        errorCode === 'service-not-allowed' ||
        errorCode === 'audio-capture' ||
        errorCode === 'language-not-supported'
      ) {
        // Quietly pause background wake without showing an error banner on the photo frame.
        standbyBlocked.current = true;
        setStandbyListening(false);
        setStatus('idle');
        return;
      }

      // Silence, or talking without the wake word: listen again after a brief pause.
      if (standbyRef.current) {
        const delay = errorCode === 'network' ? 3000 : 350;
        timers.current.push(
          window.setTimeout(() => {
            if (thisTurn === turn.current && standbyRef.current && !standbyBlocked.current) {
              startStandby();
            }
          }, delay),
        );
      } else {
        setStandbyListening(false);
      }
    };

    recognition.current = active;
    isStandbySession.current = true;
    try {
      active.start();
      setStandbyListening(true);
    } catch {
      recognition.current = null;
      isStandbySession.current = false;
      standbyBlocked.current = true;
      setStandbyListening(false);
    }
  }, [beginTurn, submit, listen]);

  /** Lets the user explicitly enable voice-wake from the screensaver if auto-start needed a tap. */
  const enableStandby = useCallback(() => {
    standbyBlocked.current = false;
    if (standbyRef.current) startStandby();
  }, [startStandby]);

  useEffect(() => {
    if (standby) {
      if (status === 'idle' && canListen && !voiceInputFailed && !standbyBlocked.current && !isStandbySession.current) {
        startStandby();
      }
    } else if (isStandbySession.current) {
      // The user woke the screen by tapping; stop the background standby listener cleanly.
      beginTurn();
    }
  }, [standby, status, canListen, voiceInputFailed, startStandby, beginTurn]);

  /** Stops listening or speaking and returns to idle. */
  const stop = useCallback(() => {
    beginTurn();
    setStatus('idle');
    setCaption(null);
  }, [beginTurn]);

  /**
   * The one big button: start listening, or finish listening. Tapping while the companion is talking
   * cuts it off and listens straight away, so a request is never lost to an extra tap.
   */
  const toggle = useCallback(() => {
    if (status === 'idle' || status === 'speaking') listen();
    else if (status === 'listening') recognition.current?.stop();
  }, [status, listen]);

  // Voices load asynchronously in most browsers; asking early means they are ready for the first reply.
  useEffect(() => {
    const synth = getSynth();
    if (!synth) return;
    synth.getVoices();
    const warm = () => void synth.getVoices();
    synth.addEventListener?.('voiceschanged', warm);
    return () => synth.removeEventListener?.('voiceschanged', warm);
  }, []);

  // Leaving the screen (for example opening the Family view) ends the turn quietly.
  useEffect(() => () => void beginTurn(), [beginTurn]);

  return {
    status,
    heard,
    caption,
    notice,
    canListen,
    voiceInputFailed,
    standbyListening,
    enableStandby,
    toggle,
    submit,
    stop,
    announce,
  };
}
