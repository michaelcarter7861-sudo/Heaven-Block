import { registerPlugin } from '@capacitor/core';

/**
 * Native rewarded-only ad waterfall (Unity Ads primary, Start.io fallback).
 *
 * The registered web implementation resolves without ads, so importing this
 * module in a browser/PWA build is always safe and never throws. On Android the
 * proxy forwards to AdWaterfallPlugin.java (rewarded video only).
 */
export const AdWaterfall = registerPlugin('AdWaterfall', {
  web: () => ({
    async initialize() {
      return { unity: false, startio: false };
    },
    async showRewarded() {
      return { rewarded: false, provider: 'web', reason: 'unavailable' };
    },
    async isRewardedReady() {
      return { unity: false, startio: false };
    },
  }),
});
