export interface AdWaterfallInitOptions {
  /** Unity Ads Game ID (e.g. 14851 for Unity's public test game). */
  unityGameId?: string;
  /** Unity Ads rewarded placement name (e.g. Rewarded_Android). */
  unityRewardedPlacementId?: string;
  /** Start.io application ID. */
  startIoAppId?: string;
  /** Serve test ads from both networks. Locked to true until release config. */
  testMode?: boolean;
}

export interface AdWaterfallShowOptions {
  /** Optional waterfall placement/reason label forwarded from the game. */
  placement?: string;
}

export interface AdWaterfallInitResult {
  unity: boolean;
  startio: boolean;
}

export interface AdWaterfallShowResult {
  /** True ONLY after a completed rewarded video. */
  rewarded: boolean;
  /** 'unity' | 'startio' | 'none' */
  provider: string;
  /** 'skipped' | 'unavailable' | 'error' for non-rewarded outcomes. */
  reason?: string;
}

export interface AdWaterfallReadyResult {
  unity: boolean;
  startio: boolean;
}

export interface AdWaterfallPlugin {
  initialize(options: AdWaterfallInitOptions): Promise<AdWaterfallInitResult>;
  showRewarded(options: AdWaterfallShowOptions): Promise<AdWaterfallShowResult>;
  isRewardedReady(): Promise<AdWaterfallReadyResult>;
}
