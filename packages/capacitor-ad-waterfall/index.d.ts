import type { AdWaterfallPlugin } from './definitions';

export type {
  AdWaterfallInitOptions,
  AdWaterfallShowOptions,
  AdWaterfallInitResult,
  AdWaterfallShowResult,
  AdWaterfallReadyResult,
  AdWaterfallPlugin,
} from './definitions';

/**
 * Native rewarded-only ad waterfall (Unity Ads primary, Start.io fallback).
 * The web implementation resolves without ads so browser builds stay safe.
 */
export declare const AdWaterfall: AdWaterfallPlugin;
