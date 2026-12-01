import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { say, stopSaying } from './audio/feedback';
import { usePlayer } from './audio/usePlayer';
import { Big, Icon } from './components/ui';
import { makeT, speechLang } from './i18n';
import { Caregiver } from './screens/Caregiver';
import { Home } from './screens/Home';
import { People } from './screens/People';
import { Messages } from './screens/Messages';
import { Person } from './screens/Person';
import { PhoneSetup } from './screens/PhoneSetup';
import { Talk } from './screens/Talk';
import { Train } from './screens/Train';
import { asrAvailable, serverReady, speakOnServer } from './ai/client';
import { configKey, needsProcessing, spokenText } from './ai/messageText';
import { recoverInterrupted, useAi } from './ai/useAi';
import { draftAtRisk } from './state/flow';
import { conversation, unplayedFrom } from './state/messages';
import { useTalkFlow, type Services } from './state/useTalkFlow';
import { defaultContacts, defaultSettings, requestPersistence, type Settings } from './storage/store';
import type { Contact, Message, TrainingExample } from './types';
import { SPEAKER_ID } from './types';

type View =
  | { name: 'home' }
  | { name: 'people' }
  | { name: 'person'; id: string }
  | { name: 'talk' }
  | { name: 'messages'; id: string }
  | { name: 'caregiver' }
  | { name: 'train' }
  | { name: 'phone'; id: string; back: 'people' | 'caregiver' };

export function App({ services }: { services: Services }) {
  const { store } = services;
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [contacts, setContacts] = useState<Contact[]>(defaultContacts);
  const [messages, setMessages] = useState<Message[]>([]);
  const [training, setTraining] = useState<TrainingExample[]>([]);
  const [vocabulary, setVocabulary] = useState<string[]>([]);
  const [persistent, setPersistent] = useState<boolean | null>(null);
  const [caregiverUnlocked, setCaregiverUnlocked] = useState(false);
  const [rawView, setView] = useState<View>(() => (location.hash === '#caregiver' ? { name: 'caregiver' } : { name: 'home' }));
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  useEffect(() => {
    void Promise.all([store.getSettings(), store.getContacts(), store.getMessages(), store.getTraining(), store.getVocabulary()]).then(
      ([s, c, m, tr, v]) => {
        setSettings(s);
        setContacts(c);
        setMessages(m.map(recoverInterrupted));
        setTraining(tr);
        setVocabulary(v);
      },
    );
    void requestPersistence().then(setPersistent);
  }, [store]);

  const t = useMemo(() => makeT(settings.labels), [settings.labels]);
  const locale = settings.labels === 'it' ? 'it-IT' : 'en-GB';

  const upsertMessage = useCallback((m: Message) => {
    setMessages((prev) => [...prev.filter((x) => x.id !== m.id), m]);
  }, []);

  const saveMessage = useCallback(
    (m: Message) => {
      upsertMessage(m);
      void store.putMessage(m);
    },
    [store, upsertMessage],
  );

  const { flow, dispatch, talk, recordAgain, level, maxReached } = useTalkFlow({
    services,
    forceDemo: settings.forceDemoAudio,
    sounds: settings.sounds,
    onMessage: upsertMessage,
  });
  const view: View = rawView.name === 'talk' && flow.kind === 'idle' ? { name: 'home' } : rawView;

  const aiTools = useAi({ settings, contacts, vocabulary, training, messages, saveMessage });
  const aiRef = useRef(aiTools);
  aiRef.current = aiTools;

  const player = usePlayer();
  const [synthSpeaking, setSynthSpeaking] = useState<string | null>(null);

  // Automatic text: work through messages that still need a transcript or topic, one at a time.
  const queueBusy = useRef(false);
  const attempted = useRef(new Set<string>()); // message id + configuration already tried
  useEffect(() => {
    if (queueBusy.current) return;
    const key = configKey(settings.ai);
    const next = messages.find((m) => needsProcessing(m, settings.ai) && !attempted.current.has(`${m.id}|${key}`));
    if (!next) return;
    attempted.current.add(`${next.id}|${key}`);
    queueBusy.current = true;
    void aiRef.current.processMessage(next).finally(() => {
      queueBusy.current = false;
      setMessages((prev) => [...prev]); // re-run this effect for the next message
    });
  }, [messages, settings.ai]);

  /** SPEAK: read the message text aloud — natural server voice if available, else the phone's best voice. */
  function speakMessage(m: Message) {
    const id = `${m.id}:tts`;
    if (player.playing === id || synthSpeaking === id) {
      player.stop();
      stopSaying();
      setSynthSpeaking(null);
      return;
    }
    const s = spokenText(m);
    if (!s) return;
    stopSaying();
    setSynthSpeaking(null);
    if (m.tts && m.tts.text === s.text) return player.play(id, m.tts.audio);
    const phoneVoice = () => {
      player.stop();
      setSynthSpeaking(id);
      say(s.text, s.lang === 'it' ? 'it-IT' : 'en-GB', () => setSynthSpeaking((cur) => (cur === id ? null : cur)));
    };
    if (!serverReady(settings.ai)) return phoneVoice();
    player.prime(id); // keep iOS's permission to play while we fetch the voice
    void speakOnServer(settings.ai, s.text).then((clip) => {
      if (!clip) return phoneVoice();
      const latest = messagesRef.current.find((x) => x.id === m.id) ?? m;
      saveMessage({ ...latest, tts: { text: s.text, audio: clip } });
      player.play(id, clip);
    });
  }
  const contactOf = useCallback(
    (id: string) => contacts.find((c) => c.id === id) ?? { id, name: id, photo: null, order: 99, phone: null, country: null },
    [contacts],
  );

  // Spoken confirmation of major state changes (optional, caregiver setting).
  useEffect(() => {
    if (!settings.speak) return;
    const first = (s: string) => s.split('\n')[0];
    const map: Partial<Record<typeof flow.kind, string>> = {
      recording: first(t('recording')),
      review: first(t('reviewHint')),
      sent: flow.kind === 'sent' ? first(t('sent', { name: contactOf(flow.recipientId).name })) : '',
    };
    const msg = map[flow.kind];
    if (msg) say(msg, speechLang(settings.labels));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow.kind]);

  // Any active flow takes over the screen, so a draft is never hidden mid-task.
  useEffect(() => {
    if (flow.kind !== 'idle' && flow.kind !== 'review' && view.name !== 'caregiver' && view.name !== 'train') setView({ name: 'talk' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow.kind]);

  // Keep the hash in sync so the caregiver page can be bookmarked; everything else is "#".
  useEffect(() => {
    const h = view.name === 'caregiver' || view.name === 'train' ? '#caregiver' : '';
    if (location.hash !== h) history.replaceState(null, '', h || location.pathname);
  }, [view]);

  function goHome() {
    player.stop();
    if (flow.kind === 'recording') dispatch({ type: 'STOP' }); // keep what was said
    else dispatch({ type: 'HOME' });
    setView({ name: 'home' });
  }

  function playMessage(m: Message) {
    player.toggle(m.id, m.audio, () => {
      if (m.recipientId === SPEAKER_ID && !m.playedByRecipient) saveMessage({ ...m, playedByRecipient: true });
    });
  }

  const pending = draftAtRisk(flow);
  // Sent screen has its own big HOME as the main action; avoid two identical buttons.
  const showHome =
    view.name !== 'home' &&
    view.name !== 'caregiver' &&
    view.name !== 'train' &&
    view.name !== 'phone' && // keypad uses the full screen and has its own CANCEL
    !(view.name === 'talk' && flow.kind === 'sent');

  function saveContacts(c: Contact[]) {
    setContacts(c);
    void store.putContacts(c);
  }

  let body: React.ReactNode;
  if (view.name === 'caregiver') {
    body = (
      <Caregiver
        contacts={contacts}
        messages={messages}
        settings={settings}
        playing={player.playing}
        persistent={persistent}
        services={{ delivery: services.delivery.name, remote: services.delivery.remote }}
        trainingCount={training.length}
        onTrain={() => setView({ name: 'train' })}
        onPlay={playMessage}
        onSettings={(s) => {
          setSettings(s);
          void store.putSettings(s);
        }}
        onContacts={saveContacts}
        unlocked={caregiverUnlocked}
        onUnlock={() => setCaregiverUnlocked(true)}
        onEditPhone={(id) => setView({ name: 'phone', id, back: 'caregiver' })}
        onMessage={saveMessage}
        onWipe={async () => {
          player.stop();
          await store.wipe();
          location.hash = '';
          location.reload();
        }}
        onClose={() => setView({ name: 'home' })}
      />
    );
  } else if (view.name === 'train') {
    body = (
      <Train
        settings={settings}
        contacts={contacts}
        training={training}
        vocabulary={vocabulary}
        prompt={aiTools.prompt}
        playing={player.playing}
        onPlay={(id, audio) => player.toggle(id, audio)}
        transcribe={aiTools.runTranscribe}
        interpret={aiTools.runInterpret}
        onSave={(e) => {
          setTraining((prev) => [...prev.filter((x) => x.id !== e.id), e]);
          void store.putTraining(e);
        }}
        onDelete={(id) => {
          setTraining((prev) => prev.filter((x) => x.id !== id));
          void store.deleteTraining(id);
        }}
        onVocabulary={(v) => {
          setVocabulary(v);
          void store.putVocabulary(v);
        }}
        onPhrases={(ph) => {
          const s = { ...settings, phrases: ph };
          setSettings(s);
          void store.putSettings(s);
        }}
        onClose={() => {
          player.stop();
          setView({ name: 'caregiver' });
        }}
      />
    );
  } else if (view.name === 'phone') {
    const c = contactOf(view.id);
    const back = view.back;
    body = (
      <PhoneSetup
        key={c.id}
        t={t}
        contact={c}
        onCancel={() => setView(back === 'people' ? { name: 'people' } : { name: 'caregiver' })}
        onSave={(phone, country) => {
          saveContacts(contacts.map((x) => (x.id === c.id ? { ...x, phone, country } : x)));
          setView(back === 'people' ? { name: 'person', id: c.id } : { name: 'caregiver' });
        }}
      />
    );
  } else if (view.name === 'talk' && flow.kind !== 'idle') {
    body = (
      <Talk
        t={t}
        flow={flow}
        contactOf={contactOf}
        dispatch={dispatch}
        playing={player.playing}
        playFailed={player.failed}
        onPlay={() => flow.kind === 'review' && player.toggle(flow.draft.id, flow.draft.audio)}
        onRecordAgain={(demo) => {
          player.stop();
          recordAgain(demo || settings.forceDemoAudio);
        }}
        onRetry={(id, demo) => talk(id, demo)}
        onHome={goHome}
        onMessages={(id) => {
          dispatch({ type: 'HOME' });
          setView({ name: 'messages', id });
        }}
        maxReached={maxReached}
        remoteDelivery={services.delivery.remote}
        level={level}
      />
    );
  } else if (view.name === 'people') {
    body = (
      <People
        t={t}
        contacts={[...contacts].sort((a, b) => a.order - b.order)}
        unplayed={(id) => unplayedFrom(messages, id)}
        onContact={(id) => setView(contactOf(id).phone ? { name: 'person', id } : { name: 'phone', id, back: 'people' })}
      />
    );
  } else if (view.name === 'person') {
    const c = contactOf(view.id);
    body = (
      <Person
        t={t}
        contact={c}
        unplayed={unplayedFrom(messages, c.id)}
        onTalk={() => {
          if (pending) return setView({ name: 'talk' }); // finish the existing draft first
          talk(c.id);
          setView({ name: 'talk' });
        }}
        onMessages={() => setView({ name: 'messages', id: c.id })}
      />
    );
  } else if (view.name === 'messages') {
    const c = contactOf(view.id);
    body = (
      <Messages
        t={t}
        locale={locale}
        contact={c}
        messages={conversation(messages, c.id)}
        playing={player.playing}
        playFailed={player.failed}
        canTranscribe={asrAvailable(settings.ai)}
        speaking={synthSpeaking ?? player.playing}
        onPlay={playMessage}
        onSpeak={speakMessage}
        onTranscribe={(m) => void aiTools.processMessage(m)}
      />
    );
  } else {
    body = (
      <Home
        t={t}
        contacts={contacts}
        slots={settings.appSlots}
        unplayedTotal={contacts.reduce((n, c) => n + unplayedFrom(messages, c.id), 0)}
        pendingDraft={flow.kind === 'review' || flow.kind === 'error' || flow.kind === 'confirm-discard' ? pending : null}
        canUndo={flow.kind === 'idle' && !!flow.discarded}
        onPeople={() => setView({ name: 'people' })}
        onOpenDraft={() => setView({ name: 'talk' })}
        onUndo={() => {
          dispatch({ type: 'UNDO_DISCARD' });
          setView({ name: 'talk' });
        }}
        onAdmin={() => setView({ name: 'caregiver' })}
      />
    );
  }

  return (
    <div className={`app labels-${settings.labels}`}>
      {showHome && (
        <nav className="topbar">
          <Big label={t('home')} variant="quiet" size="m" icon={Icon.home} onClick={goHome} />
        </nav>
      )}
      {body}
    </div>
  );
}
