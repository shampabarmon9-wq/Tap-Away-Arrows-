interface NativeAdMobPlugin {
  initialize?: (opts: { requestTrackingAuthorization?: boolean; initializeForTesting?: boolean }) => Promise<void>;
  showBanner?: (opts: { adId: string; position?: string; adSize?: string; margin?: number; isTesting?: boolean }) => Promise<void>;
  hideBanner?: () => Promise<void>;
  prepareRewardVideoAd?: (opts: { adId: string; isTesting?: boolean }) => Promise<void>;
  showRewardVideoAd?: () => Promise<{ type?: string; amount?: number } | void>;
}

function getNativeAdMob(): NativeAdMobPlugin | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    Capacitor?: { Plugins?: { AdMob?: NativeAdMobPlugin } };
    AdMob?: NativeAdMobPlugin;
  };
  return w.Capacitor?.Plugins?.AdMob || w.AdMob || null;
}

export const AdManager = {
  packageName: 'com.tapawayarrows.game',
  config: {
    appId: 'ca-app-pub-9567195109385294~3420815657',
    rewardedAdId: 'ca-app-pub-9567195109385294/5310969053',
    bannerAdId: 'ca-app-pub-9567195109385294/5442317647',
  },
  init: () => {
    const admob = getNativeAdMob();
    if (admob?.initialize) {
      admob.initialize({ initializeForTesting: false }).catch(() => {});
    }
  },
  showBanner: () => {
    const admob = getNativeAdMob();
    if (admob?.showBanner) {
      admob
        .showBanner({
          adId: AdManager.config.bannerAdId,
          position: 'BOTTOM_CENTER',
          adSize: 'ADAPTIVE_BANNER',
          margin: 0,
          isTesting: false,
        })
        .catch(() => {});
    }
  },
  hideBanner: () => {
    const admob = getNativeAdMob();
    if (admob?.hideBanner) {
      admob.hideBanner().catch(() => {});
    }
  },
  showInterstitial: (onComplete: () => void) => {
    // Only Rewarded and Banner unit IDs are configured; continue seamlessly.
    onComplete();
  },
  showRewarded: (onReward: () => void, onComplete: () => void) => {
    const admob = getNativeAdMob();
    if (admob?.prepareRewardVideoAd && admob?.showRewardVideoAd) {
      admob
        .prepareRewardVideoAd({
          adId: AdManager.config.rewardedAdId,
          isTesting: false,
        })
        .then(() => admob.showRewardVideoAd!())
        .then(() => {
          onReward();
          onComplete();
        })
        .catch(() => {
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
