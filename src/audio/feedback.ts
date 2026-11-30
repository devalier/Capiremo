// Non-visual confirmation of state changes. All best-effort: iOS has no Vibration API and
// the ring/silent switch mutes Web Audio.

let ctx: AudioContext | null = null;

export function beep(kind: 'start' | 'stop' | 'sent') {
  try {
    ctx ??= new AudioContext();
    void ctx.resume();
    const notes = kind === 'start' ? [523, 784] : kind === 'stop' ? [784, 523] : [523, 659, 784];
    notes.forEach((f, i) => {
      const o = ctx!.createOscillator();
      const g = ctx!.createGain();
      const t = ctx!.currentTime + i * 0.12;
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.2, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      o.connect(g).connect(ctx!.destination);
      o.start(t);
      o.stop(t + 0.12);
    });
  } catch {
    /* no audio feedback available */
  }
  try {
    navigator.vibrate?.(kind === 'start' ? 60 : 30);
  } catch {
    /* not supported (iOS) */
  }
}

/** Most natural installed voice for a language: Premium/Enhanced (iOS downloadable voices) first. */
function bestVoice(lang: string): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis?.getVoices() ?? [];
  const base = lang.slice(0, 2).toLowerCase();
  const matching = voices.filter((v) => v.lang.toLowerCase().startsWith(base));
  const score = (v: SpeechSynthesisVoice) =>
    (/premium/i.test(v.name) ? 4 : 0) + (/enhanced|siri|natural/i.test(v.name) ? 2 : 0) + (v.lang.toLowerCase() === lang.toLowerCase() ? 1 : 0);
  return matching.sort((a, b) => score(b) - score(a))[0];
}

export function say(text: string, lang: string, onEnd?: () => void) {
  try {
    const s = window.speechSynthesis;
    if (!s) return onEnd?.();
    s.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    const v = bestVoice(lang);
    if (v) u.voice = v;
    u.rate = 0.9;
    u.onend = () => onEnd?.();
    u.onerror = () => onEnd?.();
    s.speak(u);
  } catch {
    onEnd?.();
  }
}

export function stopSaying() {
  try {
    window.speechSynthesis?.cancel();
  } catch {
    /* not supported */
  }
}
