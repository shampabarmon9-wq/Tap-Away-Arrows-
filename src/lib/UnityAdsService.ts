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
  loadInterstitial?: (opts: { placementId: string }) => Promise<{ loaded?: boolean; placementId?: string }>;
  showInterstitial?: (opts: { placementId: string }) => Promise<{ shown?: boolean; state?: string }>;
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
  interstitialPlacementId: 'BP_Interstitial_Android',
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

function extractErrorCode(err: unknown): string {
  if (!err) return '';
  if (typeof err === 'string') return err.split(':')[0].trim().slice(0, 32);
  const e = err as { code?: string; message?: string };
  if (e.code && typeof e.code === 'string') return e.code.slice(0, 32);
  if (e.message && typeof e.message === 'string') return e.message.split(':')[0].trim().slice(0, 32);
  return '';
}

const INIT_RETRY_DELAYS_MS = [4000, 8000, 16000, 30000];
const BANNER_RETRY_DELAYS_MS = [15000, 30000, 45000, 60000];
const REWARD_RETRY_DELAYS_MS = [10000, 20000, 35000, 60000];
const INTERSTITIAL_RETRY_DELAYS_MS = [12000, 24000, 40000, 60000];
const AD_WAIT_TIMEOUT_MS = 18000;
const HIDE_BANNER_DEBOUNCE_MS = 180;

let initPromise: Promise<boolean> | null = null;
let initRetryCount = 0;
let initRetryTimer: number | null = null;
let listenersAttached = false;
let globalEventsAttached = false;
let lastInitErrorCode = '';

// Banner state (Home & Gameplay)
let bannerShouldBeVisible = false;
let bannerLoaded = false;
let bannerHeightPx: number = UNITY_ADS_CONFIG.bannerHeight;
let bannerRetryCount = 0;
let bannerRetryTimer: number | null = null;
let bannerHideTimer: number | null = null;
let bannerQueue: Promise<void> = Promise.resolve();
const bannerHeightListeners = new Set<(h: number) => void>();
const bannerStateListeners = new Set<(loaded: boolean) => void>();

// Rewarded state
let rewardedReady = false;
let rewardedLoading = false;
let rewardedLoadPromise: Promise<boolean> | null = null;
let rewardedRetryCount = 0;
let rewardedRetryTimer: number | null = null;

// Interstitial state
let interstitialReady = false;
let interstitialLoading = false;
let interstitialLoadPromise: Promise<boolean> | null = null;
let interstitialRetryCount = 0;
let interstitialRetryTimer: number | null = null;

// Shared busy/dedup state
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

function clearInterstitialRetry() {
  if (interstitialRetryTimer !== null) {
    window.clearTimeout(interstitialRetryTimer);
    interstitialRetryTimer = null;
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
      UnityAdsService.preloadInterstitial();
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

function scheduleInterstitialRetry() {
  if (interstitialRetryTimer !== null || interstitialReady) return;
  const delay =
    INTERSTITIAL_RETRY_DELAYS_MS[
      Math.min(interstitialRetryCount, INTERSTITIAL_RETRY_DELAYS_MS.length - 1)
    ];
  interstitialRetryCount += 1;
  interstitialRetryTimer = window.setTimeout(() => {
    interstitialRetryTimer = null;
    UnityAdsService.preloadInterstitial();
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
    interstitialRetryCount = 0;
    clearInitRetry();
    clearBannerRetry();
    clearRewardRetry();
    clearInterstitialRetry();
    ensureInitialized().then((ready) => {
      if (!ready) return;
      if (bannerShouldBeVisible && !bannerLoaded) {
        UnityAdsService.showHomeBanner();
      }
      if (!rewardedReady && !rewardedLoading) {
        UnityAdsService.preloadRewarded();
      }
      if (!interstitialReady && !interstitialLoading) {
        UnityAdsService.preloadInterstitial();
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
        if (!interstitialReady && !interstitialLoading) {
          UnityAdsService.preloadInterstitial();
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
      lastInitErrorCode = '';
      clearInitRetry();
      UnityAdsService.preloadRewarded();
      UnityAdsService.preloadInterstitial();
      if (bannerShouldBeVisible && !bannerLoaded) {
        UnityAdsService.showHomeBanner();
      }
    });

    unity.addListener('unityInitFailed', (info) => {
      lastInitErrorCode = extractErrorCode(info);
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

    unity.addListener('interstitialLoaded', () => {
      interstitialReady = true;
      interstitialLoading = false;
      interstitialRetryCount = 0;
      clearInterstitialRetry();
    });

    unity.addListener('interstitialFailedToLoad', () => {
      interstitialReady = false;
      interstitialLoading = false;
      scheduleInterstitialRetry();
    });

    unity.addListener('interstitialOpened', () => {
      setAdBusyState('showing');
    });

    unity.addListener('interstitialDismissed', () => {
      interstitialReady = false;
      setAdBusyState('idle');
      UnityAdsService.preloadInterstitial();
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
  initPromise = unity
    .initialize({
      gameId: UNITY_ADS_CONFIG.gameId,
    })
    .then(() => {
      initRetryCount = 0;
      lastInitErrorCode = '';
      clearInitRetry();
      return true;
    })
    .catch((err) => {
      lastInitErrorCode = extractErrorCode(err);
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

export interface RewardedCallbacks {
  onReward: () => void;
  onUnavailable?: (message: string) => void;
  onSkipped?: () => void;
}

function formatUnavailableMessage(code?: string): string {
  if (!code) {
    return 'Ad unavailable right now. Please try again shortly.';
  }
  return `Ad unavailable (${code}). Please check internet or try again.`;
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
      UnityAdsService.preloadInterstitial();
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

  preloadInterstitial: (): Promise<boolean> => {
    const unity = getNativeUnityAds();
    if (!unity?.loadInterstitial) return Promise.resolve(false);
    if (interstitialReady) return Promise.resolve(true);
    if (interstitialLoading && interstitialLoadPromise) return interstitialLoadPromise;

    clearInterstitialRetry();
    interstitialLoading = true;
    interstitialLoadPromise = ensureInitialized()
      .then((ready) => {
        if (!ready || !unity.loadInterstitial) {
          interstitialLoading = false;
          scheduleInterstitialRetry();
          return false;
        }
        return unity
          .loadInterstitial({ placementId: UNITY_ADS_CONFIG.interstitialPlacementId })
          .then((res) => {
            const ok = Boolean(res?.loaded);
            interstitialReady = ok;
            interstitialLoading = false;
            if (ok) {
              interstitialRetryCount = 0;
            } else {
              scheduleInterstitialRetry();
            }
            return ok;
          })
          .catch(() => {
            interstitialReady = false;
            interstitialLoading = false;
            scheduleInterstitialRetry();
            return false;
          });
      })
      .finally(() => {
        interstitialLoadPromise = null;
      });

    return interstitialLoadPromise;
  },

  showInterstitial: (onComplete: () => void) => {
    const unity = getNativeUnityAds();
    if (!unity?.showInterstitial || adBusyState !== 'idle') {
      onComplete();
      return;
    }

    setAdBusyState('loading');
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeoutTimer);
      setAdBusyState('idle');
      UnityAdsService.preloadInterstitial();
      onComplete();
    };

    const timeoutTimer = window.setTimeout(finish, AD_WAIT_TIMEOUT_MS);

    ensureInitialized()
      .then((ready) => {
        if (finished) return;
        if (!ready || !unity.showInterstitial) {
          finish();
          return;
        }
        interstitialReady = false;
        return unity
          .showInterstitial({ placementId: UNITY_ADS_CONFIG.interstitialPlacementId })
          .then(finish)
          .catch(finish);
      })
      .catch(finish);
  },

  watchRewardedAd: ({ onReward, onUnavailable, onSkipped }: RewardedCallbacks) => {
    if (adBusyState !== 'idle') {
      return;
    }

    const unity = getNativeUnityAds();
    if (!unity?.showRewarded) {
      onUnavailable?.('Rewarded ads are available in the Android app.');
      return;
    }

    const requestId = ++activeRewardRequestId;
    setAdBusyState('loading');

    let timedOut = false;
    let lastCode = '';
    const timeoutTimer = window.setTimeout(() => {
      timedOut = true;
      setAdBusyState('idle');
      onUnavailable?.(formatUnavailableMessage('TIMEOUT'));
      scheduleRewardedRetry();
    }, AD_WAIT_TIMEOUT_MS);

    ensureInitialized()
      .then((ready) => {
        if (timedOut) return null;
        if (!ready || !unity.showRewarded) {
          lastCode = lastInitErrorCode || 'NOT_INITIALIZED';
          return { rewarded: false, state: 'INIT_FAILED' };
        }
        rewardedReady = false;
        return unity
          .showRewarded({ placementId: UNITY_ADS_CONFIG.rewardedPlacementId })
          .catch((err) => {
            lastCode = extractErrorCode(err);
            return { rewarded: false, state: 'LOAD_OR_SHOW_FAILED' };
          });
      })
      .then((res) => {
        window.clearTimeout(timeoutTimer);
        if (timedOut || !res) return;

        if (res.rewarded === true && res.state === 'COMPLETED') {
          if (!claimedRequestIds.has(requestId)) {
            claimedRequestIds.add(requestId);
            onReward();
          }
        } else if (res.state === 'SKIPPED') {
          onSkipped?.();
        } else {
          onUnavailable?.(formatUnavailableMessage(lastCode));
          scheduleRewardedRetry();
        }
      })
      .catch((err) => {
        window.clearTimeout(timeoutTimer);
        if (!timedOut) {
          onUnavailable?.(formatUnavailableMessage(extractErrorCode(err)));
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

  watchRewardedAdForHint: (callbacks: RewardedCallbacks) => {
    UnityAdsService.watchRewardedAd(callbacks);
  },
};
