import { IS_PORTAL_BUILD, PORTAL } from '../config/portalConfig';
import { getPortalLang, setPortalLang, t, type PortalLang } from '../config/portalI18n';

/**
 * HTML5 portal SDK adapter (CrazyGames SDK v3 + Yandex Games YaGames SDK).
 *
 * Every call is defensive: outside a portal (local dev, website, Android) the
 * globals are missing and each helper silently no-ops. Portal builds never touch
 * Capacitor, AdMob, Unity Ads or Start.io.
 */

export interface PortalAdResult {
  rewarded: boolean;
  provider: string;
  reason?: string;
}

// ---------------------------------------------------------------------------
// Minimal SDK typings (only what HavenBlocks uses)
// ---------------------------------------------------------------------------

interface CrazyGamesAdCallbacks {
  adStarted?: () => void;
  adFinished?: () => void;
  adError?: (error?: unknown) => void;
}

interface CrazyGamesSdk {
  init?: () => Promise<void> | void;
  game?: {
    gameplayStart?: () => void;
    gameplayStop?: () => void;
    happytime?: () => void;
  };
  ad?: {
    requestAd?: (
      type: 'rewarded' | 'midgame',
      callbacks?: CrazyGamesAdCallbacks
    ) => Promise<void> | void;
  };
}

interface YandexSdk {
  features?: {
    LoadingAPI?: { ready?: () => void };
    GameplayAPI?: { start?: () => void; stop?: () => void };
  };
  environment?: {
    i18n?: { lang?: string };
  };
  adv?: {
    showRewardedVideo?: (options?: {
      callbacks?: {
        onOpen?: () => void;
        onRewarded?: () => void;
        onClose?: () => void;
        onError?: (error?: unknown) => void;
      };
    }) => void;
  };
}

declare global {
  interface Window {
    CrazyGames?: { SDK?: CrazyGamesSdk };
    YaGames?: { init?: () => Promise<YandexSdk> };
  }
}

let crazySdk: CrazyGamesSdk | null = null;
let yandexSdk: YandexSdk | null = null;
let initPromise: Promise<{ lang: PortalLang }> | null = null;
let loadingApiReady = false;

function crazy(): CrazyGamesSdk | null {
  if (typeof window === 'undefined') return null;
  return crazySdk ?? window.CrazyGames?.SDK ?? null;
}

function yandex(): YandexSdk | null {
  if (typeof window === 'undefined') return null;
  return yandexSdk ?? null;
}

function markYandexReady(): void {
  if (loadingApiReady) return;
  try {
    yandexSdk?.features?.LoadingAPI?.ready?.();
    loadingApiReady = true;
  } catch {
    // A portal SDK hiccup must never break the game boot.
  }
}

/**
 * Initialize the active portal SDK once. Safe to call repeatedly and outside a
 * portal: it always resolves, defaulting to English.
 */
export async function initPortal(): Promise<{ lang: PortalLang }> {
  if (initPromise) return initPromise;

  initPromise = (async (): Promise<{ lang: PortalLang }> => {
    if (!IS_PORTAL_BUILD || typeof window === 'undefined') {
      return { lang: 'en' };
    }

    if (PORTAL === 'crazy') {
      try {
        const sdk = window.CrazyGames?.SDK ?? null;
        if (sdk?.init) await sdk.init();
        crazySdk = sdk;
      } catch (error) {
        console.warn('[portalSdk] CrazyGames init failed:', error);
      }
      setPortalLang('en');
      return { lang: 'en' };
    }

    if (PORTAL === 'yandex') {
      try {
        if (window.YaGames?.init) {
          yandexSdk = await window.YaGames.init();
          markYandexReady();
        }
      } catch (error) {
        console.warn('[portalSdk] YaGames init failed:', error);
      }
      const raw = String(yandexSdk?.environment?.i18n?.lang ?? '').toLowerCase();
      const lang: PortalLang = raw.startsWith('ru') ? 'ru' : 'en';
      setPortalLang(lang);
      return { lang };
    }

    return { lang: 'en' };
  })().catch(() => ({ lang: 'en' as PortalLang }));

  return initPromise;
}

/** Call when the player can start playing (loading screen is gone). */
export function notifyGameplayStart(): void {
  if (!IS_PORTAL_BUILD) return;
  try {
    if (PORTAL === 'crazy') {
      crazy()?.game?.gameplayStart?.();
      return;
    }
    if (PORTAL === 'yandex') {
      markYandexReady();
      yandex()?.features?.GameplayAPI?.start?.();
    }
  } catch {
    // Never let portal telemetry break gameplay.
  }
}

/** Call on pause, game over, victory, or exit to title. */
export function notifyGameplayStop(): void {
  if (!IS_PORTAL_BUILD) return;
  try {
    if (PORTAL === 'crazy') {
      crazy()?.game?.gameplayStop?.();
      return;
    }
    if (PORTAL === 'yandex') {
      yandex()?.features?.GameplayAPI?.stop?.();
    }
  } catch {
    // Never let portal telemetry break gameplay.
  }
}

/** "Happy time" hook: level-up or a big multi-line clear (CrazyGames only). */
export function notifyHappyTime(): void {
  if (PORTAL !== 'crazy') return;
  try {
    crazy()?.game?.happytime?.();
  } catch {
    // ignore
  }
}

/**
 * Show a portal rewarded video.
 *
 * QA guarantee: `onAudioPause()` fires as soon as the ad opens and
 * `onAudioResume()` fires on EVERY exit path (completed, closed, skipped and
 * error), exactly once, so game audio can neither leak over an ad nor stay
 * muted forever.
 */
export async function showPortalRewardedAd(
  onAudioPause: () => void,
  onAudioResume: () => void
): Promise<PortalAdResult> {
  const provider = PORTAL === 'crazy' ? 'crazygames' : PORTAL === 'yandex' ? 'yandex' : 'portal';

  if (!IS_PORTAL_BUILD) {
    onAudioPause();
    onAudioResume();
    return { rewarded: false, provider: 'web', reason: 'unavailable' };
  }

  let paused = false;
  let resumed = false;
  const pauseAudio = () => {
    if (paused) return;
    paused = true;
    try {
      onAudioPause();
    } catch {
      // ignore
    }
  };
  const resumeAudio = () => {
    if (resumed) return;
    resumed = true;
    try {
      onAudioResume();
    } catch {
      // ignore
    }
  };

  const unavailable = (): PortalAdResult => ({
    rewarded: false,
    provider,
    reason: 'unavailable',
  });

  // ---- CrazyGames ---------------------------------------------------------
  if (PORTAL === 'crazy') {
    const sdk = crazy();
    if (!sdk?.ad?.requestAd) {
      pauseAudio();
      resumeAudio();
      return unavailable();
    }

    return new Promise<PortalAdResult>((resolve) => {
      let settled = false;
      const finish = (result: PortalAdResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        resumeAudio();
        resolve(result);
      };

      // Safety net: a portal callback that never fires must not mute the game
      // or hang the reward promise.
      const watchdog = setTimeout(() => finish(unavailable()), 90_000);

      // Mute before requesting: `adStarted` may fire synchronously, and a single
      // early pause guarantees the game is silent the instant the ad appears.
      pauseAudio();

      try {
        void sdk.ad?.requestAd?.('rewarded', {
          adStarted: () => pauseAudio(),
          adFinished: () => finish({ rewarded: true, provider: 'crazygames' }),
          adError: (error) => {
            console.warn('[portalSdk] CrazyGames rewarded ad error:', error);
            finish({ rewarded: false, provider: 'crazygames', reason: 'unavailable' });
          },
        });
      } catch (error) {
        console.warn('[portalSdk] CrazyGames rewarded ad threw:', error);
        finish(unavailable());
      }
    });
  }

  // ---- Yandex Games -------------------------------------------------------
  if (PORTAL === 'yandex') {
    const showRewardedVideo = yandex()?.adv?.showRewardedVideo;
    if (!showRewardedVideo) {
      pauseAudio();
      resumeAudio();
      return unavailable();
    }

    return new Promise<PortalAdResult>((resolve) => {
      let settled = false;
      let didReward = false;
      const finish = (result: PortalAdResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        resumeAudio();
        resolve(result);
      };

      const watchdog = setTimeout(() => finish({ rewarded: false, provider: 'yandex', reason: 'unavailable' }), 90_000);

      // The ad is starting; mute immediately rather than waiting for onOpen,
      // which may fire asynchronously (or not at all on older SDK builds).
      pauseAudio();

      try {
        showRewardedVideo({
          callbacks: {
            onOpen: () => pauseAudio(),
            onRewarded: () => {
              didReward = true;
            },
            onClose: () =>
              finish({
                rewarded: didReward,
                provider: 'yandex',
                reason: didReward ? undefined : 'skipped',
              }),
            onError: (error) => {
              console.warn('[portalSdk] Yandex rewarded ad error:', error);
              finish({ rewarded: false, provider: 'yandex', reason: 'unavailable' });
            },
          },
        });
      } catch (error) {
        console.warn('[portalSdk] Yandex rewarded ad threw:', error);
        finish({ rewarded: false, provider: 'yandex', reason: 'unavailable' });
      }
    });
  }

  pauseAudio();
  resumeAudio();
  return unavailable();
}

/** Localized copy for the active portal language. */
export function portalText(key: Parameters<typeof t>[0]): string {
  return t(key, getPortalLang());
}

export type { PortalLang };
