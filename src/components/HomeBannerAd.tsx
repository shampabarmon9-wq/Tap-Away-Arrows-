import React, { useEffect, useState } from 'react';
import { UnityAdsService } from '../lib/UnityAdsService';

/**
 * Fixed bottom Unity Banner Ad (BP_Banner_Android) displayed on both Home Screen
 * and Gameplay Screen (directly below the Hint / Scale / Reset buttons).
 *
 * On real Android APK builds: reserves exact bottom height only when the official
 * native Unity BannerView has actually loaded — zero fake ads.
 * On non-native web previews: shows a subtle layout slot confirming exact placement.
 */
export const HomeBannerAd: React.FC = React.memo(() => {
  const [height, setHeight] = useState<number>(() => UnityAdsService.getBannerHeight());
  const [loaded, setLoaded] = useState<boolean>(() => UnityAdsService.isBannerLoaded());
  const isNative = UnityAdsService.isNative();

  useEffect(() => {
    const unsubHeight = UnityAdsService.subscribeBannerHeight(setHeight);
    const unsubLoaded = UnityAdsService.subscribeBannerLoaded(setLoaded);
    UnityAdsService.showHomeBanner();
    return () => {
      unsubHeight();
      unsubLoaded();
      UnityAdsService.hideHomeBanner();
    };
  }, []);

  if (isNative && !loaded) {
    return null;
  }

  return (
    <footer
      className="w-full shrink-0 bg-white border-t border-slate-200/90 flex items-center justify-center px-3 pb-[env(safe-area-inset-bottom)]"
      style={{ minHeight: `${height}px` }}
      aria-label="Unity Banner Ad area"
    >
      {!isNative && (
        <div className="w-full max-w-[320px] h-[50px] my-1 rounded-lg bg-slate-50 border border-dashed border-slate-300 flex items-center justify-center text-[11px] font-semibold text-slate-500 tracking-wide">
          Unity Banner Ad · {UnityAdsService.config.bannerPlacementId}
        </div>
      )}
    </footer>
  );
});
