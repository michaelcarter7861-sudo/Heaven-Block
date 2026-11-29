/**
 * AdMob privacy surface (Settings row + `adConsentStatus`).
 *
 * AdMob is intentionally isolated: the HavenBlocks ad waterfall now runs through
 * `src/services/adManager.ts` (Unity Ads -> Start.io, rewarded video only).
 * Nothing in this file requests a banner, interstitial, splash, exit or return
 * ad, and the whole AdMob package can be deleted together with this file
 * without breaking the build (`monetization.ts` imports this module once).
 *
 * Google UMP only applies to AdMob inventory, so the consent result is reported
 * as "not required" for the current Unity + Start.io waterfall.
 */

export const REWARDED_AD_UNIT_ID = '';


export interface AdConsentResult {
  consentObtained: boolean;
  canRequestAds: boolean;
  privacyOptionsRequired: boolean;
  provider: 'ump_native' | 'unavailable';
  error?: string;
}

export interface NativeRewardedAdResult {
  rewarded: boolean;
  message?: string;
}

const NOT_REQUIRED_MESSAGE =
  'This build uses Unity Ads and Start.io rewarded video only. No Google UMP consent step is required.';

/**
 * Kept for Settings parity: true only inside the native Android/iOS shell.
 *
 * Read from Vite's compile-time platform constant instead of importing
 * @capacitor/core, so portal bundles stay free of Capacitor code.
 */
export function isAdMobAvailable(): boolean {
  try {
    const cap = (import.meta as unknown as { env?: { VITE_NATIVE?: string } }).env;
    return cap?.VITE_NATIVE === 'true';
  } catch {
    return false;
  }
}

export function isRewardedAdReady(): boolean {
  return false;
}

export async function preloadRewardedAd(): Promise<boolean> {
  return false;
}

/**
 * No-op consent surface. AdMob inventory is not requested by this build, so
 * there is nothing to consent to here; players still get the opt-in rewarded
 * video waterfall from Unity Ads / Start.io.
 */
export async function requestAdConsent(_options?: {
  showPrivacyOptions?: boolean;
}): Promise<AdConsentResult> {
  const native = isAdMobAvailable();
  return {
    consentObtained: native,
    canRequestAds: native,
    privacyOptionsRequired: false,
    provider: native ? 'ump_native' : 'unavailable',
    error: native ? undefined : NOT_REQUIRED_MESSAGE,
  };
}

/** Startup entry point; kept so `initAdMob()` call sites stay untouched. */
export async function initAdMob(): Promise<AdConsentResult> {
  return requestAdConsent();
}

/**
 * Rewarded video through the provider-agnostic waterfall
 * (Unity Ads primary, Start.io fallback). AdMob never shows ads in this build.
 */
export async function showNativeRewardedAd(): Promise<NativeRewardedAdResult> {
  if (!isAdMobAvailable()) {
    return {
      rewarded: false,
      message: 'Rewarded ads are available in the installed Android app.',
    };
  }

  // Dynamic import only on the native path: keeping adManager out of the
  // static graph guarantees Cloudflare Pages / PWA bundles never ship the
  // Capacitor ad plugin bridge at all.
  const { showRewardedAd } = await import('../services/adManager');
  const result = await showRewardedAd('native_rewarded');
  if (result.rewarded) {
    return { rewarded: true };
  }

  return {
    rewarded: false,
    message:
      result.reason === 'skipped'
        ? 'The ad ended without a confirmed reward. No game currency was added.'
        : 'Ad unavailable right now. Please try again in a moment.',
  };
}
