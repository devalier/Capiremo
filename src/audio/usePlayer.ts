// One shared audio element. Playback always starts from a tap (required on iOS).

import { useCallback, useEffect, useRef, useState } from 'react';
import type { AudioClip } from '../types';

const SILENT_WAV =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

export function usePlayer() {
  const el = useRef<HTMLAudioElement | null>(null);
  const url = useRef<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const stop = useCallback(() => {
    el.current?.pause();
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
    setPlaying(null);
  }, []);

  useEffect(() => stop, [stop]);

  /** Start playing (replacing anything playing). */
  const play = useCallback(
    (id: string, clip: AudioClip, onPlayed?: () => void) => {
      stop();
      setFailed(null);
      const a = (el.current ??= new Audio());
      a.onended = null;
      a.onerror = null;
      url.current = URL.createObjectURL(new Blob([clip.data], { type: clip.mimeType }));
      a.src = url.current;
      a.onended = () => stop();
      a.onerror = () => {
        setFailed(id);
        stop();
      };
      setPlaying(id);
      a.play().then(
        () => onPlayed?.(),
        () => {
          setFailed(id);
          stop();
        },
      );
    },
    [stop],
  );

  const toggle = useCallback(
    (id: string, clip: AudioClip, onPlayed?: () => void) => {
      if (playing === id) return stop();
      play(id, clip, onPlayed);
    },
    [playing, stop, play],
  );

  /**
   * Call synchronously inside a tap before an await: plays silence on the shared element so iOS
   * lets the same element play the real audio when it arrives later.
   */
  const prime = useCallback((id: string) => {
    stop();
    const a = (el.current ??= new Audio());
    a.onended = null;
    a.onerror = null;
    a.src = SILENT_WAV;
    void a.play().catch(() => {});
    setPlaying(id);
  }, [stop]);

  return { playing, failed, toggle, play, stop, prime };
}
