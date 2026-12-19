import React, { useEffect, useState } from 'react';
import { AdManager } from '../lib/AdManager';

export const BannerAd: React.FC = React.memo(() => {
  const [height, setHeight] = useState<number>(() => AdManager.getBannerHeight());
  const [nativeLoaded, setNativeLoaded] = useState<boolean>(() => AdManager.isBannerLoaded());
  const isNative = AdManager.isNative();

  useEffect(() => {
    const unsubHeight = AdManager.subscribeBannerHeight(setHeight);
    const unsubLoaded = AdManager.subscribeBannerLoaded(setNativeLoaded);
    AdManager.showBanner();
    return () => {
      unsubHeight();
      unsubLoaded();
      AdManager.hideBanner();
    };
  }, []);

  return (
    <div
      className="w-full shrink-0 bg-white border-t border-slate-200/90 flex items-center justify-center px-3 pb-[env(safe-area-inset-bottom)]"
      style={{ minHeight: `${height}px` }}
      data-unity-game-id={AdManager.config.appId}
      data-unity-banner-id={AdManager.config.bannerAdId}
      aria-label="Advertisement banner"
    >
      {/* Keep a clean banner slot visible until the native Unity Ads banner paints directly on top */}
      {(!isNative || !nativeLoaded) && (
        <div className="w-full max-w-[360px] h-[50px] my-1 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between px-3 gap-2.5 overflow-hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-slate-900 text-amber-400 flex items-center justify-center text-[10px] font-extrabold shrink-0">
              AD
            </div>
            <div className="min-w-0 leading-tight">
              <div className="text-[11px] font-bold text-slate-800 truncate">
                Advertisement
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                Sponsored
              </div>
            </div>
          </div>
          <span className="px-2 py-0.5 rounded-md bg-slate-200/70 text-slate-600 text-[10px] font-bold shrink-0">
            Ad
          </span>
        </div>
      )}
    </div>
  );
});
