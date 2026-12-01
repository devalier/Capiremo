import { describe, expect, it } from 'vitest';
import { messageFromDraft, withAsr, withInterpretations, withTypedCorrection } from '../state/messages';
import { defaultAi } from '../storage/store';
import type { Draft, Message } from '../types';
import { SPEAKER_ID } from '../types';
import { effectiveEngine } from './client';
import { guessLang } from './lang';
import { bestText, configKey, displayTopic, needsProcessing, spokenText } from './messageText';

const audio = { data: new ArrayBuffer(4), mimeType: 'audio/mp4', durationMs: 1000, demo: false };
const draft: Draft = { id: 'd', recipientId: 'paul', createdAt: 0, audio, interrupted: false };
const base = (): Message => messageFromDraft(draft, 'm', 'saved-on-device');
const heard = (m: Message, text: string) => withAsr(m, { status: 'done', text, detectedLanguages: [], provider: 't' });
const cand = (text: string) => ({ text, status: 'unverified' as const, uncertaintyNotes: [], provider: 't', createdAt: 0 });
const server = { ...defaultAi, serverUrl: 'https://api.example', token: 'x'.repeat(20) };

describe('engine selection', () => {
  it('auto uses the server when configured, otherwise the phone', () => {
    expect(effectiveEngine(defaultAi)).toBe('device');
    expect(effectiveEngine(server)).toBe('server');
    expect(effectiveEngine({ ...server, engine: 'off' })).toBe('off');
  });
});

describe('message text', () => {
  it('prefers confirmed > AI reading > raw transcript', () => {
    let m = heard(base(), 'chow pole');
    expect(bestText(m)).toEqual({ text: 'chow pole', source: 'heard' });
    m = withInterpretations(m, [cand('Ciao Paul')]);
    expect(bestText(m)?.source).toBe('ai');
    m = withTypedCorrection(m, 'Ciao Paul, come stai', 'x');
    expect(bestText(m)).toEqual({ text: 'Ciao Paul, come stai', source: 'confirmed' });
  });

  it('speaks an unconfirmed AI reading as a guess, in the right language', () => {
    expect(spokenText(withInterpretations(heard(base(), 'x'), [cand('Ciao Paul, come stai?')]))).toEqual({
      text: 'Forse: Ciao Paul, come stai?',
      lang: 'it',
    });
    expect(spokenText(withInterpretations(heard(base(), 'x'), [cand('See you on Sunday')]))?.text).toBe('Probably: See you on Sunday');
    expect(spokenText(heard(base(), 'See you on Sunday'))?.text).toBe('See you on Sunday');
    expect(spokenText(base())).toBeNull();
  });

  it('topic: AI label, else first words of the text, else none', () => {
    expect(displayTopic({ ...heard(base(), 'a b c d'), topic: 'Sunday lunch' })).toBe('Sunday lunch');
    expect(displayTopic(heard(base(), 'See you on Sunday, ok?'))).toBe('See you on…');
    expect(displayTopic(heard(base(), 'Ciao!'))).toBe('Ciao');
    expect(displayTopic(base())).toBeNull();
  });

  it('guesses Italian vs English', () => {
    expect(guessLang('Ho mangiato bene oggi')).toBe('it');
    expect(guessLang('I did not sleep well')).toBe('en');
  });
});

describe('automatic processing', () => {
  it('transcribes anything not yet transcribed (unless demo or off)', () => {
    expect(needsProcessing(base(), defaultAi)).toBe(true);
    expect(needsProcessing(base(), { ...defaultAi, engine: 'off' })).toBe(false);
    expect(needsProcessing({ ...base(), audio: { ...audio, demo: true } }, defaultAi)).toBe(false);
  });
  it('asks for a topic only when the server is set up; failures stay eligible for retry', () => {
    const m = heard(base(), 'hello');
    expect(needsProcessing(m, defaultAi)).toBe(false); // device only: no topic service
    expect(needsProcessing(m, server)).toBe(true);
    expect(needsProcessing({ ...m, topic: 'Hello' }, server)).toBe(false);
    expect(needsProcessing({ ...m, ai: { status: 'failed', note: '', model: null } }, server)).toBe(true);
    expect(needsProcessing(withAsr(base(), { status: 'failed', reason: 'x' }), server)).toBe(true);
    const fromFamily = { ...m, senderId: 'paul', recipientId: SPEAKER_ID };
    expect(needsProcessing(fromFamily, { ...server, interpret: false })).toBe(true);
    expect(needsProcessing(m, { ...server, interpret: false })).toBe(false);
  });
});

describe('retry key', () => {
  it('changes when the effective engine or server changes', () => {
    expect(configKey(defaultAi)).not.toBe(configKey(server));
    expect(configKey(server)).toBe(configKey({ ...server }));
  });
});
