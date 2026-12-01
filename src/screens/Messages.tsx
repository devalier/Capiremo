import { useState } from 'react';
import { formatWhen, type T } from '../i18n';
import type { Contact, Message } from '../types';
import { SPEAKER_ID } from '../types';
import { Avatar, Icon, Label } from '../components/ui';
import { displayTopic, spokenText } from '../ai/messageText';

interface Props {
  t: T;
  locale: string;
  contact: Contact;
  messages: Message[];
  playing: string | null;
  playFailed: string | null;
  canTranscribe: boolean;
  /** id currently playing/speaking (`<id>` for the voice, `<id>:tts` for SPEAK). */
  speaking: string | null;
  onPlay: (m: Message) => void;
  onSpeak: (m: Message) => void;
  onTranscribe: (m: Message) => void;
}

const first = (s: string) => s.split('\n')[0];

/** Newest first, so the latest message is always on screen without scrolling. */
export function Messages({ t, locale, contact, messages, playing, playFailed, canTranscribe, speaking, onPlay, onSpeak, onTranscribe }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <main className="screen messages">
      <header className="who">
        <Avatar contact={contact} size="m" />
        <h1>{contact.name}</h1>
      </header>
      {messages.length === 0 && (
        <p className="empty">
          <Label text={t('noMessages')} />
        </p>
      )}
      <ol className="msg-list">
        {messages.map((m) => {
          const mine = m.senderId === SPEAKER_ID;
          const isPlaying = playing === m.id;
          const isNew = !mine && !m.playedByRecipient;
          const who = mine ? first(t('you')) : contact.name;
          const when = formatWhen(m.createdAt, t, locale);
          const isOpen = open === m.id;
          const isSpeaking = speaking === `${m.id}:tts`;
          const spoken = spokenText(m);
          return (
            <li key={m.id} className={`msg ${mine ? 'mine' : 'theirs'}`}>
              <div className="msg-head">
                <span className="msg-topic" data-testid="msg-topic">
                  {displayTopic(m) ?? (busy(m) ? first(t('working')) : first(t('voiceMessage')))}
                </span>
                <span className="msg-who">
                  {who} · {when}
                  {isNew && <span className="badge small">{first(t('new'))}</span>}
                  {m.audio.demo && <span className="msg-demo"> · demo sound</span>}
                </span>
              </div>
              <div className="msg-actions">
                <button
                  type="button"
                  className={`act play ${isPlaying ? 'on' : ''}`}
                  onClick={() => onPlay(m)}
                  aria-label={`${isPlaying ? 'Stop' : 'Play'}: ${who}, ${when}`}
                >
                  <span className="act-icon" aria-hidden="true">
                    {isPlaying ? Icon.stop : Icon.play}
                  </span>
                  <span className="act-lbl">{first(isPlaying ? t('stopPlaying') : t('play'))}</span>
                </button>
                <button
                  type="button"
                  className={`act text ${isOpen ? 'on' : ''}`}
                  aria-expanded={isOpen}
                  aria-label={`${first(isOpen ? t('hideText') : t('showText'))}: ${who}, ${when}`}
                  onClick={() => setOpen(isOpen ? null : m.id)}
                >
                  <span className="act-icon aa" aria-hidden="true">
                    Aa
                  </span>
                  <span className="act-lbl">{first(t('showText'))}</span>
                </button>
                <button
                  type="button"
                  className={`act speak ${isSpeaking ? 'on' : ''}`}
                  disabled={!spoken}
                  aria-label={`${first(t('speak'))}: ${who}, ${when}`}
                  onClick={() => onSpeak(m)}
                >
                  <span className="act-icon" aria-hidden="true">
                    {isSpeaking ? Icon.stop : SpeakerIcon}
                  </span>
                  <span className="act-lbl">{first(t('speak'))}</span>
                </button>
              </div>
              {playFailed === m.id && <p className="tp-note">Playback failed on this device.</p>}
              {isOpen && <TextPanel t={t} m={m} canTranscribe={canTranscribe} onTranscribe={() => onTranscribe(m)} />}
            </li>
          );
        })}
      </ol>
    </main>
  );
}

const busy = (m: Message) => m.asr.status === 'pending' || m.ai?.status === 'pending';

const SpeakerIcon = (
  <svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor">
    <path d="M3 9v6h4l5 5V4L7 9H3Zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4Zm-2.5-8.8v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6Z" />
  </svg>
);

function TextPanel({ t, m, canTranscribe, onTranscribe }: { t: T; m: Message; canTranscribe: boolean; onTranscribe: () => void }) {
  const busy = m.asr.status === 'pending' || m.ai?.status === 'pending';
  const hasAsr = m.asr.status === 'done';
  return (
    <div className="text-panel" aria-live="polite">
      {m.verified && (
        <section className="tp verified">
          <h3>{first(t('confirmed'))}</h3>
          <p>{m.verified.confirmedText}</p>
        </section>
      )}

      {m.interpretations.length > 0 && (
        <section className="tp ai">
          <h3>{first(t('aiGuess'))}</h3>
          {m.interpretations.map((c, i) => (
            <p key={i}>
              <em>{c.text}</em>
            </p>
          ))}
        </section>
      )}
      {m.ai?.status === 'abstained' && (
        <section className="tp ai">
          <h3>{first(t('aiUnsure'))}</h3>
          {m.ai.note && <p className="tp-note">{m.ai.note}</p>}
        </section>
      )}

      {hasAsr && (
        <section className="tp asr">
          <h3>{first(t('heard'))}</h3>
          <p>{(m.asr as { text: string }).text || '…'}</p>
        </section>
      )}

      {busy && <p className="tp-status">{first(t('working'))}</p>}

      {!busy && !hasAsr && (
        <section className="tp empty">
          <p>{first(t('noTextYet'))}</p>
          {(m.asr.status === 'failed' || m.asr.status === 'unavailable') && <p className="tp-note">{m.asr.reason}</p>}
          {canTranscribe && !m.audio.demo ? (
            <button type="button" className="tp-btn" onClick={onTranscribe}>
              {first(t('transcribe'))}
            </button>
          ) : (
            !m.audio.demo && <p className="tp-note">{first(t('asrOff'))}</p>
          )}
        </section>
      )}
      {!busy && m.ai?.status === 'failed' && (
        <section className="tp empty">
          <p className="tp-note">AI: {m.ai.note}</p>
          {canTranscribe && (
            <button type="button" className="tp-btn" onClick={onTranscribe}>
              {first(t('transcribe'))}
            </button>
          )}
        </section>
      )}
    </div>
  );
}
