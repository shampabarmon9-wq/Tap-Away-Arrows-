package com.tapawayarrows.game;

import android.app.Activity;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.os.Build;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.unity3d.ads.IUnityAdsInitializationListener;
import com.unity3d.ads.IUnityAdsLoadListener;
import com.unity3d.ads.IUnityAdsShowListener;
import com.unity3d.ads.UnityAds;
import com.unity3d.ads.UnityAdsLoadOptions;
import com.unity3d.ads.UnityAdsShowOptions;
import com.unity3d.services.banners.BannerErrorInfo;
import com.unity3d.services.banners.BannerView;
import com.unity3d.services.banners.UnityBannerSize;

import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "UnityAds")
public class UnityAdsPlugin extends Plugin {
    private static final String TAG = "UnityAdsPlugin";
    public static final String DEFAULT_GAME_ID = "800544190";
    public static final String DEFAULT_REWARDED_ID = "BP_Rewarded_Android";
    public static final String DEFAULT_BANNER_ID = "BP_Banner_Android";
    public static final String DEFAULT_INTERSTITIAL_ID = "BP_Interstitial_Android";

    private static final Object SDK_INIT_LOCK = new Object();
    private static boolean sdkInitializing = false;
    private static final List<InitWaiter> sdkInitWaiters = new ArrayList<>();
    private static WeakReference<UnityAdsPlugin> activeInstance = new WeakReference<>(null);
    private static volatile String lastInitError = null;

    private interface InitWaiter {
        void onComplete();
        void onFailed(UnityAds.UnityAdsInitializationError error, String message);
    }

    private final List<PluginCall> pendingRewardedLoadCalls = new ArrayList<>();
    private final List<PendingShowRequest> pendingRewardedShowRequests = new ArrayList<>();

    private final List<PluginCall> pendingInterstitialLoadCalls = new ArrayList<>();
    private final List<PendingShowRequest> pendingInterstitialShowRequests = new ArrayList<>();

    private static class PendingShowRequest {
        final Activity activity;
        final String placementId;
        final PluginCall call;

        PendingShowRequest(Activity activity, String placementId, PluginCall call) {
            this.activity = activity;
            this.placementId = placementId;
            this.call = call;
        }
    }

    private FrameLayout bannerContainer;
    private BannerView bannerView;
    private String activeBannerPlacement = null;
    private boolean bannerLoaded = false;
    private boolean bannerLoading = false;
    private boolean bannerWanted = false;
    private int requestedBannerWidth = 320;
    private int requestedBannerHeight = 50;

    private boolean rewardedReady = false;
    private boolean rewardedLoading = false;
    private String loadedRewardedPlacement = null;

    private boolean interstitialReady = false;
    private boolean interstitialLoading = false;
    private String loadedInterstitialPlacement = null;

    public static boolean isDebugBuild(Context context) {
        if (context == null) {
            return false;
        }
        ApplicationInfo info = context.getApplicationInfo();
        return info != null && (info.flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
    }

    public static void ensureSdkInitialized(Context appContext, String gameId, boolean testMode) {
        if (appContext == null || UnityAds.isInitialized()) {
            return;
        }

        final String resolvedGameId = (gameId != null && !gameId.isEmpty()) ? gameId : DEFAULT_GAME_ID;
        synchronized (SDK_INIT_LOCK) {
            if (sdkInitializing) {
                return;
            }
            sdkInitializing = true;
            lastInitError = null;
        }

        Log.d(TAG, "Initializing Unity Ads gameId=" + resolvedGameId + " testMode=" + testMode);

        UnityAds.initialize(
            appContext.getApplicationContext(),
            resolvedGameId,
            testMode,
            new IUnityAdsInitializationListener() {
                @Override
                public void onInitializationComplete() {
                    Log.d(TAG, "Unity Ads initialization complete (testMode=" + testMode + ")");
                    List<InitWaiter> waiters;
                    synchronized (SDK_INIT_LOCK) {
                        sdkInitializing = false;
                        lastInitError = null;
                        waiters = new ArrayList<>(sdkInitWaiters);
                        sdkInitWaiters.clear();
                    }

                    UnityAdsPlugin plugin = activeInstance.get();
                    if (plugin != null) {
                        plugin.onSdkReady();
                    }
                    for (InitWaiter waiter : waiters) {
                        waiter.onComplete();
                    }
                }

                @Override
                public void onInitializationFailed(UnityAds.UnityAdsInitializationError error, String message) {
                    String errCode = error != null ? error.name() : "INIT_ERROR";
                    String errMsg = message != null ? message : "Initialization failed";
                    Log.e(TAG, "Unity Ads init failed: " + errCode + " - " + errMsg);

                    List<InitWaiter> waiters;
                    synchronized (SDK_INIT_LOCK) {
                        sdkInitializing = false;
                        lastInitError = errCode;
                        waiters = new ArrayList<>(sdkInitWaiters);
                        sdkInitWaiters.clear();
                    }

                    UnityAdsPlugin plugin = activeInstance.get();
                    if (plugin != null) {
                        plugin.onSdkFailed(error, errMsg);
                    }
                    for (InitWaiter waiter : waiters) {
                        waiter.onFailed(error, errMsg);
                    }
                }
            }
        );
    }

    private void onSdkReady() {
        JSObject event = new JSObject();
        event.put("initialized", true);
        notifyListeners("unityInitialized", event);

        Activity activity = getActivity();
        if (activity != null && bannerWanted && activeBannerPlacement != null && !bannerLoaded && !bannerLoading) {
            activity.runOnUiThread(() ->
                loadBannerInternal(activity, activeBannerPlacement, requestedBannerWidth, requestedBannerHeight)
            );
        }
    }

    private void onSdkFailed(UnityAds.UnityAdsInitializationError error, String message) {
        String code = error != null ? error.name() : "INIT_ERROR";
        JSObject event = new JSObject();
        event.put("code", code);
        event.put("message", message != null ? message : code);
        notifyListeners("unityInitFailed", event);
    }

    @PluginMethod
    public void initialize(PluginCall call) {
        String gameId = call.getString("gameId", DEFAULT_GAME_ID);
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity not available", "NO_ACTIVITY");
            return;
        }

        boolean debug = isDebugBuild(activity.getApplicationContext());
        final boolean effectiveTestMode = call.getBoolean("testMode", debug) || debug;

        activity.runOnUiThread(() -> {
            if (UnityAds.isInitialized()) {
                JSObject ret = new JSObject();
                ret.put("initialized", true);
                ret.put("testMode", effectiveTestMode);
                notifyListeners("unityInitialized", ret);
                call.resolve(ret);
                if (bannerWanted && activeBannerPlacement != null && !bannerLoaded && !bannerLoading) {
                    loadBannerInternal(activity, activeBannerPlacement, requestedBannerWidth, requestedBannerHeight);
                }
                return;
            }

            synchronized (SDK_INIT_LOCK) {
                sdkInitWaiters.add(new InitWaiter() {
                    @Override
                    public void onComplete() {
                        JSObject ret = new JSObject();
                        ret.put("initialized", true);
                        ret.put("testMode", effectiveTestMode);
                        call.resolve(ret);
                    }

                    @Override
                    public void onFailed(UnityAds.UnityAdsInitializationError error, String message) {
                        String code = error != null ? error.name() : "INIT_ERROR";
                        call.reject(code + ": " + message, code);
                    }
                });
            }

            ensureSdkInitialized(activity.getApplicationContext(), gameId, effectiveTestMode);
        });
    }

    // ==================== BANNER ====================

    @PluginMethod
    public void showBanner(PluginCall call) {
        String placementId = call.getString("placementId", DEFAULT_BANNER_ID);
        int width = call.getInt("width", 320);
        int height = call.getInt("height", 50);

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity not available", "NO_ACTIVITY");
            return;
        }

        activity.runOnUiThread(() -> {
            String prevPlacement = activeBannerPlacement;
            bannerWanted = true;
            activeBannerPlacement = placementId;
            requestedBannerWidth = width;
            requestedBannerHeight = height;

            ensureBannerContainer(activity, height);

            if (!UnityAds.isInitialized()) {
                Log.d(TAG, "showBanner queued until Unity Ads init completes");
                JSObject ret = new JSObject();
                ret.put("queued", true);
                ret.put("height", height);
                call.resolve(ret);
                return;
            }

            if (bannerView != null && placementId.equals(prevPlacement) && (bannerLoaded || bannerLoading)) {
                if (bannerLoaded && bannerContainer != null) {
                    bannerContainer.setBackgroundColor(Color.WHITE);
                    bannerContainer.setClickable(true);
                    bannerContainer.setVisibility(View.VISIBLE);
                    bannerContainer.bringToFront();
                    bannerContainer.requestLayout();
                    bannerContainer.invalidate();
                    JSObject evt = new JSObject();
                    evt.put("height", height);
                    evt.put("placementId", placementId);
                    notifyListeners("bannerLoaded", evt);
                    call.resolve(evt);
                } else {
                    JSObject ret = new JSObject();
                    ret.put("loading", true);
                    ret.put("height", height);
                    call.resolve(ret);
                }
                return;
            }

            loadBannerInternal(activity, placementId, width, height);

            JSObject ret = new JSObject();
            ret.put("requested", true);
            ret.put("height", height);
            call.resolve(ret);
        });
    }

    private void loadBannerInternal(Activity activity, String placementId, int width, int height) {
        ensureBannerContainer(activity, height);
        if (bannerContainer == null) {
            return;
        }

        destroyBannerViewOnly();
        bannerLoaded = false;
        bannerLoading = true;

        Log.d(TAG, "Loading Unity Banner placementId=" + placementId + " size=" + width + "x" + height);

        BannerView view = new BannerView(activity, placementId, new UnityBannerSize(width, height));
        view.setListener(new BannerView.IListener() {
            @Override
            public void onBannerLoaded(BannerView bannerAdView) {
                if (bannerView != bannerAdView) {
                    return;
                }
                Log.d(TAG, "Unity Banner loaded: " + placementId);
                bannerLoading = false;
                bannerLoaded = true;
                activity.runOnUiThread(() -> {
                    if (bannerView != bannerAdView) {
                        return;
                    }
                    if (bannerContainer != null && bannerWanted) {
                        bannerAdView.setVisibility(View.VISIBLE);
                        bannerContainer.setBackgroundColor(Color.WHITE);
                        bannerContainer.setClickable(true);
                        bannerContainer.setVisibility(View.VISIBLE);
                        bannerContainer.bringToFront();
                        bannerContainer.requestLayout();
                        bannerContainer.invalidate();
                    }
                    JSObject evt = new JSObject();
                    evt.put("height", height);
                    evt.put("placementId", placementId);
                    notifyListeners("bannerLoaded", evt);
                });
            }

            @Override
            public void onBannerShown(BannerView bannerAdView) {
                if (bannerView != bannerAdView) {
                    return;
                }
                Log.d(TAG, "Unity Banner shown: " + placementId);
                bannerLoading = false;
                bannerLoaded = true;
                JSObject evt = new JSObject();
                evt.put("height", height);
                evt.put("placementId", placementId);
                notifyListeners("bannerShown", evt);
            }

            @Override
            public void onBannerClick(BannerView bannerAdView) {
                notifyListeners("bannerClicked", new JSObject());
            }

            @Override
            public void onBannerFailedToLoad(BannerView bannerAdView, BannerErrorInfo errorInfo) {
                if (bannerView != bannerAdView) {
                    return;
                }
                String code = errorInfo != null && errorInfo.errorCode != null ? errorInfo.errorCode.name() : "BANNER_FAILED";
                String msg = errorInfo != null && errorInfo.errorMessage != null ? errorInfo.errorMessage : "Banner load failed";
                Log.e(TAG, "Unity Banner failed: " + code + " - " + msg);
                bannerLoading = false;
                bannerLoaded = false;
                activity.runOnUiThread(() -> {
                    if (bannerView == bannerAdView && bannerContainer != null) {
                        bannerContainer.setBackgroundColor(Color.TRANSPARENT);
                        bannerContainer.setClickable(false);
                        bannerContainer.setVisibility(View.GONE);
                    }
                });
                JSObject evt = new JSObject();
                evt.put("code", code);
                evt.put("message", msg);
                evt.put("placementId", placementId);
                notifyListeners("bannerFailedToLoad", evt);
            }

            @Override
            public void onBannerLeftApplication(BannerView bannerAdView) {
                // No-op
            }
        });

        FrameLayout.LayoutParams bannerParams = new FrameLayout.LayoutParams(
            dpToPx(activity, width),
            dpToPx(activity, height),
            Gravity.CENTER
        );
        bannerContainer.removeAllViews();
        bannerContainer.addView(view, bannerParams);
        bannerContainer.setBackgroundColor(Color.TRANSPARENT);
        bannerContainer.setClickable(false);
        // Keep VISIBLE with transparent background & non-clickable so Android WebView loads BannerView immediately
        bannerContainer.setVisibility(bannerWanted ? View.VISIBLE : View.GONE);
        bannerView = view;
        view.load();
    }

    @PluginMethod
    public void hideBanner(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
            bannerWanted = false;
            if (bannerContainer != null) {
                bannerContainer.setVisibility(View.GONE);
                bannerContainer.setClickable(false);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void removeBanner(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
            bannerWanted = false;
            destroyBannerInternal();
            call.resolve();
        });
    }

    // ==================== REWARDED ====================

    @PluginMethod
    public void loadRewarded(PluginCall call) {
        String placementId = call.getString("placementId", DEFAULT_REWARDED_ID);

        if (!UnityAds.isInitialized()) {
            String code = lastInitError != null ? lastInitError : "NOT_INITIALIZED";
            call.reject("Unity Ads not initialized (" + code + ")", code);
            return;
        }

        synchronized (pendingRewardedLoadCalls) {
            if (rewardedReady && placementId.equals(loadedRewardedPlacement)) {
                JSObject ret = new JSObject();
                ret.put("loaded", true);
                ret.put("placementId", placementId);
                call.resolve(ret);
                return;
            }
            pendingRewardedLoadCalls.add(call);
            if (rewardedLoading) {
                return;
            }
            rewardedLoading = true;
        }

        loadRewardedInternal(placementId);
    }

    private void loadRewardedInternal(String placementId) {
        Log.d(TAG, "Loading Unity Rewarded placementId=" + placementId);
        UnityAds.load(placementId, new UnityAdsLoadOptions(), new IUnityAdsLoadListener() {
            @Override
            public void onUnityAdsAdLoaded(String loadedId) {
                Log.d(TAG, "Unity Rewarded loaded: " + loadedId);
                JSObject evt = new JSObject();
                evt.put("placementId", loadedId);
                evt.put("loaded", true);
                notifyListeners("rewardedLoaded", evt);

                List<PluginCall> calls;
                List<PendingShowRequest> showRequests;
                synchronized (pendingRewardedLoadCalls) {
                    rewardedLoading = false;
                    rewardedReady = true;
                    loadedRewardedPlacement = loadedId;
                    calls = new ArrayList<>(pendingRewardedLoadCalls);
                    pendingRewardedLoadCalls.clear();
                    showRequests = new ArrayList<>(pendingRewardedShowRequests);
                    pendingRewardedShowRequests.clear();
                }
                for (PluginCall pending : calls) {
                    pending.resolve(evt);
                }
                if (!showRequests.isEmpty()) {
                    PendingShowRequest first = showRequests.get(0);
                    synchronized (pendingRewardedLoadCalls) {
                        rewardedReady = false;
                        loadedRewardedPlacement = null;
                    }
                    presentRewardedOnUi(first.activity, loadedId, first.call);
                    for (int i = 1; i < showRequests.size(); i++) {
                        showRequests.get(i).call.reject("BUSY", "BUSY");
                    }
                }
            }

            @Override
            public void onUnityAdsFailedToLoad(String failedId, UnityAds.UnityAdsLoadError error, String message) {
                String code = error != null ? error.name() : "LOAD_FAILED";
                String msg = message != null ? message : code;
                Log.e(TAG, "Rewarded load failed: " + code + " - " + msg);
                JSObject evt = new JSObject();
                evt.put("placementId", failedId);
                evt.put("code", code);
                evt.put("message", msg);
                notifyListeners("rewardedFailedToLoad", evt);

                List<PluginCall> calls;
                List<PendingShowRequest> showRequests;
                synchronized (pendingRewardedLoadCalls) {
                    rewardedLoading = false;
                    rewardedReady = false;
                    loadedRewardedPlacement = null;
                    calls = new ArrayList<>(pendingRewardedLoadCalls);
                    pendingRewardedLoadCalls.clear();
                    showRequests = new ArrayList<>(pendingRewardedShowRequests);
                    pendingRewardedShowRequests.clear();
                }
                for (PluginCall pending : calls) {
                    pending.reject(code + ": " + msg, code);
                }
                for (PendingShowRequest req : showRequests) {
                    req.call.reject(code + ": " + msg, code);
                }
            }
        });
    }

    @PluginMethod
    public void showRewarded(PluginCall call) {
        String placementId = call.getString("placementId", DEFAULT_REWARDED_ID);
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity not available", "NO_ACTIVITY");
            return;
        }

        if (!UnityAds.isInitialized()) {
            String code = lastInitError != null ? lastInitError : "NOT_INITIALIZED";
            call.reject("Unity Ads not initialized (" + code + ")", code);
            return;
        }

        synchronized (pendingRewardedLoadCalls) {
            if (rewardedReady && placementId.equals(loadedRewardedPlacement)) {
                rewardedReady = false;
                loadedRewardedPlacement = null;
                presentRewardedOnUi(activity, placementId, call);
                return;
            }
            pendingRewardedShowRequests.add(new PendingShowRequest(activity, placementId, call));
            if (rewardedLoading) {
                Log.d(TAG, "Rewarded already loading, will show when ready: " + placementId);
                return;
            }
            rewardedLoading = true;
        }

        Log.d(TAG, "Rewarded not ready yet, loading then showing: " + placementId);
        loadRewardedInternal(placementId);
    }

    private void presentRewardedOnUi(Activity activity, String placementId, PluginCall call) {
        activity.runOnUiThread(() -> {
            final AtomicBoolean settled = new AtomicBoolean(false);
            final AtomicBoolean rewardGranted = new AtomicBoolean(false);

            UnityAds.show(activity, placementId, new UnityAdsShowOptions(), new IUnityAdsShowListener() {
                @Override
                public void onUnityAdsShowFailure(String id, UnityAds.UnityAdsShowError error, String message) {
                    String code = error != null ? error.name() : "SHOW_FAILED";
                    String msg = message != null ? message : code;
                    Log.e(TAG, "Rewarded show failed: " + code + " - " + msg);
                    JSObject evt = new JSObject();
                    evt.put("code", code);
                    evt.put("message", msg);
                    evt.put("rewarded", false);
                    notifyListeners("rewardedDismissed", evt);
                    if (settled.compareAndSet(false, true)) {
                        call.reject(code + ": " + msg, code);
                    }
                }

                @Override
                public void onUnityAdsShowStart(String id) {
                    Log.d(TAG, "Unity Rewarded started: " + id);
                    notifyListeners("rewardedOpened", new JSObject());
                }

                @Override
                public void onUnityAdsShowClick(String id) {
                    // Clicking never grants a reward
                }

                @Override
                public void onUnityAdsShowComplete(String id, UnityAds.UnityAdsShowCompletionState state) {
                    Log.d(TAG, "Unity Rewarded completed: " + id + " state=" + state);
                    boolean completed = state == UnityAds.UnityAdsShowCompletionState.COMPLETED;
                    boolean shouldReward = completed && rewardGranted.compareAndSet(false, true);
                    JSObject ret = new JSObject();
                    ret.put("rewarded", shouldReward);
                    ret.put("state", state != null ? state.name() : "UNKNOWN");
                    notifyListeners("rewardedDismissed", ret);
                    if (settled.compareAndSet(false, true)) {
                        call.resolve(ret);
                    }
                }
            });
        });
    }

    // ==================== INTERSTITIAL ====================

    @PluginMethod
    public void loadInterstitial(PluginCall call) {
        String placementId = call.getString("placementId", DEFAULT_INTERSTITIAL_ID);

        if (!UnityAds.isInitialized()) {
            String code = lastInitError != null ? lastInitError : "NOT_INITIALIZED";
            call.reject("Unity Ads not initialized (" + code + ")", code);
            return;
        }

        synchronized (pendingInterstitialLoadCalls) {
            if (interstitialReady && placementId.equals(loadedInterstitialPlacement)) {
                JSObject ret = new JSObject();
                ret.put("loaded", true);
                ret.put("placementId", placementId);
                call.resolve(ret);
                return;
            }
            pendingInterstitialLoadCalls.add(call);
            if (interstitialLoading) {
                return;
            }
            interstitialLoading = true;
        }

        loadInterstitialInternal(placementId);
    }

    private void loadInterstitialInternal(String placementId) {
        Log.d(TAG, "Loading Unity Interstitial placementId=" + placementId);
        UnityAds.load(placementId, new UnityAdsLoadOptions(), new IUnityAdsLoadListener() {
            @Override
            public void onUnityAdsAdLoaded(String loadedId) {
                Log.d(TAG, "Unity Interstitial loaded: " + loadedId);
                JSObject evt = new JSObject();
                evt.put("placementId", loadedId);
                evt.put("loaded", true);
                notifyListeners("interstitialLoaded", evt);

                List<PluginCall> calls;
                List<PendingShowRequest> showRequests;
                synchronized (pendingInterstitialLoadCalls) {
                    interstitialLoading = false;
                    interstitialReady = true;
                    loadedInterstitialPlacement = loadedId;
                    calls = new ArrayList<>(pendingInterstitialLoadCalls);
                    pendingInterstitialLoadCalls.clear();
                    showRequests = new ArrayList<>(pendingInterstitialShowRequests);
                    pendingInterstitialShowRequests.clear();
                }
                for (PluginCall pending : calls) {
                    pending.resolve(evt);
                }
                if (!showRequests.isEmpty()) {
                    PendingShowRequest first = showRequests.get(0);
                    synchronized (pendingInterstitialLoadCalls) {
                        interstitialReady = false;
                        loadedInterstitialPlacement = null;
                    }
                    presentInterstitialOnUi(first.activity, loadedId, first.call);
                    for (int i = 1; i < showRequests.size(); i++) {
                        showRequests.get(i).call.reject("BUSY", "BUSY");
                    }
                }
            }

            @Override
            public void onUnityAdsFailedToLoad(String failedId, UnityAds.UnityAdsLoadError error, String message) {
                String code = error != null ? error.name() : "LOAD_FAILED";
                String msg = message != null ? message : code;
                Log.e(TAG, "Interstitial load failed: " + code + " - " + msg);
                JSObject evt = new JSObject();
                evt.put("placementId", failedId);
                evt.put("code", code);
                evt.put("message", msg);
                notifyListeners("interstitialFailedToLoad", evt);

                List<PluginCall> calls;
                List<PendingShowRequest> showRequests;
                synchronized (pendingInterstitialLoadCalls) {
                    interstitialLoading = false;
                    interstitialReady = false;
                    loadedInterstitialPlacement = null;
                    calls = new ArrayList<>(pendingInterstitialLoadCalls);
                    pendingInterstitialLoadCalls.clear();
                    showRequests = new ArrayList<>(pendingInterstitialShowRequests);
                    pendingInterstitialShowRequests.clear();
                }
                for (PluginCall pending : calls) {
                    pending.reject(code + ": " + msg, code);
                }
                for (PendingShowRequest req : showRequests) {
                    req.call.reject(code + ": " + msg, code);
                }
            }
        });
    }

    @PluginMethod
    public void showInterstitial(PluginCall call) {
        String placementId = call.getString("placementId", DEFAULT_INTERSTITIAL_ID);
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity not available", "NO_ACTIVITY");
            return;
        }

        if (!UnityAds.isInitialized()) {
            String code = lastInitError != null ? lastInitError : "NOT_INITIALIZED";
            call.reject("Unity Ads not initialized (" + code + ")", code);
            return;
        }

        synchronized (pendingInterstitialLoadCalls) {
            if (interstitialReady && placementId.equals(loadedInterstitialPlacement)) {
                interstitialReady = false;
                loadedInterstitialPlacement = null;
                presentInterstitialOnUi(activity, placementId, call);
                return;
            }
            pendingInterstitialShowRequests.add(new PendingShowRequest(activity, placementId, call));
            if (interstitialLoading) {
                Log.d(TAG, "Interstitial already loading, will show when ready: " + placementId);
                return;
            }
            interstitialLoading = true;
        }

        Log.d(TAG, "Interstitial not ready yet, loading then showing: " + placementId);
        loadInterstitialInternal(placementId);
    }

    private void presentInterstitialOnUi(Activity activity, String placementId, PluginCall call) {
        activity.runOnUiThread(() -> {
            final AtomicBoolean settled = new AtomicBoolean(false);

            UnityAds.show(activity, placementId, new UnityAdsShowOptions(), new IUnityAdsShowListener() {
                @Override
                public void onUnityAdsShowFailure(String id, UnityAds.UnityAdsShowError error, String message) {
                    String code = error != null ? error.name() : "SHOW_FAILED";
                    String msg = message != null ? message : code;
                    Log.e(TAG, "Interstitial show failed: " + code + " - " + msg);
                    JSObject evt = new JSObject();
                    evt.put("code", code);
                    evt.put("message", msg);
                    notifyListeners("interstitialDismissed", evt);
                    if (settled.compareAndSet(false, true)) {
                        call.reject(code + ": " + msg, code);
                    }
                }

                @Override
                public void onUnityAdsShowStart(String id) {
                    Log.d(TAG, "Unity Interstitial started: " + id);
                    notifyListeners("interstitialOpened", new JSObject());
                }

                @Override
                public void onUnityAdsShowClick(String id) {
                    // No-op
                }

                @Override
                public void onUnityAdsShowComplete(String id, UnityAds.UnityAdsShowCompletionState state) {
                    Log.d(TAG, "Unity Interstitial completed: " + id + " state=" + state);
                    JSObject ret = new JSObject();
                    ret.put("shown", true);
                    ret.put("state", state != null ? state.name() : "UNKNOWN");
                    notifyListeners("interstitialDismissed", ret);
                    if (settled.compareAndSet(false, true)) {
                        call.resolve(ret);
                    }
                }
            });
        });
    }

    // ==================== HELPERS ====================

    private void ensureBannerContainer(Activity activity, int heightDp) {
        if (bannerContainer != null) {
            return;
        }

        ViewGroup root = activity.getWindow().getDecorView().findViewById(android.R.id.content);
        if (root == null) {
            return;
        }

        FrameLayout container = new FrameLayout(activity);
        container.setVisibility(View.GONE);
        container.setBackgroundColor(Color.TRANSPARENT);
        container.setClickable(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            container.setElevation(dpToPx(activity, 24));
            container.setTranslationZ(dpToPx(activity, 24));
        }

        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dpToPx(activity, heightDp),
            Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL
        );

        WindowInsetsCompat rootInsets = ViewCompat.getRootWindowInsets(root);
        if (rootInsets != null) {
            Insets navInsets = rootInsets.getInsets(WindowInsetsCompat.Type.navigationBars());
            params.bottomMargin = navInsets.bottom;
        }

        container.setMinimumHeight(dpToPx(activity, heightDp));
        root.addView(container, params);
        bannerContainer = container;

        ViewCompat.setOnApplyWindowInsetsListener(container, (v, insets) -> {
            Insets nav = insets.getInsets(WindowInsetsCompat.Type.navigationBars());
            ViewGroup.LayoutParams lp = v.getLayoutParams();
            if (lp instanceof FrameLayout.LayoutParams) {
                FrameLayout.LayoutParams flp = (FrameLayout.LayoutParams) lp;
                if (flp.bottomMargin != nav.bottom) {
                    flp.bottomMargin = nav.bottom;
                    v.setLayoutParams(flp);
                }
            }
            return insets;
        });
    }

    private void destroyBannerViewOnly() {
        bannerLoading = false;
        bannerLoaded = false;
        if (bannerView != null) {
            try {
                bannerView.destroy();
            } catch (Exception ignored) {
            }
            bannerView = null;
        }
        if (bannerContainer != null) {
            bannerContainer.removeAllViews();
            bannerContainer.setBackgroundColor(Color.TRANSPARENT);
            bannerContainer.setClickable(false);
        }
    }

    private void destroyBannerInternal() {
        activeBannerPlacement = null;
        destroyBannerViewOnly();
        if (bannerContainer != null) {
            bannerContainer.setVisibility(View.GONE);
        }
    }

    private int dpToPx(Activity activity, int dp) {
        DisplayMetrics metrics = activity.getResources().getDisplayMetrics();
        return Math.round(dp * metrics.density);
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance.get() == this) {
            activeInstance.clear();
        }
        destroyBannerInternal();
        super.handleOnDestroy();
    }
}
