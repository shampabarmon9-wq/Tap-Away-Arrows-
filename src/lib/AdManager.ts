export interface BannerSizeInfo {
  width: number;
  height: number;
}

interface PluginListenerHandle {
  remove: () => Promise<void>;
}

interface NativeAdMobPlugin {
  initialize?: (opts: {
    initializeForTesting?: boolean;
  }) => Promise<void>;
  showBanner?: (opts: {
    adId: string;
    position?: 'TOP_CENTER' | 'CENTER' | 'BOTTOM_CENTER';
    adSize?: 'BANNER' | 'ADAPTIVE_BANNER';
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

function getNativeAdMob(): NativeAdMobPlugin | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    Capacitor?: { Plugins?: { AdMob?: NativeAdMobPlugin } };
    AdMob?: NativeAdMobPlugin;
  };
  return w.Capacitor?.Plugins?.AdMob || w.AdMob || null;
}

export type RewardedCallbacks = {
  onReward: () => void;
  onComplete: () => void;
  onUnavailable?: () => void;
};

const BANNER_RETRY_DELAYS_MS = [4000, 8000, 15000, 30000];
const REWARD_RETRY_DELAYS_MS = [4000, 10000, 20000, 35000];
const REWARD_WAIT_TIMEOUT_MS = 9000;

let initPromise: Promise<boolean> | null = null;
let listenersAttached = false;

// Banner state (serialized queue prevents Home <-> Gameplay hide/show races)
let bannerCreated = false;
let bannerVisible = false;
let bannerShouldBeVisible = false;
let bannerLoaded = false;
let bannerRetryCount = 0;
let bannerRetryTimer: number | null = null;
let bannerQueue: Promise<void> = Promise.resolve();
let bannerHeightPx = 62;
const bannerHeightListeners = new Set<(h: number) => void>();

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

function clearRewardRetry() {
  if (rewardedRetryTimer !== null) {
    window.clearTimeout(rewardedRetryTimer);
    rewardedRetryTimer = null;
  }
}

function notifyBannerHeight(h: number) {
  const clamped = Math.max(50, Math.min(110, Math.round(h)));
  if (clamped === bannerHeightPx) return;
  bannerHeightPx = clamped;
  bannerHeightListeners.forEach((cb) => cb(clamped));
}

function dispatchAdLoading(loading: boolean) {
  window.dispatchEvent(new CustomEvent('adLoading', { detail: { loading } }));
}

function attachListeners(admob: NativeAdMobPlugin) {
  if (listenersAttached || !admob.addListener) return;
  listenersAttached = true;

  try {
    admob.addListener('bannerAdLoaded', () => {
      bannerLoaded = true;
      bannerRetryCount = 0;
      clearBannerRetry();
    });

    admob.addListener('bannerAdSizeChanged', (info) => {
      const size = info as Partial<BannerSizeInfo> | null;
      if (size && typeof size.height === 'number' && size.height > 0) {
        notifyBannerHeight(size.height + 6);
      }
    });

    admob.addListener('bannerAdFailedToLoad', () => {
      bannerLoaded = false;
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
      // Immediately start fetching the next rewarded ad in the background
      AdManager.preloadRewarded();
    });
  } catch {
    // Ignore listener registration issues on partial plugin mocks
  }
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
          if (bannerCreated && admob.removeBanner) {
            await admob.removeBanner().catch(() => {});
            bannerCreated = false;
            bannerVisible = false;
          }
          await admob.showBanner?.({
            adId: AdManager.config.bannerAdId,
            position: 'BOTTOM_CENTER',
            adSize: 'ADAPTIVE_BANNER',
            margin: 0,
            isTesting: false,
          });
          bannerCreated = true;
          bannerVisible = true;
        } catch {
          bannerCreated = false;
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

  subscribeBannerHeight: (listener: (h: number) => void) => {
    bannerHeightListeners.add(listener);
    listener(bannerHeightPx);
    return () => {
      bannerHeightListeners.delete(listener);
    };
  },

  init: () => {
    const admob = getNativeAdMob();
    if (!admob) return;
    ensureInitialized().then((ready) => {
      if (!ready) return;
      // Preload first rewarded ad immediately so Claim Reward opens with zero lag
      AdManager.preloadRewarded();
      if (bannerShouldBeVisible) {
        AdManager.showBanner();
      }
    });
  },

  showBanner: () => {
    bannerShouldBeVisible = true;
    enqueueBannerOp(async (admob) => {
      if (!bannerShouldBeVisible) return;
      try {
        if (bannerCreated && admob.resumeBanner) {
          if (!bannerVisible) {
            await admob.resumeBanner();
            bannerVisible = true;
          }
          if (!bannerLoaded) {
            scheduleBannerRetry();
          }
          return;
        }
        if (admob.showBanner) {
          await admob.showBanner({
            adId: AdManager.config.bannerAdId,
            position: 'BOTTOM_CENTER',
            adSize: 'ADAPTIVE_BANNER',
            margin: 0,
            isTesting: false,
          });
          bannerCreated = true;
          bannerVisible = true;
        }
      } catch {
        bannerCreated = false;
        bannerVisible = false;
        scheduleBannerRetry();
      }
    });
  },

  hideBanner: () => {
    bannerShouldBeVisible = false;
    clearBannerRetry();
    enqueueBannerOp(async (admob) => {
      if (bannerShouldBeVisible) return;
      if (bannerCreated && bannerVisible && admob.hideBanner) {
        await admob.hideBanner().catch(() => {});
        bannerVisible = false;
      }
    });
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
    // Only Rewarded and Banner unit IDs are configured; keep rewarded warm instead.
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
          .then((result) => {
            // In @capacitor-community/admob@6, resolving indicates ad completed & reward granted
            if (result !== undefined || !earned) {
              earned = true;
              onReward();
            }
          })
          .catch(() => {
            if (!earned) onUnavailable?.();
          })
          .finally(() => {
            showingRewarded = false;
            onComplete();
            // Always preload the next rewarded ad right away
            AdManager.preloadRewarded();
          });
      };

      if (rewardedReady) {
        // Instant open — zero loading lag!
        present();
        return;
      }

      // Not ready yet: show lightweight loading indicator and wait with a safe timeout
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
