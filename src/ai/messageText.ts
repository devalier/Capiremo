// What the message list shows and speaks. Pure, unit-tested.
import type { AiSettings } from '../storage/store';
import type { Message } from '../types';
import { SPEAKER_ID } from '../types';
import { asrAvailable, effectiveEngine, serverReady } from './client';
import { guessLang } from './lang';

/** Best available text, most trustworthy first. */
export function bestText(m: Message): { text: string; source: 'confirmed' | 'ai' | 'heard' } | null {
  if (m.verified) return { text: m.verified.confirmedText, source: 'confirmed' };
  if (m.interpretations[0]) return { text: m.interpretations[0].text, source: 'ai' };
  if (m.asr.status === 'done' && m.asr.text.trim()) return { text: m.asr.text.trim(), source: 'heard' };
  return null;
}

/**
 * Text to read aloud. An unconfirmed AI reading is introduced as a guess, so a listener
 * never takes it for the speaker's exact words.
 */
export function spokenText(m: Message): { text: string; lang: 'it' | 'en' } | null {
  const b = bestText(m);
  if (!b) return null;
  const lang = guessLang(b.text);
  const text = b.source === 'ai' ? `${lang === 'it' ? 'Forse' : 'Probably'}: ${b.text}` : b.text;
  return { text, lang };
}

/** 1–3 word label for the list: AI topic, else the first words of the best text. */
export function displayTopic(m: Message): string | null {
  if (m.topic?.trim()) return m.topic.trim();
  const b = bestText(m);
  if (!b) return null;
  const w = b.text.split(/\s+/).filter(Boolean);
  return w.slice(0, 3).join(' ').replace(/[.,!?;:]+$/, '') + (w.length > 3 ? '…' : '');
}

/**
 * Does this message still need automatic work (transcription and/or a topic)?
 * Failed attempts count as needing work; the caller remembers which configuration already
 * tried (see configKey) so a failure is retried only after the settings change.
 */
export function needsProcessing(m: Message, ai: AiSettings): boolean {
  if (m.audio.demo || !asrAvailable(ai)) return false;
  if (m.asr.status === 'not-requested' || m.asr.status === 'failed' || m.asr.status === 'unavailable') return true;
  if (m.asr.status !== 'done' || !m.asr.text.trim()) return false;
  if (m.topic || !serverReady(ai) || m.ai?.status === 'pending') return false;
  // Speaker messages get interpretation (+topic) when enabled; family messages just a topic.
  return m.senderId === SPEAKER_ID ? ai.interpret : true;
}

/** Identifies the AI configuration an attempt was made with. */
export function configKey(ai: AiSettings): string {
  return [effectiveEngine(ai), ai.serverUrl, ai.token, ai.interpret, ai.deviceModel].join('|');
}
