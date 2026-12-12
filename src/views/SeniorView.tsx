import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { wantsPhoto } from '../camera/photoCommands';
import { ask } from '../companion/companion';
import { DateTimeHeader } from '../components/DateTimeHeader';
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
}

/** Set once the greeting has been heard, so coming back from the Family view or the camera does not repeat it. */
let greeted = false;

function greetingFor(name: string): string {
  return `Good morning ${name}, the weather is lovely today, you should go for a brisk walk today to enjoy it.`;
}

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

export function SeniorView({ seniorName, getState, recordCheckIn, onOpenFamily, onOpenCamera }: Props) {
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

  // "Take a picture" opens the camera the moment it is heard, without waiting for a pause.
  const speech = useSpeech({ respond, intercept, endEarly: wantsPhoto });
  const { status, caption, heard, notice, canListen } = speech;

  // Greet the senior as soon as the app opens.
  const { announce } = speech;
  useEffect(() => {
    if (greeted) return;
    const text = greetingFor(seniorName);
    // The words appear as captions right away. Browsers only allow speaking aloud after the page has
    // been tapped or clicked once, so without that it is spoken on the first tap instead.
    announce(text);
    if (navigator.userActivation?.hasBeenActive ?? true) {
      greeted = true;
      return;
    }
    const onFirstTouch = (event: Event) => {
      // This first tap only plays the greeting; it does not also start listening or open anything.
      event.preventDefault();
      event.stopPropagation();
      stopWaiting();
      greeted = true;
      announce(text);
    };
    const stopWaiting = () => {
      window.removeEventListener('click', onFirstTouch, true);
      window.removeEventListener('keydown', onFirstTouch, true);
    };
    window.addEventListener('click', onFirstTouch, true);
    window.addEventListener('keydown', onFirstTouch, true);
    return stopWaiting;
  }, [announce, seniorName]);

  const [typed, setTyped] = useState('');
  const typedInput = useRef<HTMLInputElement>(null);
  const showTyping = !canListen || speech.voiceInputFailed;

  const onPress = () => {
    if (!canListen && status === 'idle') typedInput.current?.focus();
    else speech.toggle();
  };

  const onTypedSubmit = (event: FormEvent) => {
    event.preventDefault();
    void speech.submit(typed);
    setTyped('');
  };

  const label = statusLabel(status, canListen);
  const showHeard = heard && (status === 'listening' || status === 'thinking');

  return (
    <main className="senior">
      <div className="senior-top">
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
        <PromptPills onPick={(prompt) => void speech.submit(prompt)} />
      </footer>
    </main>
  );
}
