import { Capacitor } from '@capacitor/core';
import { AdWaterfall } from 'capacitor-ad-waterfall';
import { ADS_CONFIG } from '../config/adsConfig';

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
 * The waterfall order (Unity Ads -> Start.io) lives in the native plugin; this
 * module only talks to the `AdWaterfall` Capacitor proxy, and the proxy's web
 * implementation is a safe no-op.
 */

export interface RewardedAdOutcome {
  rewarded: boolean;
  /** 'unity' | 'startio' | 'none' | 'web' */
  provider: string;
  /** 'skipped' | 'unavailable' | 'error' | 'busy' */
  reason?: string;
}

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
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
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
  if (initialized) return true;
  if (initializePromise) return initializePromise;

  initializePromise = (async () => {
    if (!isNativeRuntime()) return false;
    try {
      await AdWaterfall.initialize({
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
export async function showRewardedAd(reason: string): Promise<RewardedAdOutcome> {
  if (showInFlight) {
    return { rewarded: false, provider: 'none', reason: 'busy' };
  }

  showInFlight = (async (): Promise<RewardedAdOutcome> => {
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
    if (!ready) return UNAVAILABLE;

    try {
      const result = await AdWaterfall.showRewarded({ placement: reason });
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

/** True only inside the native shell (web builds have no rewarded inventory). */
export function isRewardedAdSupported(): boolean {
  return isNativeRuntime();
}

/** True when at least one provider has a rewarded video loaded. */
export async function isRewardedAdReady(): Promise<boolean> {
  if (!isNativeRuntime()) return false;
  try {
    const ready = await AdWaterfall.isRewardedReady();
    return Boolean(ready?.unity || ready?.startio);
  } catch {
    return false;
  }
}

/** Human-readable message for a non-rewarded outcome. */
export function getAdUnavailableMessage(outcome: RewardedAdOutcome): string {
  if (outcome.reason === 'skipped') {
    return 'Reward not granted — the video was closed early.';
  }
  if (outcome.reason === 'busy') {
    return 'An ad is already opening. Please wait a moment.';
  }
  return ADS_CONFIG.unavailableMessage;
}
