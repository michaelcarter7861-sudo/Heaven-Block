# capacitor-ad-waterfall

Self-contained Capacitor Android plugin for HavenBlocks: a **rewarded-video-only**
ad waterfall.

```
Unity Ads (primary) → Start.io (fallback) → { rewarded: false, reason: "unavailable" }
```

There is deliberately **no** code path that requests a banner, interstitial,
splash, app-open, exit or return ad. HavenBlocks ships zero forced ads, and this
plugin can only ever open an opt-in rewarded video.

`android/` is **not** committed in this repo; the CI workflow generates it with
`npx cap add android`. Because this package declares a `capacitor.android`
manifest, `npx cap sync android` wires both the Gradle include and the plugin
registration automatically:

- `android/capacitor.settings.gradle` → `include ':capacitor-ad-waterfall'`
- `android/app/capacitor.build.gradle` → `implementation project(':capacitor-ad-waterfall')`
- `android/app/src/main/assets/capacitor.plugins.json` → `com.capacitor.adwaterfall.AdWaterfallPlugin`

## Native dependencies (`android/build.gradle`)

```gradle
implementation 'com.unity3d.ads:unity-ads:4.18.0'   // Maven Central
implementation 'com.startapp:inapp-sdk:5.5.2'       // Maven Central
```

Start.io's own Maven repo (`https://android-sdk.is.com/`) is added *after*
`mavenCentral()` as a fallback only, so duplicate-class resolution always prefers
the Maven Central artifacts.

## JS API

```ts
import { AdWaterfall } from 'capacitor-ad-waterfall';

await AdWaterfall.initialize({
  unityGameId, unityRewardedPlacementId, startIoAppId, testMode,
});

const result = await AdWaterfall.showRewarded({ placement: 'REVIVE_CLEAR_3X3' });
// { rewarded: true,  provider: 'unity'   }
// { rewarded: false, provider: 'unity',   reason: 'skipped' }
// { rewarded: true,  provider: 'startio' }
// { rewarded: false, provider: 'none',    reason: 'unavailable' }
```

Rewards are granted **only** on `UnityAdsShowCompletionState.COMPLETED` or
Start.io's `VideoListener.onVideoCompleted()`. Closing a video early resolves
`rewarded: false` with `reason: 'skipped'`.

## Guarantees

- Runs on the UI thread (`getActivity().runOnUiThread`).
- One rewarded video at a time; concurrent `showRewarded` calls fail closed.
- 20s watchdog so a stalled provider can never hang the promise.
- A failed/skipped Unity show falls through to Start.io, then resolves
  `{ rewarded: false, provider: 'none', reason: 'unavailable' }` (offline / no fill).
- Next ad is preloaded after every close on both providers.
- Start.io is initialised with `setReturnAdsEnabled(false)`; `disableSplash()` is
  gone in Start.io 5.x, so splash/return ads cannot appear at all.

HavenBlocks calls this through `src/services/adManager.ts` and configures it from
`src/config/adsConfig.ts` (test ads stay locked on unless
`VITE_ADS_TEST_MODE === 'false'`).
