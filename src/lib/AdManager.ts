export interface BannerSizeInfo {
  width: number;
  height: number;
}

interface PluginListenerHandle {
  remove: () => Promise<void>;
}

type BannerSizeOption = 'BANNER' | 'ADAPTIVE_BANNER';

interface NativeAdMobPlugin {
  initialize?: (opts: { initializeForTesting?: boolean }) => Promise<void>;
  showBanner?: (opts: {
    adId: string;
    position?: 'TOP_CENTER' | 'CENTER' | 'BOTTOM_CENTER';
    adSize?: BannerSizeOption;
    margin?: number;
    isTesting?: boolean;
  }) => Promise<void>;
  resumeBanner?: () => Promise<void>;
  hideBanner?: () => Promise<void>;
  removeBanner?: () => Promise<void>;
  prepareRewardVideoAd?: (opts: {
    adId: string;
    isTesting?: boolean;
  }) => Promise<unknown>;
  showRewardVideoAd?: () => Promise<{ type?: string; amount?: number } | void>;
  addListener?: (
    eventName: string,
    listenerFunc: (info: unknown) => void
  ) => Promise<PluginListenerHandle>;
}

interface CapacitorBridge {
  isNativePlatform?: () => boolean;
  Plugins?: { AdMob?: NativeAdMobPlugin };
  registerPlugin?: <T>(name: string) => T;
}

let cachedRegisteredAdMob: NativeAdMobPlugin | null = null;

function getNativeAdMob(): NativeAdMobPlugin | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    Capacitor?: CapacitorBridge;
    AdMob?: NativeAdMobPlugin;
  };
  if (w.Capacitor?.Plugins?.AdMob) return w.Capacitor.Plugins.AdMob;
  if (w.AdMob) return w.AdMob;
  if (
    w.Capacitor &&
    typeof w.Capacitor.registerPlugin === 'function' &&
    (typeof w.Capacitor.isNativePlatform !== 'function' || w.Capacitor.isNativePlatform())
  ) {
    if (!cachedRegisteredAdMob) {
      try {
        cachedRegisteredAdMob = w.Capacitor.registerPlugin<NativeAdMobPlugin>('AdMob');
      } catch {
        return null;
      }
    }
    return cachedRegisteredAdMob;
  }
  return null;
}

const BANNER_RETRY_DELAYS_MS = [3500, 7000, 12000, 20000, 30000];
const REWARD_RETRY_DELAYS_MS = [4000, 9000, 18000, 30000];
const REWARD_WAIT_TIMEOUT_MS = 9000;
const HIDE_BANNER_DEBOUNCE_MS = 220;

let initPromise: Promise<boolean> | null = null;
let listenersAttached = false;
let globalEventsAttached = false;

// Banner state (serialized queue + debounced hide prevents StrictMode & screen-switch flaps)
let bannerCreated = false;
let bannerVisible = false;
let bannerShouldBeVisible = false;
let bannerLoaded = false;
let bannerRetryCount = 0;
let bannerRetryTimer: number | null = null;
let bannerHideTimer: number | null = null;
let bannerQueue: Promise<void> = Promise.resolve();
let bannerHeightPx = 60;
let currentBannerSize: BannerSizeOption = 'BANNER';
const bannerHeightListeners = new Set<(h: number) => void>();
const bannerStateListeners = new Set<(loaded: boolean) => void>();

// Rewarded preloading state
let rewardedReady = false;
let rewardedLoading = false;
let rewardedLoadPromise: Promise<boolean> | null = null;
let rewardedRetryCount = 0;
let rewardedRetryTimer: number | null = null;
let showingRewarded = false;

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
  const clamped = Math.max(52, Math.min(110, Math.round(h)));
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

function attachGlobalLifecycleListeners() {
  if (globalEventsAttached || typeof window === 'undefined') return;
  globalEventsAttached = true;

  window.addEventListener('online', () => {
    if (bannerShouldBeVisible && !bannerLoaded) {
      bannerRetryCount = 0;
      clearBannerRetry();
      AdManager.forceRefreshBanner();
    }
    if (!rewardedReady) {
      rewardedRetryCount = 0;
      AdManager.preloadRewarded();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (bannerShouldBeVisible && !bannerLoaded) {
        clearBannerRetry();
        AdManager.forceRefreshBanner();
      }
      if (!rewardedReady && !rewardedLoading) {
        AdManager.preloadRewarded();
      }
    }
  });
}

function attachListeners(admob: NativeAdMobPlugin) {
  if (listenersAttached || !admob.addListener) return;
  listenersAttached = true;

  try {
    admob.addListener('bannerAdLoaded', () => {
      notifyBannerLoaded(true);
      bannerRetryCount = 0;
      clearBannerRetry();
    });

    admob.addListener('bannerAdSizeChanged', (info) => {
      const size = info as Partial<BannerSizeInfo> | null;
      if (size && typeof size.height === 'number' && size.height > 0) {
        notifyBannerHeight(size.height + 6);
        notifyBannerLoaded(true);
      }
    });

    admob.addListener('bannerAdFailedToLoad', () => {
      notifyBannerLoaded(false);
      // Alternate between BANNER (320x50) and ADAPTIVE_BANNER on retry for maximum Android fill rate
      currentBannerSize = currentBannerSize === 'BANNER' ? 'ADAPTIVE_BANNER' : 'BANNER';
      scheduleBannerRetry();
    });

    admob.addListener('onRewardedVideoAdLoaded', () => {
      rewardedReady = true;
      rewardedLoading = false;
      rewardedRetryCount = 0;
      clearRewardRetry();
    });

    admob.addListener('onRewardedVideoAdFailedToLoad', () => {
      rewardedReady = false;
      rewardedLoading = false;
      scheduleRewardedRetry();
    });

    admob.addListener('onRewardedVideoAdDismissed', () => {
      rewardedReady = false;
      showingRewarded = false;
      AdManager.preloadRewarded();
    });
  } catch {
    // Ignore listener issues if bridge only exposes subset
  }
}

async function createAndShowBanner(admob: NativeAdMobPlugin) {
  if (bannerCreated && admob.removeBanner) {
    await admob.removeBanner().catch(() => {});
    bannerCreated = false;
    bannerVisible = false;
  }
  await admob.showBanner?.({
    adId: AdManager.config.bannerAdId,
    position: 'BOTTOM_CENTER',
    adSize: currentBannerSize,
    margin: 0,
    isTesting: false,
  });
  bannerCreated = true;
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
      enqueueBannerOp(async (admob) => {
        if (!bannerShouldBeVisible) return;
        try {
          await createAndShowBanner(admob);
        } catch {
          bannerCreated = false;
          bannerVisible = false;
          currentBannerSize = currentBannerSize === 'BANNER' ? 'ADAPTIVE_BANNER' : 'BANNER';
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
  const admob = getNativeAdMob();
  if (!admob?.initialize) {
    return Promise.resolve(false);
  }
  attachListeners(admob);
  initPromise = admob
    .initialize({ initializeForTesting: false })
    .then(() => true)
    .catch(() => {
      initPromise = null;
      return false;
    });
  return initPromise;
}

function enqueueBannerOp(op: (admob: NativeAdMobPlugin) => Promise<void>) {
  bannerQueue = bannerQueue
    .then(async () => {
      const admob = getNativeAdMob();
      if (!admob) return;
      const ready = await ensureInitialized();
      if (!ready) return;
      await op(admob);
    })
    .catch(() => {});
}

export const AdManager = {
  packageName: 'com.tapawayarrows.game',
  config: {
    appId: 'ca-app-pub-9567195109385294~3420815657',
    rewardedAdId: 'ca-app-pub-9567195109385294/5310969053',
    bannerAdId: 'ca-app-pub-9567195109385294/5442317647',
  },

  isNative: () => Boolean(getNativeAdMob()?.showBanner),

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
    const admob = getNativeAdMob();
    if (!admob) return;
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
    enqueueBannerOp(async (admob) => {
      if (!bannerShouldBeVisible) return;
      try {
        if (bannerCreated && bannerLoaded && admob.resumeBanner) {
          if (!bannerVisible) {
            await admob.resumeBanner();
            bannerVisible = true;
          }
          return;
        }
        await createAndShowBanner(admob);
      } catch {
        bannerCreated = false;
        bannerVisible = false;
        currentBannerSize = currentBannerSize === 'BANNER' ? 'ADAPTIVE_BANNER' : 'BANNER';
        scheduleBannerRetry();
      }
    });
  },

  forceRefreshBanner: () => {
    clearBannerHide();
    clearBannerRetry();
    bannerShouldBeVisible = true;
    enqueueBannerOp(async (admob) => {
      if (!bannerShouldBeVisible) return;
      try {
        await createAndShowBanner(admob);
      } catch {
        bannerCreated = false;
        bannerVisible = false;
        scheduleBannerRetry();
      }
    });
  },

  hideBanner: () => {
    clearBannerHide();
    // Debounce hides so React StrictMode & quick screen switches never flicker/kill the banner
    bannerHideTimer = window.setTimeout(() => {
      bannerHideTimer = null;
      bannerShouldBeVisible = false;
      clearBannerRetry();
      enqueueBannerOp(async (admob) => {
        if (bannerShouldBeVisible) return;
        if (bannerCreated && bannerVisible && admob.hideBanner) {
          await admob.hideBanner().catch(() => {});
          bannerVisible = false;
        }
      });
    }, HIDE_BANNER_DEBOUNCE_MS);
  },

  preloadRewarded: (): Promise<boolean> => {
    const admob = getNativeAdMob();
    if (!admob?.prepareRewardVideoAd) return Promise.resolve(false);
    if (rewardedReady) return Promise.resolve(true);
    if (rewardedLoading && rewardedLoadPromise) return rewardedLoadPromise;

    clearRewardRetry();
    rewardedLoading = true;
    rewardedLoadPromise = ensureInitialized()
      .then((ready) => {
        if (!ready || !admob.prepareRewardVideoAd) {
          rewardedLoading = false;
          return false;
        }
        return admob
          .prepareRewardVideoAd({
            adId: AdManager.config.rewardedAdId,
            isTesting: false,
          })
          .then(() => {
            rewardedReady = true;
            rewardedLoading = false;
            rewardedRetryCount = 0;
            return true;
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
    const admob = getNativeAdMob();
    if (admob?.prepareRewardVideoAd && admob?.showRewardVideoAd) {
      if (showingRewarded) return;
      showingRewarded = true;

      const present = () => {
        let earned = false;
        rewardedReady = false;
        admob
          .showRewardVideoAd!()
          .then(() => {
            earned = true;
            onReward();
          })
          .catch(() => {
            if (!earned) onUnavailable?.();
          })
          .finally(() => {
            showingRewarded = false;
            onComplete();
            AdManager.preloadRewarded();
          });
      };

      if (rewardedReady) {
        present();
        return;
      }

      dispatchAdLoading(true);
      const timeout = new Promise<boolean>((resolve) => {
        window.setTimeout(() => resolve(false), REWARD_WAIT_TIMEOUT_MS);
      });
      Promise.race([AdManager.preloadRewarded(), timeout])
        .then((loaded) => {
          dispatchAdLoading(false);
          if (loaded) {
            present();
          } else {
            showingRewarded = false;
            onUnavailable?.();
            onComplete();
            scheduleRewardedRetry();
          }
        })
        .catch(() => {
          dispatchAdLoading(false);
          showingRewarded = false;
          onUnavailable?.();
          onComplete();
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
