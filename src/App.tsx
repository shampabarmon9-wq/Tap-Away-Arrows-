import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { SaveData, LevelData } from './types';
import { getTodayKey, loadData, resetData, saveData } from './lib/Storage';
import { audio } from './lib/Audio';
import { AdBusyState, UnityAdsService } from './lib/UnityAdsService';
import { generateLevel, getLevelMeta } from './lib/LevelGenerator';
import { ArrowBoard, RESTART_COST } from './components/ArrowBoard';
import { ShopScreen } from './components/ShopScreen';
import { DailyLoginModal, DailyRewardItem, getDailyLoginStatus } from './components/DailyLoginModal';
import { DailySpinModal, SpinPrize } from './components/DailySpinModal';
import { HomeBannerAd } from './components/HomeBannerAd';
import { CoinIcon } from './components/CoinIcon';
import {
  Play,
  Settings,
  Star,
  Heart,
  ArrowLeft,
  Trophy,
  Calendar,
  Trash2,
  Palette,
  Lightbulb,
} from 'lucide-react';

type Screen = 'splash' | 'home' | 'settings' | 'gameplay' | 'shop';

const FREE_SPIN_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export default function App() {
  const [screen, setScreen] = useState<Screen>('splash');
  const [save, setSave] = useState<SaveData | null>(null);

  const [currentLevelData, setCurrentLevelData] = useState<LevelData | null>(null);
  const [isDaily, setIsDaily] = useState(false);
  const [lives, setLives] = useState(3);
  const [showWinModal, setShowWinModal] = useState(false);
  const [showLoseModal, setShowLoseModal] = useState(false);
  const [showDailyLogin, setShowDailyLogin] = useState(false);
  const [showDailySpin, setShowDailySpin] = useState(false);
  const [showHintAdModal, setShowHintAdModal] = useState(false);
  const [adBusyState, setAdBusyState] = useState<AdBusyState>('idle');
  const [confirmReset, setConfirmReset] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const prewarmedRef = useRef<{ level: number; data: LevelData } | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2200);
  }, []);

  useEffect(() => {
    const data = loadData();
    setSave(data);
    audio.init(data.settings.sound);
    UnityAdsService.init();
    const unsubAdBusy = UnityAdsService.subscribeAdBusy(setAdBusyState);

    const timer = window.setTimeout(() => {
      setScreen('home');
    }, 600);

    const warmAudio = () => {
      audio.unlock();
      window.removeEventListener('pointerdown', warmAudio);
    };
    window.addEventListener('pointerdown', warmAudio, { passive: true });

    return () => {
      unsubAdBusy();
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', warmAudio);
    };
  }, []);

  const updateSave = useCallback((updates: Partial<SaveData>) => {
    setSave((prev) => {
      if (!prev) return prev;
      const newData = { ...prev, ...updates };
      saveData(newData);
      return newData;
    });
  }, []);

  // Pre-generate the player's current level in the background so tapping Play is instant (0ms)
  useEffect(() => {
    if (!save || screen !== 'home') return;
    const targetLevel = save.currentLevel;
    if (prewarmedRef.current?.level === targetLevel) return;
    const tid = window.setTimeout(() => {
      if (prewarmedRef.current?.level !== targetLevel) {
        prewarmedRef.current = {
          level: targetLevel,
          data: generateLevel(targetLevel, false),
        };
      }
    }, 120);
    return () => window.clearTimeout(tid);
  }, [save, screen]);

  const startLevel = useCallback((level: number, daily: boolean = false) => {
    audio.unlock();
    audio.playTap();
    setIsDaily(daily);
    const cached = !daily && prewarmedRef.current?.level === level ? prewarmedRef.current.data : null;
    const data = cached ?? generateLevel(level, daily);
    if (!daily) {
      prewarmedRef.current = null;
    }
    setCurrentLevelData(data);
    setLives(3);
    setShowWinModal(false);
    setShowLoseModal(false);
    setScreen('gameplay');
  }, []);

  const handleWin = useCallback(() => {
    audio.playWin();
    setShowWinModal(true);
  }, []);

  const finishWinAndAdvance = useCallback(
    (multiplier: 1 | 2) => {
      if (!save || !currentLevelData) return;
      const baseReward = currentLevelData.rewardCoins;
      const earned = baseReward * multiplier;
      const today = getTodayKey();
      const nextLevel = save.currentLevel + 1;

      audio.playCoin();
      updateSave({
        coins: save.coins + earned,
        currentLevel: isDaily ? save.currentLevel : nextLevel,
        unlockedLevels: isDaily ? save.unlockedLevels : Math.max(save.unlockedLevels, nextLevel),
        totalLevelsCompleted: save.totalLevelsCompleted + 1,
        lastDailyChallengeDate: isDaily ? today : save.lastDailyChallengeDate,
      });
      setShowWinModal(false);

      if (!isDaily) {
        startLevel(nextLevel, false);
      } else {
        setScreen('home');
        showToast(`Daily Challenge done! +${earned} coins`);
      }
    },
    [save, currentLevelData, isDaily, updateSave, startLevel, showToast]
  );

  const handleClaimReward = () => {
    if (!save || adBusyState !== 'idle') return;
    const matchNumber = save.totalLevelsCompleted + 1;
    // Show Unity Interstitial Ad (BP_Interstitial_Android) after every 2nd completed match
    if (matchNumber % 2 === 0 && UnityAdsService.isNative()) {
      UnityAdsService.showInterstitial(() => finishWinAndAdvance(1));
      return;
    }
    finishWinAndAdvance(1);
  };

  const handleClaimDouble = () => {
    if (adBusyState !== 'idle') return;
    UnityAdsService.watchRewardedAd({
      onReward: () => finishWinAndAdvance(2),
      onSkipped: () => {
        showToast('Ad skipped — watch the full ad for x2 coins.');
      },
      onUnavailable: (msg) => {
        showToast(msg);
      },
    });
  };

  const handleMistake = useCallback(() => {
    setLives((l) => {
      const next = l - 1;
      if (next <= 0) {
        setShowLoseModal(true);
      }
      return Math.max(0, next);
    });
  }, []);

  const handleRevive = () => {
    setLives(3);
    setShowLoseModal(false);
    audio.playTap();
    showToast('Revived with 3 hearts');
  };

  const handleRequestRestart = useCallback(
    (onConfirmed: () => void) => {
      if (!save) return;
      if (save.freeResets > 0) {
        audio.playTap();
        const remaining = save.freeResets - 1;
        updateSave({ freeResets: remaining });
        setLives(3);
        onConfirmed();
        showToast(`Free restart used (${remaining} left)`);
      } else if (save.coins >= RESTART_COST) {
        audio.playCoin();
        updateSave({ coins: save.coins - RESTART_COST });
        setLives(3);
        onConfirmed();
        showToast(`Level restarted (-${RESTART_COST} coins)`);
      } else {
        if (UnityAdsService.getAdBusyState() !== 'idle') return;
        UnityAdsService.watchRewardedAdForHint({
          onReward: () => {
            setLives(3);
            onConfirmed();
            audio.playTap();
            showToast('Level restarted!');
          },
          onSkipped: () => {
            showToast('Ad skipped — level not restarted.');
          },
          onUnavailable: (msg) => {
            showToast(msg);
          },
        });
      }
    },
    [save, updateSave, showToast]
  );

  const handleRestartLose = () => {
    handleRequestRestart(() => {
      setShowLoseModal(false);
      if (save) startLevel(isDaily ? 1 : save.currentLevel, isDaily);
    });
  };

  const handleWatchAdForHint = useCallback(() => {
    if (UnityAdsService.getAdBusyState() !== 'idle') return;
    UnityAdsService.watchRewardedAdForHint({
      onReward: () => {
        setSave((prev) => {
          if (!prev) return prev;
          const next = { ...prev, hints: prev.hints + 1 };
          saveData(next);
          return next;
        });
        setShowHintAdModal(false);
        audio.playCoin();
        showToast('+1 Hint unlocked!');
      },
      onSkipped: () => {
        showToast('Ad skipped — no hint awarded.');
      },
      onUnavailable: (msg) => {
        showToast(msg);
      },
    });
  }, [showToast]);

  const requestHint = useCallback(
    (onSuccess: () => void) => {
      if (!save) return;
      if (save.hints > 0) {
        updateSave({ hints: save.hints - 1 });
        onSuccess();
      } else {
        handleWatchAdForHint();
      }
    },
    [save, updateSave, handleWatchAdForHint]
  );

  const handleClaimDailyLogin = useCallback(
    (reward: DailyRewardItem, newStreak: number) => {
      const todayKey = getTodayKey();
      audio.playCoin();
      setSave((prev) => {
        if (!prev) return prev;
        const next: SaveData = {
          ...prev,
          coins: prev.coins + reward.coins,
          hints: prev.hints + reward.hints,
          dailyLogin: {
            lastClaimDate: todayKey,
            streak: newStreak,
          },
        };
        saveData(next);
        return next;
      });
      showToast(`Claimed ${reward.label}!`);
    },
    [showToast]
  );

  const handleWatchAdForSpin = useCallback(
    (onRewarded: () => void) => {
      if (UnityAdsService.getAdBusyState() !== 'idle') return;
      UnityAdsService.watchRewardedAd({
        onReward: onRewarded,
        onSkipped: () => {
          showToast('Ad skipped — watch the full ad to spin.');
        },
        onUnavailable: (msg) => {
          showToast(msg);
        },
      });
    },
    [showToast]
  );

  const handleSpinWin = useCallback(
    (prize: SpinPrize, usedExtra: boolean) => {
      const todayKey = getTodayKey();
      const now = Date.now();
      setSave((prev) => {
        if (!prev) return prev;
        const extraUsedToday = prev.extraSpinDate === todayKey ? prev.extraSpinsUsed : 0;
        const next: SaveData = {
          ...prev,
          coins: prev.coins + prize.coins,
          hints: prev.hints + prize.hints,
          lastSpinDate: usedExtra ? prev.lastSpinDate : todayKey,
          lastSpinTimestamp: usedExtra ? prev.lastSpinTimestamp : now,
          extraSpinDate: usedExtra ? todayKey : prev.extraSpinDate,
          extraSpinsUsed: usedExtra ? extraUsedToday + 1 : extraUsedToday,
        };
        saveData(next);
        return next;
      });
      showToast(
        prize.hints > 0
          ? `Spin won +${prize.hints} Hint${prize.hints > 1 ? 's' : ''}!`
          : `Spin won +${prize.coins} Coins!`
      );
    },
    [showToast]
  );

  const openDailyLogin = useCallback(() => {
    setShowDailyLogin(true);
    audio.playTap();
  }, []);

  const closeDailyLogin = useCallback(() => {
    setShowDailyLogin(false);
  }, []);

  const openDailySpin = useCallback(() => {
    setShowDailySpin(true);
    audio.playTap();
  }, []);

  const closeDailySpin = useCallback(() => {
    setShowDailySpin(false);
  }, []);

  const openSettings = useCallback(() => {
    setScreen('settings');
    audio.playTap();
  }, []);

  const openShop = useCallback(() => {
    setScreen('shop');
    audio.playTap();
  }, []);

  const goHome = useCallback(() => {
    setScreen('home');
    audio.playTap();
  }, []);

  const handleResetProgress = useCallback(() => {
    const fresh = resetData();
    prewarmedRef.current = null;
    setSave(fresh);
    setConfirmReset(false);
    audio.setEnabled(fresh.settings.sound);
    showToast('Progress reset to Level 1 & 0 coins');
  }, [showToast]);

  const today = getTodayKey();
  const loginStatus = useMemo(
    () => (save ? getDailyLoginStatus(save.dailyLogin) : null),
    [save?.dailyLogin, today]
  );
  const nextMeta = useMemo(
    () => (save ? getLevelMeta(save.currentLevel, false) : null),
    [save?.currentLevel]
  );

  if (!save || !loginStatus || !nextMeta) return null;

  const nowMs = Date.now();
  let nextFreeSpinAt: number | null = null;
  if (typeof save.lastSpinTimestamp === 'number' && save.lastSpinTimestamp > 0) {
    nextFreeSpinAt = save.lastSpinTimestamp + FREE_SPIN_COOLDOWN_MS;
  } else if (save.lastSpinDate === today) {
    const nextMidnight = new Date();
    nextMidnight.setHours(24, 0, 0, 0);
    nextFreeSpinAt = nextMidnight.getTime();
  }
  const freeSpinAvailable = nextFreeSpinAt === null || nowMs >= nextFreeSpinAt;

  return (
    <div className="w-full h-dvh bg-[#F3F6FB] text-slate-900 font-sans overflow-hidden flex flex-col relative">
      {/* Global toast positioned cleanly below top header / safe area */}
      {toast && (
        <div className="fixed top-[calc(max(env(safe-area-inset-top),12px)+64px)] left-1/2 -translate-x-1/2 z-[110] bg-slate-900/95 text-white text-sm font-semibold px-4 py-2.5 rounded-2xl shadow-lg max-w-[calc(100vw-32px)] text-center leading-snug pointer-events-none">
          {toast}
        </div>
      )}

      {/* Professional Ad Loading Indicator */}
      {adBusyState === 'loading' && (
        <div className="fixed inset-0 z-[120] bg-slate-950/75 flex flex-col items-center justify-center p-6 text-center">
          <div className="bg-white rounded-3xl px-7 py-6 flex flex-col items-center border border-slate-200 max-w-xs w-full">
            <div className="animate-spin rounded-full h-10 w-10 border-4 border-slate-200 border-t-blue-600 mb-3" />
            <div className="font-display text-lg font-extrabold text-slate-900">Loading Ad...</div>
            <p className="text-xs text-slate-500 mt-1">
              Please wait a moment...
            </p>
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0 relative flex flex-col overflow-hidden">
        {/* SPLASH */}
        {screen === 'splash' && (
          <div className="flex-1 flex flex-col items-center justify-center bg-gradient-to-br from-blue-600 to-blue-900 text-white p-6">
            <div className="w-24 h-24 bg-white rounded-3xl flex items-center justify-center shadow-2xl mb-5 modal-pop">
              <svg viewBox="0 0 100 100" className="w-16 h-16">
                <path
                  d="M 24 68 L 24 44 Q 24 32 36 32 L 70 32"
                  stroke="#1D4ED8"
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
                <path
                  d="M 56 18 L 76 32 L 56 46"
                  stroke="#1D4ED8"
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </svg>
            </div>
            <h1 className="font-display text-4xl font-extrabold tracking-tight">Tap Away Arrows</h1>
            <p className="text-blue-200 mt-1.5 text-sm font-medium">Shape Escape Puzzle</p>
          </div>
        )}

        {/* HOME SCREEN */}
        {screen === 'home' && (
          <div className="flex-1 flex flex-col h-full overflow-hidden bg-gradient-to-b from-[#F8FAFF] via-[#F1F5FC] to-[#E9F0FA]">
            {/* Top Bar: Settings left | Daily Login, Lucky Spin & Coin pill right */}
            <header className="pt-safe pb-2 px-safe shrink-0">
              <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
                <button
                  onClick={openSettings}
                  aria-label="Settings"
                  className="w-11 h-11 rounded-full bg-white border border-slate-200/90 border-b-[3px] border-b-slate-300 text-slate-700 flex items-center justify-center active:translate-y-[1px] active:border-b-2 transition-transform"
                >
                  <Settings size={20} />
                </button>

                <div className="flex items-center gap-2">
                  {/* Daily Login Icon Button */}
                  <button
                    onClick={openDailyLogin}
                    aria-label="Daily Login"
                    title="Daily Login"
                    className="relative w-11 h-11 rounded-full bg-white border border-blue-200/90 border-b-[3px] border-b-blue-300 text-blue-600 flex items-center justify-center active:translate-y-[1px] active:border-b-2 transition-transform"
                  >
                    <Calendar size={20} />
                    {!loginStatus.claimedToday && (
                      <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-rose-500 border-2 border-white" />
                    )}
                  </button>

                  {/* Lucky Spin Side Icon Button */}
                  <button
                    onClick={openDailySpin}
                    aria-label="Lucky Spin"
                    title="Lucky Spin"
                    className="relative w-11 h-11 rounded-full bg-white border border-amber-200 border-b-[3px] border-b-amber-300 flex items-center justify-center active:translate-y-[1px] active:border-b-2 transition-transform"
                  >
                    <svg viewBox="0 0 36 36" className="w-7 h-7" aria-hidden="true">
                      <circle cx="18" cy="18" r="15" fill="#1E293B" />
                      <path d="M18 18 L18 5 A13 13 0 0 1 29.26 11.5 Z" fill="#F59E0B" />
                      <path d="M18 18 L29.26 11.5 A13 13 0 0 1 29.26 24.5 Z" fill="#EF4444" />
                      <path d="M18 18 L29.26 24.5 A13 13 0 0 1 18 31 Z" fill="#3B82F6" />
                      <path d="M18 18 L18 31 A13 13 0 0 1 6.74 24.5 Z" fill="#10B981" />
                      <path d="M18 18 L6.74 24.5 A13 13 0 0 1 6.74 11.5 Z" fill="#FACC15" />
                      <path d="M18 18 L6.74 11.5 A13 13 0 0 1 18 5 Z" fill="#8B5CF6" />
                      <circle cx="18" cy="18" r="4.5" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.5" />
                      <path d="M18 1 L15 6 L21 6 Z" fill="#0F172A" />
                    </svg>
                    {freeSpinAvailable && (
                      <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white" />
                    )}
                  </button>

                  {/* Upgraded Glossy Coin Counter */}
                  <div className="flex items-center gap-1.5 bg-white border border-amber-200/90 border-b-[3px] border-b-amber-300 pl-2 pr-3.5 py-1.5 rounded-full text-base font-display font-extrabold text-slate-900 tabular-nums">
                    <CoinIcon size={24} />
                    <span>{save.coins}</span>
                  </div>
                </div>
              </div>
            </header>

            {/* Centered Mobile-Friendly Classic Home Layout */}
            <main className="flex-1 min-h-0 flex flex-col items-center justify-center overflow-y-auto no-scrollbar py-3 px-safe pb-safe max-w-md mx-auto w-full text-center">
              {/* Emblem */}
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-[26px] sm:rounded-[30px] bg-gradient-to-b from-blue-500 to-blue-700 border-b-[6px] border-blue-900 shadow-lg flex items-center justify-center mb-4 sm:mb-6 shrink-0">
                <svg viewBox="0 0 120 120" className="w-13 h-13 sm:w-16 sm:h-16">
                  <path
                    d="M 28 84 C 28 52 28 38 56 38 L 84 38"
                    stroke="#FFFFFF"
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                  />
                  <path
                    d="M 68 20 L 90 38 L 68 56"
                    stroke="#FFFFFF"
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                  />
                  <path
                    d="M 90 72 C 62 72 52 72 52 88 L 52 94"
                    stroke="#93C5FD"
                    strokeWidth="9.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                  />
                  <path
                    d="M 40 86 L 52 100 L 64 86"
                    stroke="#93C5FD"
                    strokeWidth="9.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                  />
                </svg>
              </div>

              {/* Title */}
              <h1 className="font-display text-4xl sm:text-5xl font-extrabold text-slate-900 tracking-tight leading-[1.02]">
                Tap Away
                <span className="block text-blue-600 mt-0.5">Arrows</span>
              </h1>
              <p className="text-xs sm:text-sm font-semibold text-slate-500 mt-2 sm:mt-3 mb-6 sm:mb-9 tabular-nums">
                Level {save.currentLevel} · {nextMeta.shape.name} ·{' '}
                <span
                  className={
                    nextMeta.difficulty === 'Easy'
                      ? 'text-emerald-600'
                      : nextMeta.difficulty === 'Medium'
                      ? 'text-blue-600'
                      : nextMeta.difficulty === 'Hard'
                      ? 'text-amber-600'
                      : 'text-rose-600'
                  }
                >
                  {nextMeta.difficulty}
                </span>
              </p>

              {/* Matching Glossy 3D Pill Buttons */}
              <div className="w-full max-w-[300px] flex flex-col gap-3 sm:gap-3.5 shrink-0">
                <button
                  onClick={() => startLevel(save.currentLevel, false)}
                  className="relative overflow-hidden w-full min-h-[54px] sm:min-h-[60px] rounded-full bg-gradient-to-b from-blue-500 via-blue-600 to-blue-700 border-b-[5px] border-blue-900 text-white font-display text-lg sm:text-xl font-extrabold flex items-center justify-center gap-2.5 active:translate-y-[2px] active:border-b-[3px] transition-transform"
                >
                  <span className="pointer-events-none absolute inset-x-6 top-1 h-2 rounded-full bg-white/25" />
                  <Play size={22} className="fill-white relative z-10" />
                  <span className="relative z-10">Play Level {save.currentLevel}</span>
                </button>

                <button
                  onClick={() => startLevel(1, true)}
                  className="relative overflow-hidden w-full min-h-[54px] sm:min-h-[60px] rounded-full bg-gradient-to-b from-amber-400 via-orange-500 to-orange-600 border-b-[5px] border-orange-800 text-white font-display text-lg sm:text-xl font-extrabold flex items-center justify-center gap-2.5 active:translate-y-[2px] active:border-b-[3px] transition-transform"
                >
                  <span className="pointer-events-none absolute inset-x-6 top-1 h-2 rounded-full bg-white/25" />
                  <Trophy size={21} className="relative z-10 shrink-0" />
                  <span className="relative z-10">Daily Challenge</span>
                </button>

                <button
                  onClick={openShop}
                  className="relative overflow-hidden w-full min-h-[54px] sm:min-h-[60px] rounded-full bg-gradient-to-b from-slate-700 via-slate-800 to-slate-900 border-b-[5px] border-slate-950 text-white font-display text-lg sm:text-xl font-extrabold flex items-center justify-center gap-2.5 active:translate-y-[2px] active:border-b-[3px] transition-transform"
                >
                  <span className="pointer-events-none absolute inset-x-6 top-1 h-2 rounded-full bg-white/15" />
                  <Palette size={21} className="relative z-10 shrink-0 text-amber-300" />
                  <span className="relative z-10">Color Shop</span>
                </button>
              </div>
            </main>
          </div>
        )}

        {/* SHOP SCREEN */}
        {screen === 'shop' && (
          <ShopScreen
            save={save}
            onUpdateSave={updateSave}
            onWatchAdForHint={handleWatchAdForHint}
            isAdBusy={adBusyState !== 'idle'}
            onBack={goHome}
          />
        )}

        {/* SETTINGS SCREEN */}
        {screen === 'settings' && (
          <div className="flex-1 flex flex-col bg-[#F3F6FB] h-full overflow-y-auto">
            <header className="bg-white border-b border-slate-200/80 pt-safe pb-4 px-safe shrink-0">
              <div className="max-w-lg mx-auto flex items-center gap-3">
                <button
                  onClick={goHome}
                  aria-label="Back to home"
                  className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center active:scale-95 transition-transform"
                >
                  <ArrowLeft size={22} />
                </button>
                <h1 className="font-display text-2xl font-bold text-slate-900">Settings</h1>
              </div>
            </header>

            <main className="flex-1 px-safe py-6 pb-safe">
              <div className="max-w-lg mx-auto space-y-3.5">
                <div className="bg-white border border-slate-200/80 rounded-2xl p-4 flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-slate-900">Sound Effects</div>
                    <div className="text-xs text-slate-500">Tap, pop, coin, and win audio</div>
                  </div>
                  <button
                    onClick={() => {
                      const v = !save.settings.sound;
                      updateSave({ settings: { ...save.settings, sound: v } });
                      audio.setEnabled(v);
                    }}
                    aria-label="Toggle sound effects"
                    className={`w-14 h-8 rounded-full p-1 transition-colors ${
                      save.settings.sound ? 'bg-blue-600' : 'bg-slate-300'
                    }`}
                  >
                    <div
                      className={`w-6 h-6 bg-white rounded-full shadow-sm transition-transform ${
                        save.settings.sound ? 'translate-x-6' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="bg-white border border-slate-200/80 rounded-2xl p-4 flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-slate-900">Haptic Feedback</div>
                    <div className="text-xs text-slate-500">Gentle vibration on mobile taps</div>
                  </div>
                  <button
                    onClick={() => {
                      updateSave({
                        settings: { ...save.settings, haptics: !save.settings.haptics },
                      });
                    }}
                    aria-label="Toggle haptic feedback"
                    className={`w-14 h-8 rounded-full p-1 transition-colors ${
                      save.settings.haptics ? 'bg-blue-600' : 'bg-slate-300'
                    }`}
                  >
                    <div
                      className={`w-6 h-6 bg-white rounded-full shadow-sm transition-transform ${
                        save.settings.haptics ? 'translate-x-6' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="bg-white border border-slate-200/80 rounded-2xl p-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="font-semibold text-slate-900">Reset Progress</div>
                    <div className="text-xs text-slate-500">Start fresh from Level 1 and 0 coins</div>
                  </div>
                  <button
                    onClick={() => setConfirmReset(true)}
                    className="min-h-[42px] px-4 rounded-xl bg-rose-50 text-rose-600 text-sm font-bold flex items-center gap-1.5 active:scale-95 transition-transform shrink-0"
                  >
                    <Trash2 size={15} />
                    <span>Reset</span>
                  </button>
                </div>
              </div>
            </main>

            {confirmReset && (
              <div
                className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4"
                onClick={() => setConfirmReset(false)}
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-sm bg-white rounded-3xl p-6 border border-slate-200"
                >
                  <h3 className="font-display text-xl font-bold text-slate-900 mb-2">
                    Reset all progress?
                  </h3>
                  <p className="text-sm text-slate-500 mb-5">
                    This sets your level back to 1, coins to 0, and clears unlocked colors and streaks.
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      onClick={() => setConfirmReset(false)}
                      className="min-h-[46px] rounded-xl bg-slate-100 text-slate-700 font-semibold text-sm"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleResetProgress}
                      className="min-h-[46px] rounded-xl bg-rose-600 text-white font-semibold text-sm"
                    >
                      Reset Now
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* GAMEPLAY */}
        {screen === 'gameplay' && currentLevelData && (
          <div className="flex-1 flex flex-col bg-[#F3F6FB] absolute inset-0">
            {/* Compact Top Bar */}
            <header className="pt-safe pb-1.5 sm:pb-2 px-safe shrink-0">
              <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
                <button
                  onClick={goHome}
                  aria-label="Back to home"
                  className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-white border border-slate-200/80 text-slate-700 flex items-center justify-center active:scale-95 transition-transform shrink-0"
                >
                  <ArrowLeft size={21} />
                </button>

                <div className="flex flex-col items-center min-w-0">
                  <span className="font-display font-bold text-slate-900 text-base sm:text-lg leading-tight truncate">
                    {isDaily ? 'Daily Challenge' : `Level ${save.currentLevel}`}
                  </span>
                  <div className="text-[11px] sm:text-xs font-medium text-slate-500 flex items-center gap-1.5 leading-tight truncate">
                    <span>{currentLevelData.name}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        currentLevelData.difficulty === 'Easy'
                          ? 'text-emerald-600'
                          : currentLevelData.difficulty === 'Medium'
                          ? 'text-blue-600'
                          : currentLevelData.difficulty === 'Hard'
                          ? 'text-amber-600'
                          : 'text-rose-600'
                      }
                    >
                      {currentLevelData.difficulty}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 mt-0.5 sm:mt-1" aria-label={`${lives} lives remaining`}>
                    {[0, 1, 2].map((i) => (
                      <Heart
                        key={i}
                        size={14}
                        className={i < lives ? 'text-rose-500 fill-rose-500' : 'text-slate-300'}
                      />
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 bg-white border border-amber-200 border-b-[3px] border-b-amber-300 pl-2 pr-2.5 sm:pr-3 py-1 rounded-full shadow-sm text-sm font-display font-extrabold text-slate-900 tabular-nums shrink-0">
                  <CoinIcon size={19} />
                  <span>{save.coins}</span>
                </div>
              </div>
            </header>

            {/* Game Board */}
            <div className="flex-1 w-full min-h-0 overflow-hidden">
              <ArrowBoard
                levelData={currentLevelData}
                onWin={handleWin}
                onMistake={handleMistake}
                requestHint={requestHint}
                onRequestRestart={handleRequestRestart}
                hints={save.hints}
                coins={save.coins}
                freeResets={save.freeResets}
                haptics={save.settings.haptics}
                selectedColor={save.selectedColor || '#1E293B'}
                onWatchAdForHint={handleWatchAdForHint}
                isAdBusy={adBusyState !== 'idle'}
              />
            </div>

            {/* Voluntary Extra Hint Modal when out of free hints */}
            {showHintAdModal && (
              <div
                className="fixed inset-0 z-50 bg-slate-950/72 flex items-center justify-center p-4"
                onClick={() => adBusyState === 'idle' && setShowHintAdModal(false)}
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="bg-white rounded-3xl p-5 sm:p-6 w-full max-w-sm max-h-[92dvh] overflow-y-auto no-scrollbar flex flex-col items-center text-center border border-slate-200"
                >
                  <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mb-3.5">
                    <Lightbulb size={32} />
                  </div>
                  <h2 className="font-display text-2xl font-extrabold text-slate-900 mb-1">
                    Need a Hint?
                  </h2>
                  <p className="text-sm text-slate-500 mb-5">
                    You are out of free hints. Watch a short rewarded ad to unlock exactly 1 extra hint.
                  </p>
                  <button
                    disabled={adBusyState !== 'idle'}
                    onClick={handleWatchAdForHint}
                    className={`w-full min-h-[54px] rounded-2xl font-display text-base font-extrabold flex items-center justify-center gap-2 mb-2.5 transition-transform ${
                      adBusyState !== 'idle'
                        ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                        : 'bg-blue-600 text-white active:scale-[0.98]'
                    }`}
                  >
                    <Play size={17} className={adBusyState !== 'idle' ? 'text-slate-500' : 'fill-white'} />
                    <span>
                      {adBusyState === 'loading'
                        ? 'Loading Ad...'
                        : adBusyState === 'showing'
                        ? 'Showing Ad...'
                        : 'Watch Ad – Get 1 Hint'}
                    </span>
                  </button>
                  <button
                    disabled={adBusyState !== 'idle'}
                    onClick={() => setShowHintAdModal(false)}
                    className="w-full min-h-[44px] rounded-2xl bg-slate-100 text-slate-700 font-semibold text-sm disabled:opacity-50"
                  >
                    Continue Playing
                  </button>
                </div>
              </div>
            )}

            {/* Win & Lose Modals */}
            {showWinModal && (
              <div className="fixed inset-0 z-50 bg-slate-950/72 flex items-center justify-center p-4">
                <div className="bg-white rounded-3xl p-5 sm:p-7 w-full max-w-sm max-h-[92dvh] overflow-y-auto no-scrollbar flex flex-col items-center border border-slate-200">
                  <div className="flex items-center gap-2 mb-4">
                    <Star size={34} className="text-amber-400 fill-amber-400" />
                    <Star size={44} className="text-amber-400 fill-amber-400 -mt-3" />
                    <Star size={34} className="text-amber-400 fill-amber-400" />
                  </div>
                  <h2 className="font-display text-3xl font-extrabold text-slate-900">
                    Cleared!
                  </h2>
                  <p className="text-sm text-slate-500 mt-1 mb-5">
                    {currentLevelData.name} · {currentLevelData.difficulty}
                  </p>

                  <div className="flex items-center gap-2 mb-6 bg-amber-50 border border-amber-200/80 px-5 py-3 rounded-2xl">
                    <span className="text-amber-700 font-semibold text-sm">Reward</span>
                    <CoinIcon size={24} />
                    <span className="font-display text-amber-800 font-extrabold text-2xl tabular-nums">
                      +{currentLevelData.rewardCoins}
                    </span>
                  </div>

                  <button
                    disabled={adBusyState !== 'idle'}
                    onClick={handleClaimReward}
                    className={`w-full min-h-[54px] rounded-2xl font-display text-lg font-bold transition-transform mb-3 flex items-center justify-center gap-2 ${
                      adBusyState !== 'idle'
                        ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                        : 'bg-blue-600 text-white active:scale-[0.98]'
                    }`}
                  >
                    <Play size={18} className={adBusyState !== 'idle' ? 'text-slate-500' : 'fill-white'} />
                    <span>{adBusyState !== 'idle' ? 'Loading Ad...' : 'Claim Reward'}</span>
                  </button>
                  <button
                    disabled={adBusyState !== 'idle'}
                    onClick={handleClaimDouble}
                    className={`w-full min-h-[50px] border rounded-2xl font-display text-base font-bold transition-transform flex items-center justify-center gap-2 tabular-nums ${
                      adBusyState !== 'idle'
                        ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                        : 'bg-amber-50 border-amber-300 text-amber-900 active:scale-[0.98]'
                    }`}
                  >
                    <Play size={16} className={adBusyState !== 'idle' ? 'text-slate-400' : 'fill-amber-700 text-amber-700'} />
                    <span>
                      {adBusyState !== 'idle'
                        ? 'Loading Ad...'
                        : `Claim x2 (+${currentLevelData.rewardCoins * 2})`}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {showLoseModal && (
              <div className="fixed inset-0 z-50 bg-slate-950/72 flex items-center justify-center p-4">
                <div className="bg-white rounded-3xl p-5 sm:p-7 w-full max-w-sm max-h-[92dvh] overflow-y-auto no-scrollbar flex flex-col items-center border border-slate-200">
                  <div className="w-18 h-18 bg-rose-50 rounded-2xl flex items-center justify-center mb-4">
                    <Heart size={36} className="text-rose-500 fill-rose-500" />
                  </div>
                  <h2 className="font-display text-2xl font-extrabold text-slate-900 mb-1.5">
                    Out of Lives
                  </h2>
                  <p className="text-sm text-slate-500 mb-6 text-center">
                    Refill 3 hearts to keep going, or restart the level.
                  </p>
                  <button
                    onClick={handleRevive}
                    className="w-full min-h-[54px] bg-blue-600 text-white rounded-2xl font-display text-lg font-bold active:scale-[0.98] transition-transform mb-3 flex items-center justify-center gap-2"
                  >
                    <Heart size={18} className="fill-white" />
                    <span>Refill 3 Hearts</span>
                  </button>
                  <button
                    onClick={handleRestartLose}
                    className="w-full min-h-[48px] bg-slate-100 text-slate-700 rounded-2xl font-semibold text-base active:scale-[0.98] transition-transform flex items-center justify-center gap-2 tabular-nums"
                  >
                    {save.freeResets > 0 ? (
                      <span>Free Restart ({save.freeResets} left)</span>
                    ) : save.coins >= RESTART_COST ? (
                      <>
                        <CoinIcon size={18} />
                        <span>Restart Level ({RESTART_COST})</span>
                      </>
                    ) : (
                      <span>Watch Ad to Restart</span>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Persistent bottom Unity Banner Ad on both Home Screen and Gameplay Screen */}
      {(screen === 'home' || screen === 'gameplay') && <HomeBannerAd />}

      {/* Pre-mounted Home Modals for instant 0ms open on Android */}
      <DailyLoginModal
        isOpen={showDailyLogin}
        dailyLogin={save.dailyLogin}
        onClaim={handleClaimDailyLogin}
        onClose={closeDailyLogin}
      />
      <DailySpinModal
        isOpen={showDailySpin}
        freeSpinAvailable={freeSpinAvailable}
        nextFreeSpinAt={nextFreeSpinAt}
        isAdBusy={adBusyState !== 'idle'}
        onWinPrize={handleSpinWin}
        onWatchAdForSpin={handleWatchAdForSpin}
        onClose={closeDailySpin}
      />
    </div>
  );
}
