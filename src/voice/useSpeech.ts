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

interface Options {
  /** Produces the companion's reply to what was said. */
  respond: (utterance: string) => Promise<string>;
  /** Return true to take over what was said (for example, opening the camera) instead of replying. */
  intercept?: (utterance: string) => boolean;
  /** Return true to stop listening as soon as this much has been heard, without waiting for silence. */
  endEarly?: (heardSoFar: string) => boolean;
}

/**
 * One voice conversation turn at a time: listen, think, speak with live captions.
 * Falls back gracefully: without speech recognition the caller can `submit` typed text,
 * and without speech synthesis the reply is shown as captions only.
 */
export function useSpeech({ respond, intercept, endEarly }: Options) {
  const [status, setStatus] = useState<VoiceStatus>('idle');
  const [heard, setHeard] = useState('');
  const [caption, setCaption] = useState<Caption | null>(null);
  const [notice, setNotice] = useState<VoiceNotice>('none');
  // True once the microphone was blocked or voice input broke, until it works again.
  const [voiceInputFailed, setVoiceInputFailed] = useState(false);

  const [canListen] = useState(() => getRecognitionCtor() !== undefined);

  // Each new turn gets a number; callbacks from an older turn check it and do nothing.
  const turn = useRef(0);
  const recognition = useRef<Recognition | null>(null);
  // Held in a ref so the browser cannot garbage-collect it mid-speech (which drops its end event).
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  const timers = useRef<number[]>([]);
  const respondRef = useRef(respond);
  const interceptRef = useRef(intercept);
  const endEarlyRef = useRef(endEarly);

  useEffect(() => {
    respondRef.current = respond;
    interceptRef.current = intercept;
    endEarlyRef.current = endEarly;
  }, [respond, intercept, endEarly]);

  const clearTimers = useCallback(() => {
    for (const id of timers.current) window.clearTimeout(id);
    timers.current = [];
  }, []);

  /** Starts a new turn, silencing whatever the previous one was doing. */
  const beginTurn = useCallback(() => {
    turn.current += 1;
    clearTimers();
    if (recognition.current) {
      const active = recognition.current;
      recognition.current = null;
      active.onresult = active.onerror = active.onend = null;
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
        setVoiceInputFailed(false);
        void submit(said);
        return;
      }
      setStatus('idle');
      if (errorCode === 'not-allowed' || errorCode === 'service-not-allowed') {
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

  return { status, heard, caption, notice, canListen, voiceInputFailed, toggle, submit, stop, announce };
}
