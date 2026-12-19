package com.tapawayarrows.game;

import android.app.Activity;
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

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "UnityAds")
public class UnityAdsPlugin extends Plugin {
    private static final String TAG = "UnityAdsPlugin";
    private static final String DEFAULT_GAME_ID = "800544190";
    private static final String DEFAULT_REWARDED_ID = "BP_Rewarded_Android";
    private static final String DEFAULT_BANNER_ID = "BP_Banner_Android";

    private final List<PluginCall> pendingInitCalls = new ArrayList<>();
    private final List<PluginCall> pendingRewardedLoadCalls = new ArrayList<>();
    private boolean initializing = false;

    private FrameLayout bannerContainer;
    private BannerView bannerView;
    private String activeBannerPlacement = null;
    private boolean bannerLoaded = false;
    private boolean bannerWanted = false;
    private int requestedBannerWidth = 320;
    private int requestedBannerHeight = 50;

    private boolean rewardedReady = false;
    private boolean rewardedLoading = false;
    private String loadedRewardedPlacement = null;

    @PluginMethod
    public void initialize(PluginCall call) {
        String gameId = call.getString("gameId", DEFAULT_GAME_ID);
        boolean testMode = call.getBoolean("testMode", false);

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity not available");
            return;
        }

        activity.runOnUiThread(() -> {
            if (UnityAds.isInitialized()) {
                JSObject ret = new JSObject();
                ret.put("initialized", true);
                call.resolve(ret);
                return;
            }

            synchronized (pendingInitCalls) {
                pendingInitCalls.add(call);
                if (initializing) {
                    return;
                }
                initializing = true;
            }

            Log.d(TAG, "Initializing Unity Ads gameId=" + gameId + " testMode=" + testMode);

            UnityAds.initialize(
                getContext().getApplicationContext(),
                gameId,
                testMode,
                new IUnityAdsInitializationListener() {
                    @Override
                    public void onInitializationComplete() {
                        Log.d(TAG, "Unity Ads initialization complete");
                        JSObject event = new JSObject();
                        event.put("initialized", true);
                        notifyListeners("unityInitialized", event);

                        List<PluginCall> calls;
                        synchronized (pendingInitCalls) {
                            initializing = false;
                            calls = new ArrayList<>(pendingInitCalls);
                            pendingInitCalls.clear();
                        }
                        for (PluginCall pending : calls) {
                            pending.resolve(event);
                        }

                        // If banner was requested before init completed, load it now
                        if (bannerWanted && activeBannerPlacement != null) {
                            activity.runOnUiThread(() ->
                                loadBannerInternal(activity, activeBannerPlacement, requestedBannerWidth, requestedBannerHeight)
                            );
                        }
                    }

                    @Override
                    public void onInitializationFailed(UnityAds.UnityAdsInitializationError error, String message) {
                        String errText = "Unity Ads init failed: " + error + " - " + message;
                        Log.e(TAG, errText);

                        JSObject event = new JSObject();
                        event.put("code", error != null ? error.name() : "UNKNOWN");
                        event.put("message", message != null ? message : errText);
                        notifyListeners("unityInitFailed", event);

                        List<PluginCall> calls;
                        synchronized (pendingInitCalls) {
                            initializing = false;
                            calls = new ArrayList<>(pendingInitCalls);
                            pendingInitCalls.clear();
                        }
                        for (PluginCall pending : calls) {
                            pending.reject(errText);
                        }
                    }
                }
            );
        });
    }

    @PluginMethod
    public void showBanner(PluginCall call) {
        String placementId = call.getString("placementId", DEFAULT_BANNER_ID);
        int width = call.getInt("width", 320);
        int height = call.getInt("height", 50);

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity not available");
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
                Log.d(TAG, "showBanner queued until Unity Ads initialization completes");
                JSObject ret = new JSObject();
                ret.put("queued", true);
                ret.put("height", height);
                call.resolve(ret);
                return;
            }

            if (bannerView != null && placementId.equals(prevPlacement) && bannerLoaded) {
                bannerContainer.setBackgroundColor(Color.WHITE);
                bannerContainer.setVisibility(View.VISIBLE);
                bannerContainer.bringToFront();
                bannerContainer.requestLayout();
                bannerContainer.invalidate();
                JSObject evt = new JSObject();
                evt.put("height", height);
                notifyListeners("bannerLoaded", evt);
                call.resolve(evt);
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
        destroyBannerViewOnly();
        bannerLoaded = false;

        Log.d(TAG, "Loading Unity Banner placementId=" + placementId + " size=" + width + "x" + height);

        BannerView view = new BannerView(activity, placementId, new UnityBannerSize(width, height));
        view.setListener(new BannerView.IListener() {
            @Override
            public void onBannerLoaded(BannerView bannerAdView) {
                Log.d(TAG, "Unity Banner loaded: " + placementId);
                bannerLoaded = true;
                activity.runOnUiThread(() -> {
                    if (bannerContainer != null && bannerWanted) {
                        bannerContainer.setBackgroundColor(Color.WHITE);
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
                Log.d(TAG, "Unity Banner shown: " + placementId);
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
                String code = errorInfo != null && errorInfo.errorCode != null ? errorInfo.errorCode.name() : "UNKNOWN";
                String msg = errorInfo != null && errorInfo.errorMessage != null ? errorInfo.errorMessage : "Banner load failed";
                Log.e(TAG, "Unity Banner failed: " + code + " - " + msg);
                bannerLoaded = false;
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
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.CENTER
        );
        bannerContainer.removeAllViews();
        bannerContainer.addView(view, bannerParams);
        bannerContainer.setVisibility(bannerWanted ? View.VISIBLE : View.GONE);
        bannerContainer.bringToFront();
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

    @PluginMethod
    public void loadRewarded(PluginCall call) {
        String placementId = call.getString("placementId", DEFAULT_REWARDED_ID);

        if (!UnityAds.isInitialized()) {
            call.reject("Unity Ads is not initialized yet");
            return;
        }

        if (rewardedReady && placementId.equals(loadedRewardedPlacement)) {
            JSObject ret = new JSObject();
            ret.put("loaded", true);
            ret.put("placementId", placementId);
            call.resolve(ret);
            return;
        }

        synchronized (pendingRewardedLoadCalls) {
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
                synchronized (pendingRewardedLoadCalls) {
                    rewardedLoading = false;
                    rewardedReady = true;
                    loadedRewardedPlacement = loadedId;
                    calls = new ArrayList<>(pendingRewardedLoadCalls);
                    pendingRewardedLoadCalls.clear();
                }
                for (PluginCall pending : calls) {
                    pending.resolve(evt);
                }
            }

            @Override
            public void onUnityAdsFailedToLoad(String failedId, UnityAds.UnityAdsLoadError error, String message) {
                String errText = "Rewarded load failed: " + error + " - " + message;
                Log.e(TAG, errText);
                JSObject evt = new JSObject();
                evt.put("placementId", failedId);
                evt.put("code", error != null ? error.name() : "UNKNOWN");
                evt.put("message", message != null ? message : errText);
                notifyListeners("rewardedFailedToLoad", evt);

                List<PluginCall> calls;
                synchronized (pendingRewardedLoadCalls) {
                    rewardedLoading = false;
                    rewardedReady = false;
                    loadedRewardedPlacement = null;
                    calls = new ArrayList<>(pendingRewardedLoadCalls);
                    pendingRewardedLoadCalls.clear();
                }
                for (PluginCall pending : calls) {
                    pending.reject(errText);
                }
            }
        });
    }

    @PluginMethod
    public void showRewarded(PluginCall call) {
        String placementId = call.getString("placementId", DEFAULT_REWARDED_ID);
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity not available");
            return;
        }

        if (!UnityAds.isInitialized()) {
            call.reject("Unity Ads is not initialized");
            return;
        }

        // If already loaded, show immediately; otherwise load and show directly on load complete
        if (rewardedReady && placementId.equals(loadedRewardedPlacement)) {
            presentRewardedOnUi(activity, placementId, call);
            return;
        }

        Log.d(TAG, "Rewarded not ready yet, loading then showing: " + placementId);
        UnityAds.load(placementId, new UnityAdsLoadOptions(), new IUnityAdsLoadListener() {
            @Override
            public void onUnityAdsAdLoaded(String loadedId) {
                synchronized (pendingRewardedLoadCalls) {
                    rewardedReady = true;
                    rewardedLoading = false;
                    loadedRewardedPlacement = loadedId;
                }
                presentRewardedOnUi(activity, loadedId, call);
            }

            @Override
            public void onUnityAdsFailedToLoad(String failedId, UnityAds.UnityAdsLoadError error, String message) {
                String errText = "Rewarded load failed: " + error + " - " + message;
                Log.e(TAG, errText);
                synchronized (pendingRewardedLoadCalls) {
                    rewardedReady = false;
                    rewardedLoading = false;
                    loadedRewardedPlacement = null;
                }
                JSObject evt = new JSObject();
                evt.put("placementId", failedId);
                evt.put("code", error != null ? error.name() : "UNKNOWN");
                evt.put("message", message != null ? message : errText);
                notifyListeners("rewardedFailedToLoad", evt);
                call.reject(errText);
            }
        });
    }

    private void presentRewardedOnUi(Activity activity, String placementId, PluginCall call) {
        activity.runOnUiThread(() -> {
            final AtomicBoolean settled = new AtomicBoolean(false);
            synchronized (pendingRewardedLoadCalls) {
                rewardedReady = false;
                loadedRewardedPlacement = null;
            }

            UnityAds.show(activity, placementId, new UnityAdsShowOptions(), new IUnityAdsShowListener() {
                @Override
                public void onUnityAdsShowFailure(String id, UnityAds.UnityAdsShowError error, String message) {
                    String errText = "Rewarded show failed: " + error + " - " + message;
                    Log.e(TAG, errText);
                    JSObject evt = new JSObject();
                    evt.put("code", error != null ? error.name() : "UNKNOWN");
                    evt.put("message", message != null ? message : errText);
                    notifyListeners("rewardedDismissed", evt);
                    if (settled.compareAndSet(false, true)) {
                        call.reject(errText);
                    }
                }

                @Override
                public void onUnityAdsShowStart(String id) {
                    Log.d(TAG, "Unity Rewarded started: " + id);
                    notifyListeners("rewardedOpened", new JSObject());
                }

                @Override
                public void onUnityAdsShowClick(String id) {
                    // No-op
                }

                @Override
                public void onUnityAdsShowComplete(String id, UnityAds.UnityAdsShowCompletionState state) {
                    Log.d(TAG, "Unity Rewarded completed: " + id + " state=" + state);
                    boolean rewarded = state == UnityAds.UnityAdsShowCompletionState.COMPLETED;
                    JSObject ret = new JSObject();
                    ret.put("rewarded", rewarded);
                    ret.put("state", state != null ? state.name() : "UNKNOWN");
                    notifyListeners("rewardedDismissed", ret);
                    if (settled.compareAndSet(false, true)) {
                        call.resolve(ret);
                    }
                }
            });
        });
    }

    private void ensureBannerContainer(Activity activity, int heightDp) {
        if (bannerContainer != null) {
            return;
        }

        ViewGroup root = activity.getWindow().getDecorView().findViewById(android.R.id.content);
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
            ViewGroup.LayoutParams.WRAP_CONTENT,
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
        destroyBannerInternal();
        super.handleOnDestroy();
    }
}
