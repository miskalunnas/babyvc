import { useEffect, useState } from 'react';
import { formatLongDate, formatTime, greetingFor } from '../state/time';
import { useNow } from '../state/useNow';

interface PhotoSlide {
  src: string;
  /** Focal point so faces stay framed cleanly on both phone and landscape screens. */
  position: string;
}

const PHOTOS: readonly PhotoSlide[] = [
  { src: '/screensaver/photo-1.jpg', position: '55% 45%' },
  { src: '/screensaver/photo-2.jpg', position: '50% 25%' },
  { src: '/screensaver/photo-3.jpg', position: '50% 28%' },
  { src: '/screensaver/photo-4.jpg', position: '55% 22%' },
  { src: '/screensaver/photo-5.jpg', position: '50% 28%' },
];

/** How long each photo stays on screen before crossfading to the next. */
const SLIDE_MS = 9000;

interface Props {
  visible: boolean;
  seniorName: string;
  /** Said to wake the companion, e.g. "Birdie". */
  wakeWord: string;
  voiceWakeActive: boolean;
  canEnableVoiceWake: boolean;
  onWake: () => void;
  onEnableVoiceWake: () => void;
  onOpenFamily: () => void;
}

/**
 * Full-screen family photo frame shown while the device is resting.
 * Saying the wake word ("Birdie") wakes the companion. Tapping wakes it only when voice wake cannot run.
 */
export function PhotoScreensaver({
  visible,
  seniorName,
  wakeWord,
  voiceWakeActive,
  canEnableVoiceWake,
  onWake,
  onEnableVoiceWake,
  onOpenFamily,
}: Props) {
  const now = useNow();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (!visible) return;
    const id = window.setInterval(() => {
      setIndex((current) => (current + 1) % PHOTOS.length);
    }, SLIDE_MS);
    return () => window.clearInterval(id);
  }, [visible]);

  return (
    <section
      className={`screensaver${visible ? ' screensaver--visible' : ''}`}
      aria-label="Family photos"
      aria-hidden={!visible}
    >
      <div className="screensaver-photos" aria-hidden="true">
        {PHOTOS.map((photo, i) => (
          <img
            key={photo.src}
            src={photo.src}
            alt=""
            className={`screensaver-photo${i === index ? ' is-active' : ''}`}
            style={{ objectPosition: photo.position }}
          />
        ))}
      </div>

      <div className="screensaver-scrim" aria-hidden="true" />

      <button
        type="button"
        className="screensaver-wake"
        tabIndex={visible ? 0 : -1}
        aria-label={voiceWakeActive ? `Say ${wakeWord} to wake your companion` : 'Tap anywhere to wake your companion'}
        onClick={onWake}
      />

      <div className="screensaver-top">
        <button
          type="button"
          className="screensaver-family"
          tabIndex={visible ? 0 : -1}
          onClick={onOpenFamily}
        >
          Family
        </button>
      </div>

      <div className="screensaver-bottom">
        <div className="screensaver-clock">
          <p className="screensaver-time">{formatTime(now)}</p>
          <p className="screensaver-date">{formatLongDate(now)}</p>
          <p className="screensaver-greeting">
            {greetingFor(now)}, {seniorName}
          </p>
        </div>

        <div className="screensaver-cue">
          {voiceWakeActive ? (
            <p className="screensaver-status">
              <span className="screensaver-dot" aria-hidden="true" />
              Say &ldquo;{wakeWord}&rdquo; to wake
            </p>
          ) : canEnableVoiceWake ? (
            <div className="screensaver-enable-wrap">
              <button
                type="button"
                className="screensaver-enable"
                tabIndex={visible ? 0 : -1}
                onClick={onEnableVoiceWake}
              >
                Enable voice wake
              </button>
              <p className="screensaver-hint">or tap anywhere to talk</p>
            </div>
          ) : (
            <p className="screensaver-status">Tap anywhere to talk</p>
          )}
        </div>
      </div>
    </section>
  );
}
