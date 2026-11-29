/**
 * HavenBlocks rewarded-only ad waterfall configuration.
 *
 * Provider-agnostic on purpose: the game only ever asks for a rewarded video.
 * Which network fills it is decided by `providerOrder` inside the native plugin,
 * so AdMob (or any future network) can be slotted in later by config alone.
 *
 * There are NO banner / interstitial / splash / exit / return ad settings here,
 * because HavenBlocks ships zero forced ads.
 */

export type AdProviderId = 'unity' | 'startio';

interface ViteAdEnv {
  DEV?: boolean;
  VITE_ADS_TEST_MODE?: string;
  VITE_UNITY_GAME_ID?: string;
  VITE_UNITY_REWARDED_ID?: string;
  VITE_STARTIO_APP_ID?: string;
}

const viteEnv: ViteAdEnv =
  ((import.meta as unknown as { env?: ViteAdEnv }).env ?? {}) as ViteAdEnv;

function readEnv(value: string | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Test mode stays locked ON unless a production build explicitly ships
 * `VITE_ADS_TEST_MODE="false"`. Anything else (missing, typo, "0", "FALSE")
 * keeps the safe test-ad defaults, so a misconfigured release never serves
 * live paid inventory by accident.
 */
const testMode = readEnv(viteEnv.VITE_ADS_TEST_MODE) !== 'false';

/** Unity's public test game ID (always serves test ads in test mode). */
const UNITY_TEST_GAME_ID = '14851';
const UNITY_DEFAULT_REWARDED_PLACEMENT = 'Rewarded_Android';

/** Start.io public test/placeholder app ID used while testMode is on. */
const STARTIO_TEST_APP_ID = '205489527';

export const ADS_CONFIG = {
  /** Locked true until VITE_ADS_TEST_MODE === 'false'. */
  testMode,
  unityGameId: readEnv(viteEnv.VITE_UNITY_GAME_ID) || UNITY_TEST_GAME_ID,
  unityRewardedPlacementId:
    readEnv(viteEnv.VITE_UNITY_REWARDED_ID) || UNITY_DEFAULT_REWARDED_PLACEMENT,
  startIoAppId: readEnv(viteEnv.VITE_STARTIO_APP_ID) || STARTIO_TEST_APP_ID,
  /** Native waterfall order. Unity first, Start.io as the safety net. */
  providerOrder: ['unity', 'startio'] as AdProviderId[],
  /** Copy shown when no network can fill an opt-in rewarded video. */
  unavailableMessage: 'Ad unavailable right now. Please try again in a moment.',
} as const;

export type AdsConfig = typeof ADS_CONFIG;
