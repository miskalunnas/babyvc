import { useCallback, useEffect, useRef, useState } from 'react';
import {
  findNamedContact,
  findSendTarget,
  isCloseCommand,
  isNo,
  isRetakeCommand,
  isSaveCommand,
  isSendRequest,
  isShutterCommand,
  isYes,
} from '../camera/photoCommands';
import { fetchContacts, sendPhoto, type Contact } from '../contacts/contactsApi';
import { getRecognitionCtor, getSynth, pickVoice, type Recognition } from '../voice/useSpeech';

interface Props {
  /** Used in the reminder after a picture is sent. */
  seniorName: string;
  onClose: () => void;
}

/**
 * offer: just asked "Would you like to send it to someone?". choose: asked "Who should I send it to?".
 * confirm: asked "Send this picture to Anna?". sending: waiting for Messages. review: looking at the picture.
 */
type Mode = 'starting' | 'live' | 'offer' | 'choose' | 'confirm' | 'sending' | 'review' | 'error';

/** Ignore further commands for this long after one fires, so one "cheese" takes one picture. */
const COMMAND_COOLDOWN_MS = 1500;
/** The picture is taken by itself this long after the camera is showing. */
const AUTO_SHOT_SECONDS = 2;

function fileName(at: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `photo-${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}.jpg`;
}

/** Until this time, anything the microphone hears is the companion's own voice and is thrown away. */
let quietUntil = 0;

/** Says a short line, then calls `done`. Calls `done` anyway if the browser cannot speak. */
function say(text: string, done?: () => void) {
  const synth = getSynth();
  if (!synth) {
    done?.();
    return;
  }
  synth.cancel();
  quietUntil = Number.POSITIVE_INFINITY;
  const line = new SpeechSynthesisUtterance(text);
  const voice = pickVoice(synth);
  if (voice) line.voice = voice;
  line.rate = 0.9;
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    quietUntil = Date.now() + 400;
    done?.();
  };
  line.onend = finish;
  line.onerror = finish;
  synth.speak(line);
  window.setTimeout(finish, 6000);
}

/** "Anna", or "Anna or Peter", or "Anna, Peter or Sam". */
function nameList(contacts: Contact[]): string {
  const names = contacts.map((c) => c.name);
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

/**
 * Full-screen camera, run entirely by voice. The picture is taken by itself two seconds after the
 * camera is showing, with a countdown on screen. Afterwards the companion offers to send it, asks who to, and texts
 * it by iMessage once confirmed.
 * Saying "close" or "done" goes back.
 */
export function CameraView({ seniorName, onClose }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [mode, setMode] = useState<Mode>('starting');
  const [photo, setPhoto] = useState<{ url: string; at: Date } | null>(null);
  const [flash, setFlash] = useState(false);
  /** True once the live picture is actually on screen; the countdown starts from then. */
  const [playing, setPlaying] = useState(false);
  /** Seconds left before the picture is taken, or null when no countdown is running. */
  const [countdown, setCountdown] = useState<number | null>(null);
  // 'pending' until listening starts; buttons appear only if voice turns out not to work ('off').
  const [voice, setVoice] = useState<'pending' | 'on' | 'off'>(() => (getRecognitionCtor() ? 'pending' : 'off'));
  const voiceOn = voice !== 'off';
  const [saved, setSaved] = useState(false);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [target, setTarget] = useState<Contact | null>(null);
  const [sentTo, setSentTo] = useState<string[]>([]);
  const [problem, setProblem] = useState('');

  const modeRef = useRef(mode);
  modeRef.current = mode;
  const contactsRef = useRef(contacts);
  contactsRef.current = contacts;

  useEffect(() => {
    fetchContacts()
      .then(setContacts)
      .catch(() => setContacts([]));
  }, []);

  const capture = useCallback(() => {
    const v = video.current;
    const current = modeRef.current;
    if (current !== 'live' || !v || !v.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // The preview is mirrored like a mirror; the saved picture is too, so it matches what was seen.
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(v, 0, 0);
    setPhoto({ url: canvas.toDataURL('image/jpeg', 0.9), at: new Date() });
    setSaved(false);
    setSentTo([]);
    setProblem('');
    setFlash(true);
    window.setTimeout(() => setFlash(false), 250);
    // With someone to send to, offer right away; otherwise just confirm the picture was taken.
    if (contactsRef.current.length > 0) {
      setMode('offer');
      say('Got it. Would you like to send it to someone?');
    } else {
      setMode('review');
      say('Got it.');
    }
  }, []);

  const save = useCallback(() => {
    if (!photo) return;
    const link = document.createElement('a');
    link.href = photo.url;
    link.download = fileName(photo.at);
    link.click();
    setSaved(true);
    say('Saved.');
  }, [photo]);

  const retake = useCallback(() => {
    setPhoto(null);
    setSaved(false);
    setSentTo([]);
    setProblem('');
    setTarget(null);
    // The video element comes back fresh, so the countdown waits for it to start playing again.
    setPlaying(false);
    setMode('live');
  }, []);

  /** Asks before sending, so a misheard name never sends a picture to the wrong person. */
  const askToSend = useCallback((contact: Contact) => {
    setTarget(contact);
    setProblem('');
    setMode('confirm');
    say(`Send this picture to ${contact.name}?`);
  }, []);

  const askWho = useCallback(() => {
    if (contacts.length === 0) {
      setProblem('No one is set up for pictures yet. Your family can add people in the Family view.');
      say('No one is set up for pictures yet.');
    } else {
      setProblem('');
      setMode('choose');
      say(`Who should I send it to? I can send it to ${nameList(contacts)}.`);
    }
  }, [contacts]);

  const confirmSend = useCallback(async () => {
    if (!photo || !target || modeRef.current !== 'confirm') return;
    setMode('sending');
    try {
      await sendPhoto(target.id, photo.url);
      setSentTo((names) => [...names, target.name]);
      setProblem('');
      say(`Sent, make sure you take your medication today ${seniorName}.`);
    } catch {
      setProblem(`I could not send it to ${target.name}. Please try again in a moment.`);
      say('I am sorry, that did not work.');
    }
    setTarget(null);
    setMode('review');
  }, [photo, target, seniorName]);

  const cancelSend = useCallback(() => {
    setTarget(null);
    setMode('review');
    say('All right.');
  }, []);

  // Keep the latest handlers reachable from the long-lived recognition callbacks.
  const actions = useRef({ capture, save, retake, askToSend, askWho, confirmSend, cancelSend, onClose, contacts });
  actions.current = { capture, save, retake, askToSend, askWho, confirmSend, cancelSend, onClose, contacts };

  // Start the camera.
  useEffect(() => {
    let cancelled = false;
    if (!navigator.mediaDevices?.getUserMedia) {
      setMode('error');
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream.current = s;
        if (video.current) video.current.srcObject = s;
        setMode('live');
      })
      .catch(() => !cancelled && setMode('error'));
    return () => {
      cancelled = true;
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
    };
  }, []);

  // The video element is replaced when going back from review, so reattach the stream.
  useEffect(() => {
    if (mode === 'live' && video.current && stream.current && video.current.srcObject !== stream.current) {
      video.current.srcObject = stream.current;
    }
  }, [mode]);

  // Once the camera is showing, count down and take the picture by itself.
  useEffect(() => {
    if (mode !== 'live' || !playing) {
      setCountdown(null);
      return;
    }
    let left = AUTO_SHOT_SECONDS;
    setCountdown(left);
    const tick = window.setInterval(() => {
      left -= 1;
      if (left > 0) {
        setCountdown(left);
        return;
      }
      window.clearInterval(tick);
      setCountdown(null);
      capture();
    }, 1000);
    return () => window.clearInterval(tick);
  }, [mode, playing, capture]);

  // Listen for commands the whole time the camera is open.
  useEffect(() => {
    const Ctor = getRecognitionCtor();
    if (!Ctor) return;
    let alive = true;
    let active: Recognition | null = null;
    let lastCommandAt = 0;
    let restartTimer = 0;

    const handle = (text: string, isFinal: boolean): boolean => {
      if (Date.now() - lastCommandAt < COMMAND_COOLDOWN_MS) return false;
      const a = actions.current;
      const current = modeRef.current;
      let acted = true;
      if (current === 'confirm') {
        // Wait for the whole answer, so "no, wait" is not cut short at "no".
        if (!isFinal) return false;
        if (isNo(text)) a.cancelSend();
        else if (isYes(text)) void a.confirmSend();
        else acted = false;
      } else if (current === 'offer' || current === 'choose') {
        // Answers to "Would you like to send it to someone?" and "Who should I send it to?".
        if (!isFinal) return false;
        const named = findNamedContact(text, a.contacts);
        if (named) a.askToSend(named);
        else if (isNo(text)) a.cancelSend();
        else if (current === 'offer' && (isYes(text) || isSendRequest(text))) a.askWho();
        else if (isCloseCommand(text)) a.onClose();
        else if (isRetakeCommand(text)) a.retake();
        else acted = false;
      } else if (current === 'sending') {
        acted = false;
      } else if (isCloseCommand(text)) {
        a.onClose();
      } else if (current === 'review') {
        // Names are matched on the finished sentence, so "send it to" is not answered before the name.
        const sendTo = isFinal ? findSendTarget(text, a.contacts) : null;
        if (sendTo === 'unknown') a.askWho();
        else if (sendTo) a.askToSend(sendTo);
        else if (/\b(send|text|share|message)\b/i.test(text)) acted = false;
        else if (isSaveCommand(text)) a.save();
        else if (isRetakeCommand(text) || isShutterCommand(text)) a.retake();
        else acted = false;
      } else {
        acted = false;
      }
      if (acted) lastCommandAt = Date.now();
      return acted;
    };

    const start = () => {
      if (!alive) return;
      const r = new Ctor();
      r.lang = 'en-US';
      r.continuous = true;
      r.interimResults = true;
      r.maxAlternatives = 1;
      const handled = new Set<number>();
      r.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          if (handled.has(i)) continue;
          const result = event.results[i];
          // Heard while the companion was talking: its own voice. Never act on this stretch of speech.
          if (Date.now() < quietUntil || getSynth()?.speaking) {
            handled.add(i);
            continue;
          }
          if (handle(result[0].transcript, result.isFinal)) handled.add(i);
        }
      };
      r.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed' || event.error === 'audio-capture') {
          alive = false;
          setVoice('off');
        }
      };
      r.onend = () => {
        active = null;
        if (alive) restartTimer = window.setTimeout(start, 100);
      };
      active = r;
      try {
        r.start();
        setVoice('on');
      } catch {
        setVoice('off');
      }
    };

    // Listen straight away so the picture can be taken quickly. The short cue has no command words,
    // and anything heard while it plays is thrown away anyway.
    start();
    say('Smile.');

    return () => {
      alive = false;
      window.clearTimeout(restartTimer);
      getSynth()?.cancel();
      if (active) {
        active.onresult = active.onerror = active.onend = null;
        try {
          active.abort();
        } catch {
          // Already stopped.
        }
      }
    };
  }, []);

  const showingPhoto = photo && mode !== 'starting' && mode !== 'live' && mode !== 'error';
  const firstName = contacts[0]?.name.split(/\s+/)[0];

  let hint = ' ';
  if (mode === 'live') {
    hint = voiceOn
      ? 'Taking the picture in a moment. Smile! Say \u201Cclose\u201D to stop.'
      : 'Taking the picture in a moment. Smile!';
  } else if (mode === 'starting') {
    hint = '\u00A0';
  } else if (mode === 'offer') {
    hint = 'Would you like to send it to someone? Say \u201Cyes\u201D, a name, or \u201Cno\u201D.';
  } else if (mode === 'choose') {
    hint = `Who should I send it to? Say ${nameList(contacts)}.`;
  } else if (mode === 'confirm' && target) {
    hint = `Send this picture to ${target.name}? Say “yes” or “no”.`;
  } else if (mode === 'sending' && target) {
    hint = `Sending to ${target.name}...`;
  } else if (mode === 'review') {
    if (problem) hint = problem;
    else if (sentTo.length > 0) hint = `Sent to ${sentTo.join(' and ')}. Say “again” for another, or “done” to go back.`;
    else if (!voiceOn) hint = 'Send it, save it, take another, or go back.';
    else if (firstName) hint = `Say “send it to ${firstName}”, “save”, “again”, or “done”.`;
    else hint = 'Say “save” to keep it, “again” for another, or “done” to go back.';
  }

  return (
    <main className="camera">
      {!voiceOn && (
        <div className="camera-top">
          <button type="button" className="family-link" onClick={onClose}>
            Close camera
          </button>
        </div>
      )}

      <div className="camera-frame">
        {showingPhoto ? (
          <img className="camera-media" src={photo.url} alt="The picture you just took" />
        ) : (
          <video
            ref={video}
            className="camera-media camera-media--mirror"
            autoPlay
            playsInline
            muted
            onPlaying={() => setPlaying(true)}
          />
        )}
        {mode === 'starting' && <p className="camera-overlay">Opening the camera...</p>}
        {mode === 'live' && countdown !== null && (
          <span className="camera-countdown" aria-hidden="true">
            {countdown}
          </span>
        )}
        {mode === 'error' && (
          <p className="camera-overlay">
            The camera is not available. Please allow camera access in the browser, then try again.
          </p>
        )}
        {flash && <span className="camera-flash" aria-hidden="true" />}
      </div>

      <p className="camera-hint" role="status">
        {hint}
      </p>

      {/* Everything is done by voice. Buttons appear only when the microphone cannot be used. */}
      {!voiceOn && (
        <div className="camera-actions">
          {mode === 'live' && (
            <button type="button" className="shutter" onClick={capture} aria-label="Take the picture">
              <span className="shutter-inner" aria-hidden="true" />
            </button>
          )}
          {(mode === 'offer' || mode === 'choose') && (
            <>
              {contacts.map((contact) => (
                <button
                  key={contact.id}
                  type="button"
                  className="btn btn--primary camera-btn"
                  onClick={() => askToSend(contact)}
                >
                  Send to {contact.name}
                </button>
              ))}
              <button type="button" className="btn camera-btn" onClick={cancelSend}>
                No thanks
              </button>
            </>
          )}
          {mode === 'confirm' && (
            <>
              <button type="button" className="btn btn--primary camera-btn" onClick={() => void confirmSend()}>
                Yes, send it
              </button>
              <button type="button" className="btn camera-btn" onClick={cancelSend}>
                No
              </button>
            </>
          )}
          {mode === 'review' && (
            <>
              {contacts.map((contact) => (
                <button
                  key={contact.id}
                  type="button"
                  className="btn btn--primary camera-btn"
                  onClick={() => askToSend(contact)}
                >
                  {sentTo.includes(contact.name) ? `Sent to ${contact.name}` : `Send to ${contact.name}`}
                </button>
              ))}
              <button type="button" className="btn camera-btn" onClick={save} disabled={saved}>
                {saved ? 'Saved' : 'Save picture'}
              </button>
              <button type="button" className="btn camera-btn" onClick={retake}>
                Take another
              </button>
              <button type="button" className="btn btn--quiet camera-btn" onClick={onClose}>
                Done
              </button>
            </>
          )}
        </div>
      )}
    </main>
  );
}
