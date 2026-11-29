package com.capacitor.adwaterfall;

import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.startapp.sdk.ads.video.StartAppAd;
import com.startapp.sdk.ads.video.VideoListener;
import com.startapp.sdk.adsbase.Ad;
import com.startapp.sdk.adsbase.StartAppAd.AdMode;
import com.startapp.sdk.adsbase.StartAppSDK;
import com.startapp.sdk.adsbase.adlisteners.AdDisplayListener;
import com.startapp.sdk.adsbase.adlisteners.AdEventListener;
import com.unity3d.ads.IUnityAdsInitializationListener;
import com.unity3d.ads.IUnityAdsLoadListener;
import com.unity3d.ads.IUnityAdsShowListener;
import com.unity3d.ads.UnityAds;
import com.unity3d.ads.UnityAdsShowOptions;

/**
 * AdWaterfall: rewarded-video-only ad bridge for HavenBlocks.
 *
 * Waterfall order: Unity Ads (primary) -> Start.io (fallback) -> clean
 * "unavailable" result. There is deliberately no code path that requests a
 * banner, interstitial, splash, exit or return ad: HavenBlocks ships zero
 * forced ads and this plugin can only ever show opt-in rewarded video.
 *
 * Provider IDs are passed at runtime from initialize(...), so the plugin never
 * needs account IDs baked into code, Gradle or the manifest.
 */
@CapacitorPlugin(name = "AdWaterfall")
public class AdWaterfallPlugin extends Plugin {

    private static final String TAG = "AdWaterfall";

    /** Hard stop so a stuck provider can never hang the JS promise. */
    private static final long SHOW_TIMEOUT_MS = 20_000L;
    /** Extra grace for the fallback network to fill while the player waits. */
    private static final long FALLBACK_FILL_GRACE_MS = 3_000L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private boolean unityInitialized = false;
    private boolean unityLoadInFlight = false;
    private boolean unityAdLoaded = false;
    private String unityGameId = "";
    private String unityRewardedPlacementId = "Rewarded_Android";

    private boolean startIoInitialized = false;
    private boolean startIoLoadInFlight = false;
    private boolean startIoAdLoaded = false;
    private StartAppAd startIoRewardedAd = null;
    private String startIoAppId = "";

    private boolean testMode = true;

    /** Guards against two rewarded videos opening at once (double taps). */
    private boolean showInProgress = false;

    // ---------------------------------------------------------------------
    // Plugin methods
    // ---------------------------------------------------------------------

    @PluginMethod
    public void initialize(final PluginCall call) {
        final String requestedUnityGameId = trimOrEmpty(call.getString("unityGameId"));
        final String requestedPlacement = trimOrEmpty(call.getString("unityRewardedPlacementId"));
        final String requestedStartIoAppId = trimOrEmpty(call.getString("startIoAppId"));
        final Boolean requestedTestMode = call.getBoolean("testMode");

        if (requestedPlacement.length() > 0) {
            unityRewardedPlacementId = requestedPlacement;
        }
        if (requestedUnityGameId.length() > 0) {
            unityGameId = requestedUnityGameId;
        }
        if (requestedStartIoAppId.length() > 0) {
            startIoAppId = requestedStartIoAppId;
        }
        testMode = requestedTestMode == null ? true : requestedTestMode.booleanValue();

        getActivity().runOnUiThread(() -> {
            try {
                initializeUnity();
            } catch (Throwable error) {
                Log.w(TAG, "Unity Ads initialization threw", error);
            }
            try {
                initializeStartIo();
            } catch (Throwable error) {
                Log.w(TAG, "Start.io initialization threw", error);
            }

            JSObject result = new JSObject();
            result.put("unity", unityInitialized);
            result.put("startio", startIoInitialized);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void showRewarded(final PluginCall call) {
        final String placement = trimOrEmpty(call.getString("placement"));
        final boolean[] settled = new boolean[] { false };

        getActivity().runOnUiThread(() -> {
            if (showInProgress) {
                // Another rewarded video is already on screen: fail closed rather
                // than stacking two videos or double-granting a reward.
                resolveUnavailable(call, settled);
                return;
            }
            showInProgress = true;
            Log.d(TAG, "showRewarded requested, placement=" + placement);

            armShowWatchdog(call, settled);

            // Step 1: Unity Ads rewarded video.
            if (unityAdLoaded) {
                showUnityRewarded(call, settled);
                return;
            }

            // Keep a load warm for next time, but never block this call on it.
            if (unityInitialized) {
                loadUnityRewarded();
            }

            // Step 2: Start.io rewarded video fallback.
            if (startIoAdLoaded) {
                showStartIoRewarded(call, settled);
                return;
            }

            // Step 3: give the fallback network a short chance to fill, then
            // report "unavailable" cleanly (offline / no fill).
            final Runnable settleUnavailable = () -> resolveUnavailable(call, settled);

            if (startIoInitialized) {
                preloadStartIo(() -> {
                    if (settled[0]) return;
                    if (startIoAdLoaded) {
                        showStartIoRewarded(call, settled);
                    } else {
                        settleUnavailable.run();
                    }
                });
                mainHandler.postDelayed(() -> {
                    if (settled[0]) return;
                    if (startIoAdLoaded) {
                        showStartIoRewarded(call, settled);
                    } else {
                        settleUnavailable.run();
                    }
                }, FALLBACK_FILL_GRACE_MS);
            } else {
                settleUnavailable.run();
            }
        });
    }

    @PluginMethod
    public void isRewardedReady(final PluginCall call) {
        JSObject result = new JSObject();
        result.put("unity", unityAdLoaded);
        result.put("startio", startIoAdLoaded);
        call.resolve(result);
    }

    // ---------------------------------------------------------------------
    // Unity Ads
    // ---------------------------------------------------------------------

    private void initializeUnity() {
        if (unityInitialized) {
            loadUnityRewarded();
            return;
        }
        if (unityGameId.length() == 0) {
            Log.w(TAG, "Unity Ads skipped: no game ID configured");
            return;
        }

        UnityAds.initialize(getContext(), unityGameId, testMode, new IUnityAdsInitializationListener() {
            @Override
            public void onInitializationComplete() {
                unityInitialized = true;
                Log.d(TAG, "Unity Ads initialized");
                loadUnityRewarded();
            }

            @Override
            public void onInitializationFailed(com.unity3d.ads.UnityAds.UnityAdsInitializationError error, String message) {
                unityInitialized = false;
                Log.w(TAG, "Unity Ads initialization failed: " + error + " " + message);
            }
        });
    }

    private void loadUnityRewarded() {
        if (!unityInitialized || unityAdLoaded || unityLoadInFlight) {
            return;
        }
        unityLoadInFlight = true;
        UnityAds.load(unityRewardedPlacementId, new IUnityAdsLoadListener() {
            @Override
            public void onUnityAdsAdLoaded(String placementId) {
                unityLoadInFlight = false;
                unityAdLoaded = true;
                Log.d(TAG, "Unity rewarded loaded: " + placementId);
            }

            @Override
            public void onUnityAdsFailedToLoad(String placementId, com.unity3d.ads.UnityAds.UnityAdsLoadError error, String message) {
                unityLoadInFlight = false;
                unityAdLoaded = false;
                Log.w(TAG, "Unity rewarded load failed: " + placementId + " " + error + " " + message);
            }
        });
    }

    private void showUnityRewarded(final PluginCall call, final boolean[] settled) {
        unityAdLoaded = false;
        final boolean[] rewardEarned = new boolean[] { false };

        UnityAds.show(getActivity(), unityRewardedPlacementId, new UnityAdsShowOptions(), new IUnityAdsShowListener() {
            @Override
            public void onUnityAdsShowFailure(String placementId, com.unity3d.ads.UnityAds.UnityAdsShowError error, String message) {
                Log.w(TAG, "Unity show failed, falling back to Start.io: " + error + " " + message);
                loadUnityRewarded();
                if (startIoAdLoaded) {
                    showStartIoRewarded(call, settled);
                    return;
                }
                if (startIoInitialized) {
                    preloadStartIo(() -> {
                        if (settled[0]) return;
                        if (startIoAdLoaded) {
                            showStartIoRewarded(call, settled);
                        } else {
                            resolveUnavailable(call, settled);
                        }
                    });
                    mainHandler.postDelayed(() -> {
                        if (settled[0]) return;
                        if (startIoAdLoaded) {
                            showStartIoRewarded(call, settled);
                        } else {
                            resolveUnavailable(call, settled);
                        }
                    }, FALLBACK_FILL_GRACE_MS);
                } else {
                    resolveUnavailable(call, settled);
                }
            }

            @Override
            public void onUnityAdsShowStart(String placementId) {
                Log.d(TAG, "Unity rewarded started");
            }

            @Override
            public void onUnityAdsShowClick(String placementId) {
                Log.d(TAG, "Unity rewarded clicked");
            }

            @Override
            public void onUnityAdsShowComplete(String placementId, com.unity3d.ads.UnityAds.UnityAdsShowCompletionState state) {
                rewardEarned[0] = state == com.unity3d.ads.UnityAds.UnityAdsShowCompletionState.COMPLETED;
                showInProgress = false;
                loadUnityRewarded();

                JSObject result = new JSObject();
                result.put("rewarded", rewardEarned[0]);
                result.put("provider", "unity");
                if (!rewardEarned[0]) {
                    result.put("reason", "skipped");
                }
                resolveOnce(call, settled, result);
            }
        });
    }

    // ---------------------------------------------------------------------
    // Start.io
    // ---------------------------------------------------------------------

    private void initializeStartIo() {
        if (startIoInitialized) {
            preloadStartIo(null);
            return;
        }
        if (startIoAppId.length() == 0) {
            Log.w(TAG, "Start.io skipped: no app ID configured");
            return;
        }

        // Rewarded video only. Return ads are explicitly disabled so the SDK can
        // never show a forced ad on app open or app exit. Start.io 5.x dropped
        // splash ads entirely, and banners/interstitials are never requested.
        StartAppSDK.setTestAdsEnabled(testMode);

        // Marked initialized up front: the SDK's own init callback only signals
        // "ready to request ads", and every load path already fails closed.
        startIoInitialized = true;

        StartAppSDK.initParams(getActivity(), startIoAppId)
                .setReturnAdsEnabled(false)
                .setCallback(new Runnable() {
                    @Override
                    public void run() {
                        Log.d(TAG, "Start.io ready for rewarded requests");
                        preloadStartIo(null);
                    }
                })
                .init();
    }

    private void preloadStartIo(final Runnable onDone) {
        if (!startIoInitialized || startIoAdLoaded || startIoLoadInFlight) {
            if (onDone != null) onDone.run();
            return;
        }
        startIoLoadInFlight = true;
        StartAppAd rewardedAd = new StartAppAd(getActivity());
        startIoRewardedAd = rewardedAd;
        rewardedAd.loadAd(AdMode.REWARDED_VIDEO, new AdEventListener() {
            @Override
            public void onReceiveAd(Ad ad) {
                startIoLoadInFlight = false;
                startIoAdLoaded = true;
                Log.d(TAG, "Start.io rewarded loaded");
                if (onDone != null) onDone.run();
            }

            @Override
            public void onFailedToReceiveAd(Ad ad) {
                startIoLoadInFlight = false;
                startIoAdLoaded = false;
                Log.w(TAG, "Start.io rewarded load failed");
                if (onDone != null) onDone.run();
            }
        });
    }

    private void showStartIoRewarded(final PluginCall call, final boolean[] settled) {
        final StartAppAd rewardedAd = startIoRewardedAd;
        if (rewardedAd == null) {
            resolveUnavailable(call, settled);
            return;
        }

        startIoAdLoaded = false;
        final boolean[] rewardEarned = new boolean[] { false };

        // rewardEarned flips ONLY on onVideoCompleted(); closing the video early
        // resolves with rewarded=false / reason=skipped.
        rewardedAd.setVideoListener(new VideoListener() {
            @Override
            public void onVideoCompleted() {
                rewardEarned[0] = true;
                Log.d(TAG, "Start.io rewarded video completed");
            }
        });

        rewardedAd.showAd(new AdDisplayListener() {
            @Override
            public void adHidden(Ad ad) {
                showInProgress = false;
                preloadStartIo(null);

                JSObject result = new JSObject();
                result.put("rewarded", rewardEarned[0]);
                result.put("provider", "startio");
                if (!rewardEarned[0]) {
                    result.put("reason", "skipped");
                }
                resolveOnce(call, settled, result);
            }

            @Override
            public void adDisplayed(Ad ad) {
                Log.d(TAG, "Start.io rewarded displayed");
            }

            @Override
            public void adClicked(Ad ad) {
                Log.d(TAG, "Start.io rewarded clicked");
            }

            @Override
            public void adNotDisplayed(Ad ad) {
                showInProgress = false;
                preloadStartIo(null);
                resolveUnavailable(call, settled);
            }
        });
    }

    // ---------------------------------------------------------------------
    // Promise settlement helpers
    // ---------------------------------------------------------------------

    /** Watchdog: never let a stuck provider hang the JS promise. */
    private void armShowWatchdog(final PluginCall call, final boolean[] settled) {
        mainHandler.postDelayed(() -> {
            if (settled[0]) return;
            Log.w(TAG, "Rewarded waterfall timed out");
            showInProgress = false;
            resolveUnavailable(call, settled);
        }, SHOW_TIMEOUT_MS);
    }

    private void resolveOnce(final PluginCall call, final boolean[] settled, JSObject result) {
        if (settled[0]) return;
        settled[0] = true;
        call.resolve(result);
    }

    private void resolveUnavailable(final PluginCall call, final boolean[] settled) {
        // Neither network filled. Resolve cleanly so the promise never hangs and
        // the game can show a non-blocking "ad unavailable" message.
        JSObject result = new JSObject();
        result.put("rewarded", false);
        result.put("provider", "none");
        result.put("reason", "unavailable");
        resolveOnce(call, settled, result);
    }

    private static String trimOrEmpty(String value) {
        return value == null ? "" : value.trim();
    }
}
