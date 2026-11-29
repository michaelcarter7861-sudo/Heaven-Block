import { useSyncExternalStore } from 'react';
import { PORTAL } from './portalConfig';

/**
 * Tiny EN/RU UI dictionary for portal builds (Yandex Games requires Russian).
 *
 * Deliberately small and dependency-free: only the core labels a portal
 * reviewer sees are translated. Everything else keeps its existing English
 * copy, so the rest of the UI is untouched.
 */

export type PortalLang = 'en' | 'ru';

export interface PortalCopy {
  play: string;
  endless: string;
  story: string;
  pause: string;
  resume: string;
  replay: string;
  exit: string;
  score: string;
  best: string;
  gameOver: string;
  watchAdToContinue: string;
  adUnavailable: string;
  settings: string;
  sound: string;
  theme: string;
}

const EN: PortalCopy = {
  play: 'Play',
  endless: 'Endless',
  story: 'Story',
  pause: 'Pause',
  resume: 'Resume',
  replay: 'Replay',
  exit: 'Exit',
  score: 'Score',
  best: 'Best',
  gameOver: 'Game Over',
  watchAdToContinue: 'Watch Ad to Continue',
  adUnavailable: 'Ad unavailable right now. Please try again in a moment.',
  settings: 'Settings',
  sound: 'Sound',
  theme: 'Theme',
};

const RU: PortalCopy = {
  play: 'Играть',
  endless: 'Бесконечный',
  story: 'Сюжет',
  pause: 'Пауза',
  resume: 'Продолжить',
  replay: 'Заново',
  exit: 'Выход',
  score: 'Счёт',
  best: 'Рекорд',
  gameOver: 'Игра окончена',
  watchAdToContinue: 'Смотреть рекламу, чтобы продолжить',
  adUnavailable: 'Реклама сейчас недоступна. Попробуйте позже.',
  settings: 'Настройки',
  sound: 'Звук',
  theme: 'Тема',
};

let currentLang: PortalLang = 'en';
const listeners = new Set<(lang: PortalLang) => void>();

export function setPortalLang(lang: PortalLang): void {
  if (currentLang === lang) return;
  currentLang = lang;
  for (const listener of listeners) listener(lang);
}

export function getPortalLang(): PortalLang {
  return currentLang;
}

/** Subscribe to language changes; returns an unsubscribe function. */
export function subscribePortalLang(listener: (lang: PortalLang) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Re-render a component whenever the portal language changes (Yandex switches
 * to RU after `YaGames.init()` resolves, i.e. after the first paint).
 */
export function usePortalLang(): PortalLang {
  return useSyncExternalStore(subscribePortalLang, getPortalLang, () => 'en' as PortalLang);
}

/**
 * Translate a core label. Local (non-portal) builds always get English so the
 * Android app and website keep their current copy.
 */
export function t(key: keyof PortalCopy, lang: PortalLang = currentLang): string {
  if (!PORTAL) return EN[key];
  const dict = lang === 'ru' ? RU : EN;
  return dict[key] ?? EN[key];
}

export const PORTAL_STRINGS = { en: EN, ru: RU } as const;
