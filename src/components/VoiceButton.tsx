import type { VoiceStatus } from '../voice/useSpeech';

interface Props {
  status: VoiceStatus;
  /** False when the browser cannot listen; the button then shows a speech bubble instead of a microphone. */
  canListen: boolean;
  onPress: () => void;
}

const ARIA_LABEL: Record<VoiceStatus, string> = {
  idle: 'Tap to talk',
  listening: 'Listening. Tap when you have finished.',
  thinking: 'One moment',
  speaking: 'Speaking. Tap to talk.',
};

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
      <path d="M12 17.5V21" />
      <path d="M8.5 21h7" />
    </svg>
  );
}

function BubbleIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5z" />
    </svg>
  );
}

/** The one large, calm button. Its animation shows what the companion is doing. */
export function VoiceButton({ status, canListen, onPress }: Props) {
  return (
    <div className={`voice voice--${status}`}>
      <span className="voice-halo" aria-hidden="true" />
      <span className="voice-ring" aria-hidden="true" />
      <span className="voice-ring" aria-hidden="true" />
      <span className="voice-ring" aria-hidden="true" />
      <button
        type="button"
        className="voice-button"
        onClick={onPress}
        aria-label={canListen ? ARIA_LABEL[status] : status === 'idle' ? 'Type a question' : ARIA_LABEL[status]}
      >
        {status === 'thinking' && (
          <span className="voice-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        )}
        {status === 'speaking' && (
          <span className="voice-wave" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
            <span />
          </span>
        )}
        {(status === 'idle' || status === 'listening') && (
          <span className="voice-icon" aria-hidden="true">
            {canListen ? <MicIcon /> : <BubbleIcon />}
          </span>
        )}
      </button>
    </div>
  );
}
