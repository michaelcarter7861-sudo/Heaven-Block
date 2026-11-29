# HTML5 portal builds (CrazyGames + Yandex Games)

HavenBlocks ships two extra, fully isolated HTML5 build targets. The default web
build, the Cloudflare Pages deploy and the Android (Capacitor) app are untouched:
they never load a portal SDK and never change output folder.

| Command | Output | Injected SDK | Notes |
| --- | --- | --- | --- |
| `npm run build` | `dist/` | none | Website + Cloudflare Pages (PWA, service worker) |
| `npm run build:crazy` | `dist-crazy/` | `https://sdk.crazygames.com/crazygames-sdk-v3.js` | CrazyGames SDK v3 |
| `npm run build:yandex` | `dist-yandex/` | `/sdk.js` | Yandex YaGames SDK (served by Yandex at the site root) |
| `npm run cap:sync` | `dist/` + `android/` | none | Android build (native ads via the Capacitor waterfall) |

Both portal builds use `base: './'`, so every asset URL in `index.html` is
relative and the ZIP can be served from any sub-path. Service worker / PWA
installation is disabled in portal builds (the PWA plugin is skipped entirely)
because the portal CDN owns caching and install prompts are rejected in review.

## Artifacts

`.github/workflows/build-portals.yml` runs on `workflow_dispatch` and on every
push to `main`, builds both targets, verifies isolation and uploads:

- `havenblocks-crazygames.zip`
- `havenblocks-yandex.zip`

Both archives contain `index.html` at the **ZIP root** (no wrapper folder), which
is what both portals expect.

Local equivalents:

```bash
npm run build:crazy && (cd dist-crazy && zip -r -9 ../havenblocks-crazygames.zip .)
npm run build:yandex && (cd dist-yandex && zip -r -9 ../havenblocks-yandex.zip .)
```

## Code layout

- `src/config/portalConfig.ts` — the only place that reads `VITE_PORTAL`. Exports
  `PORTAL`, `IS_PORTAL_BUILD`, `PORTAL_SHOW_DEV_CONTROLS`,
  `PORTAL_HIDE_EXTERNAL_LINKS`, `NATIVE_AD_BUILD` and `IS_NATIVE`.
- `src/config/portalI18n.ts` — EN/RU copy for the core labels (Play, Endless,
  Story, Pause, Resume, Replay, Exit, Score, Best, Game Over, Watch Ad to
  Continue, Ad unavailable, Settings, Sound, Theme) plus `usePortalLang()`.
  Non-portal builds always render English.
- `src/services/portalSdk.ts` — unified adapter for both SDKs:
  `initPortal()`, `notifyGameplayStart()`, `notifyGameplayStop()`,
  `notifyHappyTime()`, `showPortalRewardedAd()`.
- `src/services/adManager.ts` — in portal builds it routes **only** to
  `portalSdk`; the Capacitor ad plugin is imported behind the build-time
  `NATIVE_AD_BUILD` constant, so Rollup removes Unity Ads / Start.io from portal
  bundles entirely.

## Behaviour contract

- **No forced ads.** Rewarded video stays strictly opt-in (revive, undo rescue,
  daily double). No banners, interstitials, splash, exit or return ads anywhere.
- **Audio safety.** `onAudioPause()` fires the moment an ad opens and
  `onAudioResume()` fires on every exit path (completed, closed, skipped, error,
  plus a 90 s watchdog), so game audio can never play over an ad or stay muted.
- **Lifecycle.** `gameplayStart` on run start/resume, `gameplayStop` on pause,
  game over, victory, exit to title and while an ad is on screen.
- **Happy time.** CrazyGames `happytime()` on level-up and on big multi-line or
  cascade clears (never on every move).
- **Portal UX lock.** No context menu, no text selection (except text inputs),
  and a centred crisp play column at 1280×720 / 1920×1080 with no horizontal
  overflow.

## Integration notes

- **native vs web ads.** "Native" in this repo means the Capacitor Android
  shell, not a browser. `isNativeRuntime()` therefore resolves to `false` inside
  the portal iframe, which is correct: portal builds must not touch the
  Capacitor waterfall. Instead `IS_PORTAL_BUILD` short-circuits
  `isRewardedAdSupported()`, `canRequestPuzzleReward()` and
  `showRewardedAd()` before any native check runs, so the opt-in rewarded
  buttons stay available and hand off to `portalSdk`.
- **CrazyGames `requestAd`.** `adStarted` pauses game audio, `adFinished` grants
  the reward, `adError` resolves as unavailable. A promise rejection (no fill)
  is caught and resolves as unavailable too, and the 90 s watchdog is the last
  resort.
- **Yandex `adv.showRewardedVideo`.** `onRewarded` only sets a flag; the promise
  resolves in `onClose` (`reason: 'skipped'` when the flag is unset) or
  `onError` (`reason: 'unavailable'`).

## Review checklist

Before uploading:

1. `npm run build:crazy && npm run build:yandex && npm test` are green.
2. `dist-crazy/index.html` contains only the CrazyGames SDK tag,
   `dist-yandex/index.html` only `/sdk.js`.
3. `grep -r "UnityAds\|startapp\|@capacitor" dist-crazy dist-yandex` returns
   nothing.
4. No outbound links: the policy link in Settings and the share/copy links in the
   postcard modal are hidden in portal builds, and PWA install prompts are
   removed.
5. Yandex: game copy switches to Russian automatically when
   `ysdk.environment.i18n.lang` starts with `ru`; `LoadingAPI.ready()` is called
   once the SDK is initialized.
