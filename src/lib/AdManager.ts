interface PluginListenerHandle {
  remove: () => Promise<void>;
}

interface NativeUnityAdsPlugin {
  initialize?: (opts: { gameId: string; testMode?: boolean }) => Promise<{ initialized?: boolean }>;
  showBanner?: (opts: {
    placementId: string;
    width?: number;
    height?: number;
  }) => Promise<{ requested?: boolean; queued?: boolean; height?: number }>;
  hideBanner?: () => Promise<void>;
  removeBanner?: () => Promise<void>;
  loadRewarded?: (opts: { placementId: string }) => Promise<{ loaded?: boolean; placementId?: string }>;
  showRewarded?: (opts: { placementId: string }) => Promise<{ rewarded?: boolean; state?: string }>;
  addListener?: (
    eventName: string,
    listenerFunc: (info: unknown) => void
  ) => Promise<PluginListenerHandle>;
}

interface CapacitorBridge {
  isNativePlatform?: () => boolean;
  Plugins?: { UnityAds?: NativeUnityAdsPlugin };
  registerPlugin?: <T>(name: string) => T;
}

let cachedRegisteredUnity: NativeUnityAdsPlugin | null = null;

function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    Capacitor?: CapacitorBridge;
    UnityAds?: NativeUnityAdsPlugin;
  };
  if (w.Capacitor?.isNativePlatform) {
    return Boolean(w.Capacitor.isNativePlatform());
  }
  return Boolean(w.Capacitor?.Plugins?.UnityAds || w.UnityAds);
}

function getNativeUnityAds(): NativeUnityAdsPlugin | null {
  if (!isCapacitorNative()) return null;
  const w = window as unknown as {
    Capacitor?: CapacitorBridge;
    UnityAds?: NativeUnityAdsPlugin;
  };
  if (w.Capacitor?.Plugins?.UnityAds) return w.Capacitor.Plugins.UnityAds;
  if (w.UnityAds) return w.UnityAds;
  if (w.Capacitor && typeof w.Capacitor.registerPlugin === 'function') {
    if (!cachedRegisteredUnity) {
      try {
        cachedRegisteredUnity = w.Capacitor.registerPlugin<NativeUnityAdsPlugin>('UnityAds');
      } catch {
        return null;
      }
    }
    return cachedRegisteredUnity;
  }
  return null;
}

const INIT_RETRY_DELAYS_MS = [3000, 6000, 12000, 20000];
const BANNER_RETRY_DELAYS_MS = [3000, 6000, 10000, 15000, 25000];
const REWARD_RETRY_DELAYS_MS = [3500, 7000, 14000, 25000];
const REWARD_WAIT_TIMEOUT_MS = 12000;
const HIDE_BANNER_DEBOUNCE_MS = 220;

let initPromise: Promise<boolean> | null = null;
let initRetryCount = 0;
let initRetryTimer: number | null = null;
let listenersAttached = false;
let globalEventsAttached = false;

// Banner state
let bannerVisible = false;
let bannerShouldBeVisible = false;
let bannerLoaded = false;
let bannerRetryCount = 0;
let bannerRetryTimer: number | null = null;
let bannerHideTimer: number | null = null;
let bannerQueue: Promise<void> = Promise.resolve();
let bannerHeightPx = 58;
const bannerHeightListeners = new Set<(h: number) => void>();
const bannerStateListeners = new Set<(loaded: boolean) => void>();

// Rewarded preloading state
let rewardedReady = false;
let rewardedLoading = false;
let rewardedLoadPromise: Promise<boolean> | null = null;
let rewardedRetryCount = 0;
let rewardedRetryTimer: number | null = null;
let showingRewarded = false;

function clearInitRetry() {
  if (initRetryTimer !== null) {
    window.clearTimeout(initRetryTimer);
    initRetryTimer = null;
  }
}

function clearBannerRetry() {
  if (bannerRetryTimer !== null) {
    window.clearTimeout(bannerRetryTimer);
    bannerRetryTimer = null;
  }
}

function clearBannerHide() {
  if (bannerHideTimer !== null) {
    window.clearTimeout(bannerHideTimer);
    bannerHideTimer = null;
  }
}

function clearRewardRetry() {
  if (rewardedRetryTimer !== null) {
    window.clearTimeout(rewardedRetryTimer);
    rewardedRetryTimer = null;
  }
}

function notifyBannerHeight(h: number) {
  const clamped = Math.max(52, Math.min(100, Math.round(h)));
  if (clamped === bannerHeightPx) return;
  bannerHeightPx = clamped;
  bannerHeightListeners.forEach((cb) => cb(clamped));
}

function notifyBannerLoaded(loaded: boolean) {
  if (loaded === bannerLoaded) return;
  bannerLoaded = loaded;
  bannerStateListeners.forEach((cb) => cb(loaded));
}

function dispatchAdLoading(loading: boolean) {
  window.dispatchEvent(new CustomEvent('adLoading', { detail: { loading } }));
}

function scheduleInitRetry() {
  if (initRetryTimer !== null) return;
  const delay = INIT_RETRY_DELAYS_MS[Math.min(initRetryCount, INIT_RETRY_DELAYS_MS.length - 1)];
  initRetryCount += 1;
  initRetryTimer = window.setTimeout(() => {
    initRetryTimer = null;
    ensureInitialized().then((ready) => {
      if (!ready) return;
      AdManager.preloadRewarded();
      if (bannerShouldBeVisible) {
        AdManager.showBanner();
      }
    });
  }, delay);
}

function attachGlobalLifecycleListeners() {
  if (globalEventsAttached || typeof window === 'undefined') return;
  globalEventsAttached = true;

  window.addEventListener('online', () => {
    initRetryCount = 0;
    bannerRetryCount = 0;
    rewardedRetryCount = 0;
    clearInitRetry();
    clearBannerRetry();
    clearRewardRetry();
    ensureInitialized().then((ready) => {
      if (!ready) return;
      if (bannerShouldBeVisible && !bannerLoaded) {
        AdManager.forceRefreshBanner();
      }
      if (!rewardedReady) {
        AdManager.preloadRewarded();
      }
    });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      ensureInitialized().then((ready) => {
        if (!ready) return;
        if (bannerShouldBeVisible && !bannerLoaded) {
          clearBannerRetry();
          AdManager.forceRefreshBanner();
        }
        if (!rewardedReady && !rewardedLoading) {
          AdManager.preloadRewarded();
        }
      });
    }
  });
}

function attachListeners(unity: NativeUnityAdsPlugin) {
  if (listenersAttached || !unity.addListener) return;
  listenersAttached = true;

  try {
    unity.addListener('unityInitialized', () => {
      initRetryCount = 0;
      clearInitRetry();
      AdManager.preloadRewarded();
      if (bannerShouldBeVisible && !bannerLoaded) {
        AdManager.showBanner();
      }
    });

    unity.addListener('unityInitFailed', () => {
      initPromise = null;
      scheduleInitRetry();
    });

    unity.addListener('bannerLoaded', (info) => {
      const data = info as { height?: number } | null;
      if (data && typeof data.height === 'number' && data.height > 0) {
        notifyBannerHeight(data.height + 8);
      }
      notifyBannerLoaded(true);
      bannerRetryCount = 0;
      clearBannerRetry();
    });

    unity.addListener('bannerShown', (info) => {
      const data = info as { height?: number } | null;
      if (data && typeof data.height === 'number' && data.height > 0) {
        notifyBannerHeight(data.height + 8);
      }
      notifyBannerLoaded(true);
    });

    unity.addListener('bannerFailedToLoad', () => {
      notifyBannerLoaded(false);
      scheduleBannerRetry();
    });

    unity.addListener('rewardedLoaded', () => {
      rewardedReady = true;
      rewardedLoading = false;
      rewardedRetryCount = 0;
      clearRewardRetry();
    });

    unity.addListener('rewardedFailedToLoad', () => {
      rewardedReady = false;
      rewardedLoading = false;
      scheduleRewardedRetry();
    });

    unity.addListener('rewardedDismissed', () => {
      rewardedReady = false;
      showingRewarded = false;
      AdManager.preloadRewarded();
    });
  } catch {
    // Ignore listener issues if bridge only exposes subset
  }
}

async function requestShowBanner(unity: NativeUnityAdsPlugin) {
  await unity.showBanner?.({
    placementId: AdManager.config.bannerAdId,
    width: 320,
    height: 50,
  });
  bannerVisible = true;
}

function scheduleBannerRetry() {
  if (!bannerShouldBeVisible || bannerRetryTimer !== null) return;
  const delay =
    BANNER_RETRY_DELAYS_MS[Math.min(bannerRetryCount, BANNER_RETRY_DELAYS_MS.length - 1)];
  bannerRetryCount += 1;
  bannerRetryTimer = window.setTimeout(() => {
    bannerRetryTimer = null;
    if (bannerShouldBeVisible && !bannerLoaded) {
      enqueueBannerOp(async (unity) => {
        if (!bannerShouldBeVisible) return;
        try {
          await requestShowBanner(unity);
        } catch {
          bannerVisible = false;
          scheduleBannerRetry();
        }
      });
    }
  }, delay);
}

function scheduleRewardedRetry() {
  if (rewardedRetryTimer !== null || rewardedReady) return;
  const delay =
    REWARD_RETRY_DELAYS_MS[Math.min(rewardedRetryCount, REWARD_RETRY_DELAYS_MS.length - 1)];
  rewardedRetryCount += 1;
  rewardedRetryTimer = window.setTimeout(() => {
    rewardedRetryTimer = null;
    AdManager.preloadRewarded();
  }, delay);
}

function ensureInitialized(): Promise<boolean> {
  if (initPromise) return initPromise;
  const unity = getNativeUnityAds();
  if (!unity?.initialize) {
    return Promise.resolve(false);
  }
  attachListeners(unity);
  initPromise = unity
    .initialize({
      gameId: AdManager.config.appId,
      testMode: false,
    })
    .then(() => {
      initRetryCount = 0;
      clearInitRetry();
      return true;
    })
    .catch(() => {
      initPromise = null;
      scheduleInitRetry();
      return false;
    });
  return initPromise;
}

function enqueueBannerOp(op: (unity: NativeUnityAdsPlugin) => Promise<void>) {
  bannerQueue = bannerQueue
    .then(async () => {
      const unity = getNativeUnityAds();
      if (!unity) return;
      const ready = await ensureInitialized();
      if (!ready) {
        scheduleBannerRetry();
        return;
      }
      await op(unity);
    })
    .catch(() => {});
}

export const AdManager = {
  packageName: 'com.tapawayarrows.game',
  config: {
    appId: '800544190',
    rewardedAdId: 'BP_Rewarded_Android',
    bannerAdId: 'BP_Banner_Android',
  },

  isNative: () => isCapacitorNative(),

  getBannerHeight: () => bannerHeightPx,

  isBannerLoaded: () => bannerLoaded,

  subscribeBannerHeight: (listener: (h: number) => void) => {
    bannerHeightListeners.add(listener);
    listener(bannerHeightPx);
    return () => {
      bannerHeightListeners.delete(listener);
    };
  },

  subscribeBannerLoaded: (listener: (loaded: boolean) => void) => {
    bannerStateListeners.add(listener);
    listener(bannerLoaded);
    return () => {
      bannerStateListeners.delete(listener);
    };
  },

  init: () => {
    attachGlobalLifecycleListeners();
    const unity = getNativeUnityAds();
    if (!unity) return;
    ensureInitialized().then((ready) => {
      if (!ready) return;
      AdManager.preloadRewarded();
      if (bannerShouldBeVisible) {
        AdManager.showBanner();
      }
    });
  },

  showBanner: () => {
    clearBannerHide();
    bannerShouldBeVisible = true;
    enqueueBannerOp(async (unity) => {
      if (!bannerShouldBeVisible) return;
      try {
        await requestShowBanner(unity);
      } catch {
        bannerVisible = false;
        scheduleBannerRetry();
      }
    });
  },

  forceRefreshBanner: () => {
    clearBannerHide();
    clearBannerRetry();
    bannerShouldBeVisible = true;
    enqueueBannerOp(async (unity) => {
      if (!bannerShouldBeVisible) return;
      try {
        await unity.removeBanner?.().catch(() => {});
        await requestShowBanner(unity);
      } catch {
        bannerVisible = false;
        scheduleBannerRetry();
      }
    });
  },

  hideBanner: () => {
    clearBannerHide();
    bannerHideTimer = window.setTimeout(() => {
      bannerHideTimer = null;
      bannerShouldBeVisible = false;
      clearBannerRetry();
      enqueueBannerOp(async (unity) => {
        if (bannerShouldBeVisible) return;
        if (bannerVisible && unity.hideBanner) {
          await unity.hideBanner().catch(() => {});
          bannerVisible = false;
        }
      });
    }, HIDE_BANNER_DEBOUNCE_MS);
  },

  preloadRewarded: (): Promise<boolean> => {
    const unity = getNativeUnityAds();
    if (!unity?.loadRewarded) return Promise.resolve(false);
    if (rewardedReady) return Promise.resolve(true);
    if (rewardedLoading && rewardedLoadPromise) return rewardedLoadPromise;

    clearRewardRetry();
    rewardedLoading = true;
    rewardedLoadPromise = ensureInitialized()
      .then((ready) => {
        if (!ready || !unity.loadRewarded) {
          rewardedLoading = false;
          scheduleRewardedRetry();
          return false;
        }
        return unity
          .loadRewarded({ placementId: AdManager.config.rewardedAdId })
          .then((res) => {
            const ok = Boolean(res?.loaded);
            rewardedReady = ok;
            rewardedLoading = false;
            if (ok) {
              rewardedRetryCount = 0;
            } else {
              scheduleRewardedRetry();
            }
            return ok;
          })
          .catch(() => {
            rewardedReady = false;
            rewardedLoading = false;
            scheduleRewardedRetry();
            return false;
          });
      })
      .finally(() => {
        rewardedLoadPromise = null;
      });

    return rewardedLoadPromise;
  },

  showInterstitial: (onComplete: () => void) => {
    AdManager.preloadRewarded();
    onComplete();
  },

  showRewarded: (
    onReward: () => void,
    onComplete: () => void,
    onUnavailable?: () => void
  ) => {
    const unity = getNativeUnityAds();
    if (unity?.showRewarded) {
      if (showingRewarded) return;
      showingRewarded = true;
      dispatchAdLoading(!rewardedReady);

      const timeout = new Promise<{ rewarded?: boolean; timedOut?: boolean }>((resolve) => {
        window.setTimeout(() => resolve({ timedOut: true }), REWARD_WAIT_TIMEOUT_MS);
      });

      const run = ensureInitialized().then((ready) => {
        if (!ready) {
          return { rewarded: false, failed: true };
        }
        rewardedReady = false;
        return unity
          .showRewarded!({ placementId: AdManager.config.rewardedAdId })
          .then((res) => ({ rewarded: Boolean(res?.rewarded) }))
          .catch(() => ({ rewarded: false, failed: true }));
      });

      Promise.race([run, timeout])
        .then((res) => {
          dispatchAdLoading(false);
          if (res?.rewarded) {
            onReward();
          } else {
            onUnavailable?.();
            scheduleRewardedRetry();
          }
        })
        .catch(() => {
          dispatchAdLoading(false);
          onUnavailable?.();
          scheduleRewardedRetry();
        })
        .finally(() => {
          dispatchAdLoading(false);
          showingRewarded = false;
          onComplete();
          AdManager.preloadRewarded();
        });
      return;
    }

    // Web preview fallback
    const event = new CustomEvent('showAd', {
      detail: {
        type: 'rewarded',
        adUnitId: AdManager.config.rewardedAdId,
        onReward,
        onComplete,
      },
    });
    window.dispatchEvent(event);
  },
};
