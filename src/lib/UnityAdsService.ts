interface PluginListenerHandle {
  remove: () => Promise<void>;
}

interface NativeUnityAdsPlugin {
  initialize?: (opts: { gameId: string; testMode?: boolean }) => Promise<{ initialized?: boolean; testMode?: boolean }>;
  showBanner?: (opts: {
    placementId: string;
    width?: number;
    height?: number;
  }) => Promise<{ requested?: boolean; queued?: boolean; loading?: boolean; height?: number }>;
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

export type AdBusyState = 'idle' | 'loading' | 'showing';

export const UNITY_ADS_CONFIG = {
  gameId: '800544190',
  rewardedPlacementId: 'BP_Rewarded_Android',
  bannerPlacementId: 'BP_Banner_Android',
  bannerWidth: 320,
  bannerHeight: 50,
} as const;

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

const INIT_RETRY_DELAYS_MS = [5000, 10000, 20000, 30000];
const BANNER_RETRY_DELAYS_MS = [15000, 30000, 45000, 60000];
const REWARD_RETRY_DELAYS_MS = [10000, 20000, 35000, 60000];
const REWARD_WAIT_TIMEOUT_MS = 18000;
const HIDE_BANNER_DEBOUNCE_MS = 180;

let initPromise: Promise<boolean> | null = null;
let initRetryCount = 0;
let initRetryTimer: number | null = null;
let listenersAttached = false;
let globalEventsAttached = false;

// Banner state (Home screen only)
let bannerShouldBeVisible = false;
let bannerLoaded = false;
let bannerHeightPx: number = UNITY_ADS_CONFIG.bannerHeight;
let bannerRetryCount = 0;
let bannerRetryTimer: number | null = null;
let bannerHideTimer: number | null = null;
let bannerQueue: Promise<void> = Promise.resolve();
const bannerHeightListeners = new Set<(h: number) => void>();
const bannerStateListeners = new Set<(loaded: boolean) => void>();

// Rewarded state (strict validation + anti-duplicate guard)
let rewardedReady = false;
let rewardedLoading = false;
let rewardedLoadPromise: Promise<boolean> | null = null;
let rewardedRetryCount = 0;
let rewardedRetryTimer: number | null = null;
let adBusyState: AdBusyState = 'idle';
let activeRewardRequestId = 0;
const claimedRequestIds = new Set<number>();
const adBusyListeners = new Set<(state: AdBusyState) => void>();

function setAdBusyState(next: AdBusyState) {
  if (adBusyState === next) return;
  adBusyState = next;
  adBusyListeners.forEach((cb) => cb(next));
}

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
  const clamped = Math.max(50, Math.min(96, Math.round(h)));
  if (clamped === bannerHeightPx) return;
  bannerHeightPx = clamped;
  bannerHeightListeners.forEach((cb) => cb(clamped));
}

function notifyBannerLoaded(loaded: boolean) {
  if (loaded === bannerLoaded) return;
  bannerLoaded = loaded;
  bannerStateListeners.forEach((cb) => cb(loaded));
}

function scheduleInitRetry() {
  if (initRetryTimer !== null) return;
  const delay = INIT_RETRY_DELAYS_MS[Math.min(initRetryCount, INIT_RETRY_DELAYS_MS.length - 1)];
  initRetryCount += 1;
  initRetryTimer = window.setTimeout(() => {
    initRetryTimer = null;
    ensureInitialized().then((ready) => {
      if (!ready) return;
      UnityAdsService.preloadRewarded();
      if (bannerShouldBeVisible && !bannerLoaded) {
        UnityAdsService.showHomeBanner();
      }
    });
  }, delay);
}

function scheduleBannerRetry() {
  if (!bannerShouldBeVisible || bannerRetryTimer !== null) return;
  const delay = BANNER_RETRY_DELAYS_MS[Math.min(bannerRetryCount, BANNER_RETRY_DELAYS_MS.length - 1)];
  bannerRetryCount += 1;
  bannerRetryTimer = window.setTimeout(() => {
    bannerRetryTimer = null;
    if (bannerShouldBeVisible && !bannerLoaded) {
      enqueueBannerOp(async (unity) => {
        if (!bannerShouldBeVisible) return;
        try {
          await requestShowBanner(unity);
        } catch {
          scheduleBannerRetry();
        }
      });
    }
  }, delay);
}

function scheduleRewardedRetry() {
  if (rewardedRetryTimer !== null || rewardedReady) return;
  const delay = REWARD_RETRY_DELAYS_MS[Math.min(rewardedRetryCount, REWARD_RETRY_DELAYS_MS.length - 1)];
  rewardedRetryCount += 1;
  rewardedRetryTimer = window.setTimeout(() => {
    rewardedRetryTimer = null;
    UnityAdsService.preloadRewarded();
  }, delay);
}

async function requestShowBanner(unity: NativeUnityAdsPlugin) {
  await unity.showBanner?.({
    placementId: UNITY_ADS_CONFIG.bannerPlacementId,
    width: UNITY_ADS_CONFIG.bannerWidth,
    height: UNITY_ADS_CONFIG.bannerHeight,
  });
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
        UnityAdsService.showHomeBanner();
      }
      if (!rewardedReady && !rewardedLoading) {
        UnityAdsService.preloadRewarded();
      }
    });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      ensureInitialized().then((ready) => {
        if (!ready) return;
        if (bannerShouldBeVisible && !bannerLoaded) {
          clearBannerRetry();
          UnityAdsService.showHomeBanner();
        }
        if (!rewardedReady && !rewardedLoading) {
          UnityAdsService.preloadRewarded();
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
      UnityAdsService.preloadRewarded();
      if (bannerShouldBeVisible && !bannerLoaded) {
        UnityAdsService.showHomeBanner();
      }
    });

    unity.addListener('unityInitFailed', () => {
      initPromise = null;
      scheduleInitRetry();
    });

    unity.addListener('bannerLoaded', (info) => {
      const data = info as { height?: number } | null;
      if (data && typeof data.height === 'number' && data.height > 0) {
        notifyBannerHeight(data.height);
      }
      notifyBannerLoaded(true);
      bannerRetryCount = 0;
      clearBannerRetry();
    });

    unity.addListener('bannerShown', (info) => {
      const data = info as { height?: number } | null;
      if (data && typeof data.height === 'number' && data.height > 0) {
        notifyBannerHeight(data.height);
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

    unity.addListener('rewardedOpened', () => {
      setAdBusyState('showing');
    });

    unity.addListener('rewardedDismissed', () => {
      rewardedReady = false;
      setAdBusyState('idle');
      UnityAdsService.preloadRewarded();
    });
  } catch {
    // Ignore listener attachment errors on restricted environments
  }
}

function ensureInitialized(): Promise<boolean> {
  if (initPromise) return initPromise;
  const unity = getNativeUnityAds();
  if (!unity?.initialize) {
    return Promise.resolve(false);
  }
  attachListeners(unity);
  // Omit testMode so native Android automatically enables testMode on debug APKs and live mode on release APKs
  initPromise = unity
    .initialize({
      gameId: UNITY_ADS_CONFIG.gameId,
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

export interface RewardedHintCallbacks {
  onReward: () => void;
  onUnavailable?: (message: string) => void;
  onSkipped?: () => void;
}

export const UnityAdsService = {
  config: UNITY_ADS_CONFIG,

  isNative: () => isCapacitorNative(),

  getBannerHeight: () => bannerHeightPx,

  isBannerLoaded: () => bannerLoaded,

  getAdBusyState: () => adBusyState,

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

  subscribeAdBusy: (listener: (state: AdBusyState) => void) => {
    adBusyListeners.add(listener);
    listener(adBusyState);
    return () => {
      adBusyListeners.delete(listener);
    };
  },

  init: () => {
    attachGlobalLifecycleListeners();
    const unity = getNativeUnityAds();
    if (!unity) return;
    ensureInitialized().then((ready) => {
      if (!ready) return;
      UnityAdsService.preloadRewarded();
      if (bannerShouldBeVisible && !bannerLoaded) {
        UnityAdsService.showHomeBanner();
      }
    });
  },

  showHomeBanner: () => {
    clearBannerHide();
    bannerShouldBeVisible = true;
    enqueueBannerOp(async (unity) => {
      if (!bannerShouldBeVisible) return;
      try {
        await requestShowBanner(unity);
      } catch {
        scheduleBannerRetry();
      }
    });
  },

  hideHomeBanner: () => {
    clearBannerHide();
    bannerHideTimer = window.setTimeout(() => {
      bannerHideTimer = null;
      bannerShouldBeVisible = false;
      clearBannerRetry();
      enqueueBannerOp(async (unity) => {
        if (bannerShouldBeVisible) return;
        await unity.hideBanner?.().catch(() => {});
      });
    }, HIDE_BANNER_DEBOUNCE_MS);
  },

  destroyBanner: () => {
    clearBannerHide();
    clearBannerRetry();
    bannerShouldBeVisible = false;
    notifyBannerLoaded(false);
    enqueueBannerOp(async (unity) => {
      await unity.removeBanner?.().catch(() => {});
    });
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
          .loadRewarded({ placementId: UNITY_ADS_CONFIG.rewardedPlacementId })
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

  watchRewardedAdForHint: ({ onReward, onUnavailable, onSkipped }: RewardedHintCallbacks) => {
    if (adBusyState !== 'idle') {
      return;
    }

    const unity = getNativeUnityAds();
    if (!unity?.showRewarded) {
      // No fake ads in web preview
      onUnavailable?.('Rewarded ads are available in the Android app.');
      return;
    }

    const requestId = ++activeRewardRequestId;
    setAdBusyState('loading');

    let timedOut = false;
    const timeoutTimer = window.setTimeout(() => {
      timedOut = true;
      setAdBusyState('idle');
      onUnavailable?.('Ad is unavailable right now. Please try again shortly.');
      scheduleRewardedRetry();
    }, REWARD_WAIT_TIMEOUT_MS);

    ensureInitialized()
      .then((ready) => {
        if (timedOut) return null;
        if (!ready || !unity.showRewarded) {
          return { rewarded: false, state: 'INIT_FAILED' };
        }
        rewardedReady = false;
        return unity
          .showRewarded({ placementId: UNITY_ADS_CONFIG.rewardedPlacementId })
          .catch(() => ({ rewarded: false, state: 'LOAD_OR_SHOW_FAILED' }));
      })
      .then((res) => {
        window.clearTimeout(timeoutTimer);
        if (timedOut || !res) return;

        // Strict reward validation: grant exactly once ONLY when COMPLETED callback fired
        if (res.rewarded === true && res.state === 'COMPLETED') {
          if (!claimedRequestIds.has(requestId)) {
            claimedRequestIds.add(requestId);
            onReward();
          }
        } else if (res.state === 'SKIPPED') {
          onSkipped?.();
        } else {
          onUnavailable?.('Ad is unavailable right now. Please try again shortly.');
          scheduleRewardedRetry();
        }
      })
      .catch(() => {
        window.clearTimeout(timeoutTimer);
        if (!timedOut) {
          onUnavailable?.('Ad is unavailable right now. Please try again shortly.');
          scheduleRewardedRetry();
        }
      })
      .finally(() => {
        if (!timedOut) {
          setAdBusyState('idle');
        }
        UnityAdsService.preloadRewarded();
      });
  },
};
