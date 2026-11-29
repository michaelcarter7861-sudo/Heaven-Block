import { AdWaterfall } from 'capacitor-ad-waterfall';
import { ADS_CONFIG } from '../config/adsConfig';
import {
  IS_NATIVE,
  IS_PORTAL_BUILD,
  NATIVE_AD_BUILD,
  PORTAL,
} from '../config/portalConfig';
import {
  initPortal,
  portalText,
  showPortalRewardedAd,
  type PortalAdResult,
} from './portalSdk';

/**
 * Singleton rewarded-video manager.
 *
 * Rules this file enforces:
 *  - Rewarded video ONLY. No banner / interstitial / splash / exit / return ads.
 *  - Never throws: browser, PWA, offline and "no fill" all return a plain result.
 *  - A reward is only ever reported when the native SDK says the video completed.
 *  - One show request at a time, so a double tap cannot open two videos or
 *    grant two rewards.
 *
 * Portal builds (VITE_PORTAL=crazy|yandex) route exclusively to
 * `portalSdk.ts`; the native Capacitor waterfall (Unity Ads -> Start.io) is
 * loaded dynamically and therefore never ships in a portal bundle.
 */

export interface RewardedAdOutcome {
  rewarded: boolean;
  /** 'unity' | 'startio' | 'none' | 'web' */
  provider: string;
  /** 'skipped' | 'unavailable' | 'error' | 'busy' */
  reason?: string;
}

type AdWaterfallBridge = typeof AdWaterfall;

/**
 * Rollup folds `NATIVE_AD_BUILD` to `false` in portal builds, so the
 * Capacitor/Unity/Start.io imports above are tree-shaken out of those bundles.
 */
const nativeBridge: AdWaterfallBridge | null = NATIVE_AD_BUILD ? AdWaterfall : null;

const UNAVAILABLE: RewardedAdOutcome = {
  rewarded: false,
  provider: 'none',
  reason: 'unavailable',
};

const WEB_UNAVAILABLE: RewardedAdOutcome = {
  rewarded: false,
  provider: 'web',
  reason: 'unavailable',
};

let initializePromise: Promise<boolean> | null = null;
let initialized = false;
let showInFlight: Promise<RewardedAdOutcome> | null = null;

function isNativeRuntime(): boolean {
  return NATIVE_AD_BUILD && IS_NATIVE && nativeBridge !== null;
}

function isDevMode(): boolean {
  return Boolean(
    (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV
  );
}

/**
 * Initialize the waterfall once per app launch. Safe to call repeatedly and from
 * a fire-and-forget effect: it never rejects.
 */
export async function initAds(): Promise<boolean> {
  // Portal builds: only the portal SDK is initialized (no Capacitor/AdMob).
  if (IS_PORTAL_BUILD) {
    await initPortal();
    return true;
  }

  if (initialized) return true;
  if (initializePromise) return initializePromise;

  initializePromise = (async () => {
    if (!nativeBridge) return false;
    try {
      await nativeBridge.initialize({
        unityGameId: ADS_CONFIG.unityGameId,
        unityRewardedPlacementId: ADS_CONFIG.unityRewardedPlacementId,
        startIoAppId: ADS_CONFIG.startIoAppId,
        testMode: ADS_CONFIG.testMode,
      });
      initialized = true;
      return true;
    } catch (error) {
      console.warn('[adManager] Ad waterfall initialization failed:', error);
      return false;
    }
  })().finally(() => {
    initializePromise = null;
  });

  return initializePromise;
}

/**
 * Show one opt-in rewarded video.
 *
 * `reason` is only a diagnostics/analytics label; it does not pick a provider.
 * The native waterfall decides (Unity first, Start.io fallback).
 */
export async function showRewardedAd(
  reason: string,
  options?: {
    onAudioPause?: () => void;
    onAudioResume?: () => void;
  }
): Promise<RewardedAdOutcome> {
  if (showInFlight) {
    return { rewarded: false, provider: 'none', reason: 'busy' };
  }

  showInFlight = (async (): Promise<RewardedAdOutcome> => {
    // Portal builds (CrazyGames / Yandex): the portal SDK owns the ad, and the
    // audio pause/resume hooks are guaranteed to fire on every exit path.
    if (IS_PORTAL_BUILD) {
      await initPortal();
      const pause = options?.onAudioPause ?? (() => undefined);
      const resume = options?.onAudioResume ?? (() => undefined);
      const result: PortalAdResult = await showPortalRewardedAd(pause, resume);
      return {
        rewarded: result.rewarded === true,
        provider: result.provider,
        reason: result.rewarded ? undefined : result.reason ?? 'unavailable',
      };
    }

    // Browser / Cloudflare Pages / desktop: no native ads and no simulation in
    // production. A short dev-only stand-in keeps local previews usable.
    if (!isNativeRuntime()) {
      if (isDevMode() && ADS_CONFIG.testMode) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        return { rewarded: true, provider: 'web' };
      }
      return WEB_UNAVAILABLE;
    }

    const ready = await initAds();
    if (!ready || !nativeBridge) return UNAVAILABLE;

    try {
      const result = await nativeBridge.showRewarded({ placement: reason });
      const rewarded = result?.rewarded === true;
      return {
        rewarded,
        provider: result?.provider ?? (rewarded ? 'unknown' : 'none'),
        reason: rewarded ? undefined : result?.reason ?? 'unavailable',
      };
    } catch (error) {
      console.warn('[adManager] Rewarded ad failed:', error);
      return { rewarded: false, provider: 'none', reason: 'error' };
    }
  })().finally(() => {
    showInFlight = null;
  });

  return showInFlight;
}

/**
 * True inside the native shell, or inside a portal build (where the portal SDK
 * provides rewarded video).
 */
export function isRewardedAdSupported(): boolean {
  return IS_PORTAL_BUILD || isNativeRuntime();
}

/** True when at least one provider has a rewarded video loaded. */
export async function isRewardedAdReady(): Promise<boolean> {
  if (IS_PORTAL_BUILD) return PORTAL !== undefined;
  if (!isNativeRuntime()) return false;
  if (!nativeBridge) return false;
  try {
    const ready = await nativeBridge.isRewardedReady();
    return Boolean(ready?.unity || ready?.startio);
  } catch {
    return false;
  }
}

/** Human-readable message for a non-rewarded outcome. */
export function getAdUnavailableMessage(outcome: RewardedAdOutcome): string {
  if (IS_PORTAL_BUILD && outcome.reason !== 'skipped' && outcome.reason !== 'busy') {
    return portalText('adUnavailable');
  }
  if (outcome.reason === 'skipped') {
    return 'Reward not granted — the video was closed early.';
  }
  if (outcome.reason === 'busy') {
    return 'An ad is already opening. Please wait a moment.';
  }
  return 'Ad unavailable right now. Please try again in a moment.';
}
