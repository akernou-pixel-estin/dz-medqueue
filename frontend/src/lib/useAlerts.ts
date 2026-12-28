import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { Notice } from '../api/client';
import { noticeBody, noticeTitle } from './notices';
import { usePrefs } from './prefs';

/** Deux notes courtes, fabriquées sur place : aucun fichier son à télécharger. */
export function chime() {
  try {
    const audio = new AudioContext();
    [660, 880].forEach((pitch, i) => {
      const note = audio.createOscillator();
      const volume = audio.createGain();
      const at = audio.currentTime + i * 0.16;
      note.frequency.value = pitch;
      volume.gain.setValueAtTime(0.0001, at);
      volume.gain.exponentialRampToValueAtTime(0.18, at + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
      note.connect(volume).connect(audio.destination);
      note.start(at);
      note.stop(at + 0.32);
    });
    setTimeout(() => void audio.close(), 900);
  } catch {
    // Le navigateur bloque le son avant le premier clic : le message reste à l'écran.
  }
}

/** Son et bandeau du système pour un message arrivé pendant que l'application est ouverte. */
export function useAlerts(notices: Notice[] | undefined) {
  const { t } = useTranslation();
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (!notices) return;
    const newest = notices[0]?.id ?? 0;
    const before = last.current;
    last.current = Math.max(newest, before ?? 0);
    if (before === null || newest <= before) return; // première lecture : rien de nouveau
    const { sound, banner } = usePrefs.getState();
    if (sound) chime();
    if (banner && 'Notification' in window && Notification.permission === 'granted')
      new Notification(noticeTitle(t, notices[0]!), {
        body: noticeBody(t, notices[0]!),
        icon: '/icone.svg',
      });
  }, [notices, t]);
}
