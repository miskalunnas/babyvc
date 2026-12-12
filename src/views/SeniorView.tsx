import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { wantsPhoto } from '../camera/photoCommands';
import { ask } from '../companion/companion';
import { WAKE_WORD, WAKE_WORD_SPELLINGS } from '../companion/wakeWord';
import { DateTimeHeader } from '../components/DateTimeHeader';
import { PhotoScreensaver } from '../components/PhotoScreensaver';
import { PromptPills } from '../components/PromptPills';
import { VoiceButton } from '../components/VoiceButton';
import type { DayStore } from '../state/useDayState';
import { useSpeech, type VoiceNotice, type VoiceStatus } from '../voice/useSpeech';

interface Props {
  seniorName: string;
  getState: DayStore['getState'];
  recordCheckIn: DayStore['recordCheckIn'];
  onOpenFamily: () => void;
  /** Called when the senior asks to take a picture. */
  onOpenCamera: () => void;
  /** False on initial open (shows the photo screensaver); true when returning from Family or Camera. */
  initialAwake?: boolean;
}

/** Set once the greeting has been heard, so coming back from the Family view or the camera does not repeat it. */
let greeted = false;

const GREETING = 'Good morning.';

/** Return gently to the photo screensaver after this much quiet time on the active screen. */
const IDLE_TO_SCREENSAVER_MS = 25000;

const NOTICE_TEXT: Record<Exclude<VoiceNotice, 'none'>, string> = {
  'not-heard': 'I did not catch that. Tap and try again.',
  'mic-blocked': 'The microphone is switched off. You can type or tap a question below.',
  'voice-unavailable': 'Voice is not available right now. You can type or tap a question below.',
};

function statusLabel(status: VoiceStatus, canListen: boolean): string {
  if (status === 'listening') return "I'm listening...";
  if (status === 'thinking') return 'One moment...';
  if (status === 'speaking') return '';
  return canListen ? 'Tap to talk' : 'Type or tap a question';
}

export function SeniorView({
  seniorName,
  getState,
  recordCheckIn,
  onOpenFamily,
  onOpenCamera,
  initialAwake = false,
}: Props) {
  const [awake, setAwake] = useState(initialAwake);
  const [activityTick, setActivityTick] = useState(0);

  const wake = useCallback(() => {
    setAwake(true);
    setActivityTick((n) => n + 1);
  }, []);

  const respond = useCallback(
    async (utterance: string) => {
      const now = new Date();
      const result = await ask(utterance, getState(), now);
      recordCheckIn(utterance, result, now);
      return result.reply;
    },
    [getState, recordCheckIn],
  );

  const intercept = useCallback(
    (utterance: string) => {
      if (!wantsPhoto(utterance)) return false;
      onOpenCamera();
      return true;
    },
    [onOpenCamera],
  );

  // Set when the screen was woken by speech, so the greeting does not talk over what was said.
  const wokeByVoice = useRef(false);
  const wakeByVoice = useCallback(() => {
    wokeByVoice.current = true;
    wake();
  }, [wake]);

  // "Take a picture" opens the camera the moment it is heard, without waiting for a pause.
  // The family photos stay up until the wake word is said, e.g. "Birdie" or "Birdie, take a picture".
  const speech = useSpeech({
    respond,
    intercept,
    endEarly: wantsPhoto,
    standby: !awake,
    wakeWords: WAKE_WORD_SPELLINGS,
    onWake: wakeByVoice,
  });
  const { status, caption, heard, notice, canListen, standbyListening, enableStandby, stop, announce } = speech;

  // Greet the senior once per visit, when the screen first wakes from the photo screensaver.
  // Waking by tap counts as the click browsers require before speaking aloud. Waking by voice
  // skips the greeting, so it never talks over what the senior just said.
  useEffect(() => {
    if (!awake || greeted) return;
    greeted = true;
    if (!wokeByVoice.current) announce(GREETING);
  }, [awake, announce]);

  const [typed, setTyped] = useState('');
  const typedInput = useRef<HTMLInputElement>(null);
  const showTyping = !canListen || speech.voiceInputFailed;

  const sleep = useCallback(() => {
    stop();
    setAwake(false);
  }, [stop]);

  // After a period of quiet, fade gently back to the full-screen family photo frame.
  useEffect(() => {
    if (!awake || status !== 'idle' || typed.trim().length > 0) return;
    const id = window.setTimeout(() => {
      stop();
      setAwake(false);
    }, IDLE_TO_SCREENSAVER_MS);
    return () => window.clearTimeout(id);
  }, [awake, status, typed, activityTick, stop]);

  const markActive = () => {
    if (awake) setActivityTick((n) => n + 1);
  };

  const onPress = () => {
    markActive();
    if (!canListen && status === 'idle') typedInput.current?.focus();
    else speech.toggle();
  };

  const onTypedSubmit = (event: FormEvent) => {
    event.preventDefault();
    markActive();
    void speech.submit(typed);
    setTyped('');
  };

  const label = statusLabel(status, canListen);
  const showHeard = heard && (status === 'listening' || status === 'thinking');

  return (
    <>
      <main
        className={`senior${awake ? '' : ' senior--resting'}`}
        aria-hidden={!awake}
        onPointerDown={markActive}
        onKeyDown={markActive}
      >
        <div className="senior-top">
          <button type="button" className="family-link" onClick={sleep}>
            Photos
          </button>
          <button type="button" className="family-link" onClick={onOpenFamily}>
            Family
          </button>
        </div>

        <DateTimeHeader seniorName={seniorName} />

        <section className="stage" aria-label="Talk to your companion">
          <VoiceButton status={status} canListen={canListen} onPress={onPress} />

          <p className="status-label" role="status">
            {label || '\u00A0'}
          </p>

          <div className="spoken-area">
            {showHeard && <p className="heard">&ldquo;{heard}&rdquo;</p>}
            {caption && !showHeard && (
              <p className="caption">
                <span className="caption-spoken">{caption.text.slice(0, caption.spokenChars)}</span>
                <span className="caption-upcoming">{caption.text.slice(caption.spokenChars)}</span>
              </p>
            )}
            {!caption && !showHeard && notice !== 'none' && status === 'idle' && (
              <p className="notice">{NOTICE_TEXT[notice]}</p>
            )}
          </div>
        </section>

        <footer className="senior-bottom">
          {showTyping && (
            <form className="type-form" onSubmit={onTypedSubmit}>
              <label className="sr-only" htmlFor="typed-question">
                Type your question
              </label>
              <input
                id="typed-question"
                ref={typedInput}
                className="type-input"
                type="text"
                placeholder="Type your question"
                autoComplete="off"
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
              />
              <button type="submit" className="type-submit">
                Ask
              </button>
            </form>
          )}
          <PromptPills
            onPick={(prompt) => {
              markActive();
              void speech.submit(prompt);
            }}
          />
        </footer>
      </main>

      <PhotoScreensaver
        visible={!awake}
        seniorName={seniorName}
        wakeWord={WAKE_WORD}
        voiceWakeActive={standbyListening}
        canEnableVoiceWake={canListen && !speech.voiceInputFailed}
        // While listening for the name, a tap does not wake the screen; it does only when voice cannot work.
        onWake={standbyListening ? () => undefined : wake}
        onEnableVoiceWake={enableStandby}
        onOpenFamily={onOpenFamily}
      />
    </>
  );
}
