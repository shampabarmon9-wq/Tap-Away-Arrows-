package com.tapawayarrows.game;

import android.app.Activity;
import android.util.DisplayMetrics;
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

import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "UnityAds")
public class UnityAdsPlugin extends Plugin {
    private static final String DEFAULT_GAME_ID = "800544190";
    private static final String DEFAULT_REWARDED_ID = "BP_Rewarded_Android";
    private static final String DEFAULT_BANNER_ID = "BP_Banner_Android";

    private FrameLayout bannerContainer;
    private BannerView bannerView;
    private String activeBannerPlacement = null;
    private boolean bannerLoaded = false;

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

            final AtomicBoolean settled = new AtomicBoolean(false);
            UnityAds.initialize(
                getContext().getApplicationContext(),
                gameId,
                testMode,
                new IUnityAdsInitializationListener() {
                    @Override
                    public void onInitializationComplete() {
                        JSObject event = new JSObject();
                        event.put("initialized", true);
                        notifyListeners("unityInitialized", event);
                        if (settled.compareAndSet(false, true)) {
                            call.resolve(event);
                        }
                    }

                    @Override
                    public void onInitializationFailed(UnityAds.UnityAdsInitializationError error, String message) {
                        if (settled.compareAndSet(false, true)) {
                            call.reject("Unity Ads init failed: " + error + " - " + message);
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
            ensureBannerContainer(activity, height);

            if (bannerView != null && placementId.equals(activeBannerPlacement) && bannerLoaded) {
                bannerContainer.setVisibility(View.VISIBLE);
                JSObject evt = new JSObject();
                evt.put("height", height);
                notifyListeners("bannerLoaded", evt);
                call.resolve(evt);
                return;
            }

            destroyBannerInternal();
            activeBannerPlacement = placementId;
            bannerLoaded = false;

            BannerView view = new BannerView(activity, placementId, new UnityBannerSize(width, height));
            view.setListener(new BannerView.IListener() {
                @Override
                public void onBannerLoaded(BannerView bannerAdView) {
                    bannerLoaded = true;
                    activity.runOnUiThread(() -> {
                        if (bannerContainer != null) {
                            bannerContainer.setVisibility(View.VISIBLE);
                        }
                        JSObject evt = new JSObject();
                        evt.put("height", height);
                        notifyListeners("bannerLoaded", evt);
                    });
                }

                @Override
                public void onBannerShown(BannerView bannerAdView) {
                    JSObject evt = new JSObject();
                    evt.put("height", height);
                    notifyListeners("bannerShown", evt);
                }

                @Override
                public void onBannerClick(BannerView bannerAdView) {
                    notifyListeners("bannerClicked", new JSObject());
                }

                @Override
                public void onBannerFailedToLoad(BannerView bannerAdView, BannerErrorInfo errorInfo) {
                    bannerLoaded = false;
                    JSObject evt = new JSObject();
                    evt.put("message", errorInfo != null ? errorInfo.errorMessage : "Banner load failed");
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
            bannerContainer.setVisibility(View.VISIBLE);
            bannerView = view;
            view.load();

            JSObject ret = new JSObject();
            ret.put("requested", true);
            ret.put("height", height);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void hideBanner(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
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
            call.resolve(ret);
            return;
        }

        if (rewardedLoading) {
            JSObject ret = new JSObject();
            ret.put("loaded", false);
            ret.put("loading", true);
            call.resolve(ret);
            return;
        }

        rewardedLoading = true;
        final AtomicBoolean settled = new AtomicBoolean(false);

        UnityAds.load(placementId, new UnityAdsLoadOptions(), new IUnityAdsLoadListener() {
            @Override
            public void onUnityAdsAdLoaded(String loadedId) {
                rewardedLoading = false;
                rewardedReady = true;
                loadedRewardedPlacement = loadedId;
                JSObject evt = new JSObject();
                evt.put("placementId", loadedId);
                evt.put("loaded", true);
                notifyListeners("rewardedLoaded", evt);
                if (settled.compareAndSet(false, true)) {
                    call.resolve(evt);
                }
            }

            @Override
            public void onUnityAdsFailedToLoad(String failedId, UnityAds.UnityAdsLoadError error, String message) {
                rewardedLoading = false;
                rewardedReady = false;
                loadedRewardedPlacement = null;
                JSObject evt = new JSObject();
                evt.put("placementId", failedId);
                evt.put("message", error + ": " + message);
                notifyListeners("rewardedFailedToLoad", evt);
                if (settled.compareAndSet(false, true)) {
                    call.reject("Rewarded load failed: " + error + " - " + message);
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

        activity.runOnUiThread(() -> {
            final AtomicBoolean settled = new AtomicBoolean(false);
            rewardedReady = false;
            loadedRewardedPlacement = null;

            UnityAds.show(activity, placementId, new UnityAdsShowOptions(), new IUnityAdsShowListener() {
                @Override
                public void onUnityAdsShowFailure(String id, UnityAds.UnityAdsShowError error, String message) {
                    notifyListeners("rewardedDismissed", new JSObject());
                    if (settled.compareAndSet(false, true)) {
                        call.reject("Rewarded show failed: " + error + " - " + message);
                    }
                }

                @Override
                public void onUnityAdsShowStart(String id) {
                    notifyListeners("rewardedOpened", new JSObject());
                }

                @Override
                public void onUnityAdsShowClick(String id) {
                    // No-op
                }

                @Override
                public void onUnityAdsShowComplete(String id, UnityAds.UnityAdsShowCompletionState state) {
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

    private void destroyBannerInternal() {
        bannerLoaded = false;
        activeBannerPlacement = null;
        if (bannerView != null) {
            try {
                bannerView.destroy();
            } catch (Exception ignored) {
            }
            bannerView = null;
        }
        if (bannerContainer != null) {
            bannerContainer.removeAllViews();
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
