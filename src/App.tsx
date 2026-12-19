import React, { useState, useEffect, useCallback } from 'react';
import { SaveData, LevelData } from './types';
import { getTodayKey, loadData, resetData, saveData } from './lib/Storage';
import { audio } from './lib/Audio';
import { AdManager } from './lib/AdManager';
import { generateLevel, getLevelMeta } from './lib/LevelGenerator';
import { ArrowBoard, RESTART_COST } from './components/ArrowBoard';
import { ShopScreen } from './components/ShopScreen';
import { DailyLoginModal, DailyRewardItem, getDailyLoginStatus } from './components/DailyLoginModal';
import { DailySpinModal, SpinPrize } from './components/DailySpinModal';
import { BannerAd } from './components/BannerAd';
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
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

type Screen = 'splash' | 'home' | 'settings' | 'gameplay' | 'shop';

const MAX_EXTRA_SPINS_PER_DAY = 3;

export default function App() {
  const [screen, setScreen] = useState<Screen>('splash');
  const [isWatchingAd, setIsWatchingAd] = useState(false);
  const [isLoadingAd, setIsLoadingAd] = useState(false);
  const [save, setSave] = useState<SaveData | null>(null);

  const [currentLevelData, setCurrentLevelData] = useState<LevelData | null>(null);
  const [isDaily, setIsDaily] = useState(false);
  const [lives, setLives] = useState(3);
  const [showWinModal, setShowWinModal] = useState(false);
  const [showLoseModal, setShowLoseModal] = useState(false);
  const [showDailyLogin, setShowDailyLogin] = useState(false);
  const [showDailySpin, setShowDailySpin] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2200);
  }, []);

  useEffect(() => {
    const data = loadData();
    setSave(data);
    audio.init(data.settings.sound);
    AdManager.init();

    const timer = window.setTimeout(() => {
      setScreen('home');
    }, 750);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const handleShowAd = (e: Event) => {
      const custom = e as CustomEvent<{
        type: 'interstitial' | 'rewarded';
        onReward?: () => void;
        onComplete?: () => void;
      }>;
      setIsWatchingAd(true);
      const { onReward, onComplete } = custom.detail;

      window.setTimeout(() => {
        setIsWatchingAd(false);
        if (onReward) onReward();
        if (onComplete) onComplete();
      }, 500);
    };

    const handleAdLoading = (e: Event) => {
      const custom = e as CustomEvent<{ loading: boolean }>;
      setIsLoadingAd(Boolean(custom.detail?.loading));
    };

    window.addEventListener('showAd', handleShowAd);
    window.addEventListener('adLoading', handleAdLoading);
    return () => {
      window.removeEventListener('showAd', handleShowAd);
      window.removeEventListener('adLoading', handleAdLoading);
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

  const startLevel = useCallback((level: number, daily: boolean = false) => {
    audio.unlock();
    audio.playTap();
    setIsDaily(daily);
    setCurrentLevelData(generateLevel(level, daily));
    setLives(3);
    setShowWinModal(false);
    setShowLoseModal(false);
    setScreen('gameplay');
  }, []);

  const handleWin = useCallback(() => {
    audio.playWin();
    setShowWinModal(true);
    AdManager.showInterstitial(() => {});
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

  const notifyAdUnavailable = useCallback(() => {
    showToast('Ad loading, please try again shortly');
  }, [showToast]);

  const handleClaimReward = () => {
    AdManager.showRewarded(
      () => finishWinAndAdvance(1),
      () => {},
      notifyAdUnavailable
    );
  };

  const handleClaimDouble = () => {
    AdManager.showRewarded(
      () => finishWinAndAdvance(2),
      () => {},
      notifyAdUnavailable
    );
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
    AdManager.showRewarded(
      () => {
        setLives(3);
        setShowLoseModal(false);
        showToast('Revived with 3 hearts');
      },
      () => {},
      notifyAdUnavailable
    );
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
        AdManager.showRewarded(
          () => {
            setLives(3);
            onConfirmed();
            showToast('Level restarted!');
          },
          () => {},
          notifyAdUnavailable
        );
      }
    },
    [save, updateSave, showToast, notifyAdUnavailable]
  );

  const handleRestartLose = () => {
    handleRequestRestart(() => {
      setShowLoseModal(false);
      if (save) startLevel(isDaily ? 1 : save.currentLevel, isDaily);
    });
  };

  const requestHint = useCallback(
    (onSuccess: () => void) => {
      if (!save) return;
      if (save.hints > 0) {
        updateSave({ hints: save.hints - 1 });
        onSuccess();
      } else {
        AdManager.showRewarded(
          () => {
            setSave((prev) => {
              if (!prev) return prev;
              const next = { ...prev, hints: prev.hints + 1 };
              saveData(next);
              return next;
            });
            showToast('+1 Hint unlocked! Tap Hint to use.');
          },
          () => {},
          notifyAdUnavailable
        );
      }
    },
    [save, updateSave, showToast, notifyAdUnavailable]
  );

  const handleClaimDailyLogin = (reward: DailyRewardItem, newStreak: number) => {
    const today = getTodayKey();
    audio.playCoin();
    setSave((prev) => {
      if (!prev) return prev;
      const next: SaveData = {
        ...prev,
        coins: prev.coins + reward.coins,
        hints: prev.hints + reward.hints,
        dailyLogin: {
          lastClaimDate: today,
          streak: newStreak,
        },
      };
      saveData(next);
      return next;
    });
    showToast(`Claimed ${reward.label}!`);
  };

  const handleSpinWin = (prize: SpinPrize, usedExtra: boolean) => {
    const today = getTodayKey();
    setSave((prev) => {
      if (!prev) return prev;
      const extraUsedToday = prev.extraSpinDate === today ? prev.extraSpinsUsed : 0;
      const next: SaveData = {
        ...prev,
        coins: prev.coins + prize.coins,
        hints: prev.hints + prize.hints,
        lastSpinDate: usedExtra ? prev.lastSpinDate : today,
        extraSpinDate: usedExtra ? today : prev.extraSpinDate,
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
  };

  const handleWatchAdForSpin = (callback: () => void) => {
    AdManager.showRewarded(callback, () => {}, notifyAdUnavailable);
  };

  const handleWatchAdForHint = () => {
    AdManager.showRewarded(
      () => {
        setSave((prev) => {
          if (!prev) return prev;
          const next = { ...prev, hints: prev.hints + 1 };
          saveData(next);
          return next;
        });
        audio.playCoin();
        showToast('+1 Hint added!');
      },
      () => {},
      notifyAdUnavailable
    );
  };

  const handleResetProgress = () => {
    const fresh = resetData();
    setSave(fresh);
    setConfirmReset(false);
    audio.setEnabled(fresh.settings.sound);
    showToast('Progress reset to Level 1 & 0 coins');
  };

  if (!save) return null;

  const today = getTodayKey();
  const loginStatus = getDailyLoginStatus(save.dailyLogin);
  const freeSpinAvailable = save.lastSpinDate !== today;
  const extraSpinsUsed = save.extraSpinDate === today ? save.extraSpinsUsed : 0;
  const extraSpinsLeft = Math.max(0, MAX_EXTRA_SPINS_PER_DAY - extraSpinsUsed);
  const nextMeta = getLevelMeta(save.currentLevel, false);
  const dailyMeta = getLevelMeta(1, true);
  const dailyCompleted = save.lastDailyChallengeDate === today;

  return (
    <div className="w-full h-dvh bg-[#F3F6FB] text-slate-900 font-sans overflow-hidden flex flex-col relative">
      {/* Global toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-[110] bg-slate-900 text-white text-sm font-semibold px-4 py-2.5 rounded-2xl shadow-xl whitespace-nowrap"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Simulated Rewarded Ad / Native Loading Overlay */}
      {(isWatchingAd || isLoadingAd) && (
        <div className="fixed inset-0 z-[120] bg-slate-950/90 flex flex-col items-center justify-center p-6 text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-4 border-slate-700 border-t-blue-500 mb-4" />
          <h2 className="font-display text-white text-xl font-bold">
            {isLoadingAd ? 'Loading Ad...' : 'Showing Ad...'}
          </h2>
          <p className="text-slate-400 mt-1.5 text-sm max-w-xs">
            Your reward unlocks automatically when complete.
          </p>
        </div>
      )}

      <div className="flex-1 min-h-0 relative flex flex-col overflow-hidden">
      <AnimatePresence mode="wait">
        {/* SPLASH */}
        {screen === 'splash' && (
          <motion.div
            key="splash"
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="flex-1 flex flex-col items-center justify-center bg-gradient-to-br from-blue-600 to-blue-900 text-white p-6"
          >
            <motion.div
              initial={{ scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 20 }}
              className="w-24 h-24 bg-white rounded-3xl flex items-center justify-center shadow-2xl mb-5"
            >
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
            </motion.div>
            <h1 className="font-display text-4xl font-extrabold tracking-tight">Tap Away Arrows</h1>
            <p className="text-blue-200 mt-1.5 text-sm font-medium">Shape Escape Puzzle</p>
          </motion.div>
        )}

        {/* HOME SCREEN */}
        {screen === 'home' && (
          <motion.div
            key="home"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="flex-1 flex flex-col h-full overflow-hidden bg-gradient-to-b from-[#F8FAFF] via-[#F1F5FC] to-[#E9F0FA]"
          >
            {/* Top Bar: Settings left | Daily Login, Lucky Spin & Coin pill right */}
            <header className="pt-safe pb-2 px-safe shrink-0">
              <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
                <button
                  onClick={() => {
                    audio.playTap();
                    setScreen('settings');
                  }}
                  aria-label="Settings"
                  className="w-11 h-11 rounded-full bg-white border border-slate-200/90 border-b-[3px] border-b-slate-300 shadow-sm text-slate-700 flex items-center justify-center active:translate-y-[1px] active:border-b-2 transition-all"
                >
                  <Settings size={20} />
                </button>

                <div className="flex items-center gap-2">
                  {/* Daily Login Icon Button */}
                  <button
                    onClick={() => {
                      audio.playTap();
                      setShowDailyLogin(true);
                    }}
                    aria-label="Daily Login"
                    title="Daily Login"
                    className="relative w-11 h-11 rounded-full bg-white border border-blue-200/90 border-b-[3px] border-b-blue-300 shadow-sm text-blue-600 flex items-center justify-center active:translate-y-[1px] active:border-b-2 transition-all"
                  >
                    <Calendar size={20} />
                    {!loginStatus.claimedToday && (
                      <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-rose-500 border-2 border-white shadow-sm" />
                    )}
                  </button>

                  {/* Lucky Spin Side Icon Button */}
                  <button
                    onClick={() => {
                      audio.playTap();
                      setShowDailySpin(true);
                    }}
                    aria-label="Lucky Spin"
                    title="Lucky Spin"
                    className="relative w-11 h-11 rounded-full bg-white border border-amber-200 border-b-[3px] border-b-amber-300 shadow-sm flex items-center justify-center active:translate-y-[1px] active:border-b-2 transition-all"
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
                      <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white shadow-sm animate-pulse" />
                    )}
                  </button>

                  {/* Upgraded Glossy Coin Counter */}
                  <div className="flex items-center gap-1.5 bg-white border border-amber-200/90 border-b-[3px] border-b-amber-300 pl-2 pr-3.5 py-1.5 rounded-full shadow-sm text-base font-display font-extrabold text-slate-900 tabular-nums">
                    <CoinIcon size={24} />
                    <span>{save.coins}</span>
                  </div>
                </div>
              </div>
            </header>

            {/* Centered Classic Home Layout */}
            <main className="flex-1 flex flex-col items-center justify-center px-safe pb-safe max-w-md mx-auto w-full text-center">
              {/* Emblem */}
              <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 260, damping: 20 }}
                className="w-24 h-24 rounded-[30px] bg-gradient-to-b from-blue-500 to-blue-700 border-b-[6px] border-blue-900 shadow-xl shadow-blue-600/25 flex items-center justify-center mb-6"
              >
                <svg viewBox="0 0 120 120" className="w-16 h-16">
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
              </motion.div>

              {/* Title */}
              <h1 className="font-display text-5xl font-extrabold text-slate-900 tracking-tight leading-[1.02]">
                Tap Away
                <span className="block text-blue-600 mt-0.5">Arrows</span>
              </h1>
              <p className="text-sm font-semibold text-slate-500 mt-3 mb-9 tabular-nums">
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
              <div className="w-full max-w-[300px] flex flex-col gap-3.5">
                <button
                  onClick={() => startLevel(save.currentLevel, false)}
                  className="relative overflow-hidden w-full min-h-[60px] rounded-full bg-gradient-to-b from-blue-500 via-blue-600 to-blue-700 border-b-[5px] border-blue-900 text-white font-display text-xl font-extrabold shadow-[0_10px_20px_rgba(37,99,235,0.32),inset_0_2px_1px_rgba(255,255,255,0.35)] flex items-center justify-center gap-2.5 active:translate-y-[2px] active:border-b-[3px] transition-transform"
                >
                  <span className="pointer-events-none absolute inset-x-6 top-1 h-2 rounded-full bg-white/25" />
                  <Play size={22} className="fill-white relative z-10" />
                  <span className="relative z-10">Play Level {save.currentLevel}</span>
                </button>

                <button
                  onClick={() => startLevel(1, true)}
                  className="relative overflow-hidden w-full min-h-[60px] rounded-full bg-gradient-to-b from-amber-400 via-orange-500 to-orange-600 border-b-[5px] border-orange-800 text-white font-display text-xl font-extrabold shadow-[0_10px_20px_rgba(234,88,12,0.28),inset_0_2px_1px_rgba(255,255,255,0.38)] flex items-center justify-center gap-2.5 active:translate-y-[2px] active:border-b-[3px] transition-transform"
                >
                  <span className="pointer-events-none absolute inset-x-6 top-1 h-2 rounded-full bg-white/25" />
                  <Trophy size={21} className="relative z-10 shrink-0" />
                  <span className="relative z-10">Daily Challenge</span>
                </button>

                <button
                  onClick={() => {
                    audio.playTap();
                    setScreen('shop');
                  }}
                  className="relative overflow-hidden w-full min-h-[60px] rounded-full bg-gradient-to-b from-slate-700 via-slate-800 to-slate-900 border-b-[5px] border-slate-950 text-white font-display text-xl font-extrabold shadow-[0_10px_20px_rgba(15,23,42,0.3),inset_0_2px_1px_rgba(255,255,255,0.22)] flex items-center justify-center gap-2.5 active:translate-y-[2px] active:border-b-[3px] transition-transform"
                >
                  <span className="pointer-events-none absolute inset-x-6 top-1 h-2 rounded-full bg-white/15" />
                  <Palette size={21} className="relative z-10 shrink-0 text-amber-300" />
                  <span className="relative z-10">Color Shop</span>
                </button>
              </div>
            </main>
          </motion.div>
        )}

        {/* SHOP SCREEN */}
        {screen === 'shop' && (
          <ShopScreen
            save={save}
            onUpdateSave={updateSave}
            onWatchAdForHint={handleWatchAdForHint}
            onBack={() => setScreen('home')}
          />
        )}

        {/* SETTINGS SCREEN */}
        {screen === 'settings' && (
          <motion.div
            key="settings"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="flex-1 flex flex-col bg-[#F3F6FB] h-full overflow-y-auto"
          >
            <header className="bg-white border-b border-slate-200/80 pt-safe pb-4 px-safe shrink-0">
              <div className="max-w-lg mx-auto flex items-center gap-3">
                <button
                  onClick={() => {
                    audio.playTap();
                    setScreen('home');
                  }}
                  aria-label="Back to home"
                  className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center hover:bg-slate-200 active:scale-95 transition-transform"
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
                    className="min-h-[42px] px-4 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 text-sm font-bold flex items-center gap-1.5 active:scale-95 transition-all shrink-0"
                  >
                    <Trash2 size={15} />
                    <span>Reset</span>
                  </button>
                </div>
              </div>
            </main>

            <AnimatePresence>
              {confirmReset && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4"
                  onClick={() => setConfirmReset(false)}
                >
                  <motion.div
                    initial={{ scale: 0.94, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.94, opacity: 0 }}
                    onClick={(e) => e.stopPropagation()}
                    className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl"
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
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}

        {/* GAMEPLAY */}
        {screen === 'gameplay' && currentLevelData && (
          <motion.div
            key="gameplay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="flex-1 flex flex-col bg-[#F3F6FB] absolute inset-0"
          >
            {/* Compact Top Bar */}
            <header className="pt-safe pb-2 px-safe shrink-0">
              <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
                <button
                  onClick={() => {
                    audio.playTap();
                    setScreen('home');
                  }}
                  aria-label="Back to home"
                  className="w-11 h-11 rounded-2xl bg-white border border-slate-200/80 shadow-sm text-slate-700 flex items-center justify-center active:scale-95 transition-transform shrink-0"
                >
                  <ArrowLeft size={22} />
                </button>

                <div className="flex flex-col items-center min-w-0">
                  <span className="font-display font-bold text-slate-900 text-lg leading-tight truncate">
                    {isDaily ? 'Daily Challenge' : `Level ${save.currentLevel}`}
                  </span>
                  <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5 leading-tight truncate">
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
                  <div className="flex items-center gap-1 mt-1" aria-label={`${lives} lives remaining`}>
                    {[0, 1, 2].map((i) => (
                      <Heart
                        key={i}
                        size={15}
                        className={i < lives ? 'text-rose-500 fill-rose-500' : 'text-slate-300'}
                      />
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 bg-white border border-amber-200 border-b-[3px] border-b-amber-300 pl-2 pr-3 py-1 rounded-full shadow-sm text-sm font-display font-extrabold text-slate-900 tabular-nums shrink-0">
                  <CoinIcon size={20} />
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
              />
            </div>

            {/* Win & Lose Modals */}
            <AnimatePresence>
              {showWinModal && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-5"
                >
                  <motion.div
                    initial={{ scale: 0.9, y: 24 }}
                    animate={{ scale: 1, y: 0 }}
                    className="bg-white rounded-3xl p-7 w-full max-w-sm flex flex-col items-center shadow-2xl border border-slate-200"
                  >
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
                      onClick={handleClaimReward}
                      className="w-full min-h-[54px] bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-display text-lg font-bold shadow-lg shadow-blue-600/25 active:scale-[0.98] transition-all mb-3 flex items-center justify-center gap-2"
                    >
                      <Play size={18} className="fill-white" />
                      <span>Claim Reward</span>
                    </button>
                    <button
                      onClick={handleClaimDouble}
                      className="w-full min-h-[50px] bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 rounded-2xl font-display text-base font-bold active:scale-[0.98] transition-all flex items-center justify-center gap-2 tabular-nums"
                    >
                      <Play size={16} className="fill-amber-700 text-amber-700" />
                      <span>Claim x2 (+{currentLevelData.rewardCoins * 2})</span>
                    </button>
                  </motion.div>
                </motion.div>
              )}

              {showLoseModal && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-5"
                >
                  <motion.div
                    initial={{ scale: 0.9, y: 24 }}
                    animate={{ scale: 1, y: 0 }}
                    className="bg-white rounded-3xl p-7 w-full max-w-sm flex flex-col items-center shadow-2xl border border-slate-200"
                  >
                    <div className="w-18 h-18 bg-rose-50 rounded-2xl flex items-center justify-center mb-4">
                      <Heart size={36} className="text-rose-500 fill-rose-500" />
                    </div>
                    <h2 className="font-display text-2xl font-extrabold text-slate-900 mb-1.5">
                      Out of Lives
                    </h2>
                    <p className="text-sm text-slate-500 mb-6 text-center">
                      Watch a short ad to refill 3 hearts and keep going.
                    </p>
                    <button
                      onClick={handleRevive}
                      className="w-full min-h-[54px] bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-display text-lg font-bold shadow-lg shadow-blue-600/25 active:scale-[0.98] transition-all mb-3 flex items-center justify-center gap-2"
                    >
                      <Play size={18} className="fill-white" />
                      <span>Watch Ad to Revive</span>
                    </button>
                    <button
                      onClick={handleRestartLose}
                      className="w-full min-h-[48px] bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl font-semibold text-base active:scale-[0.98] transition-all flex items-center justify-center gap-2 tabular-nums"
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
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
      </div>

      {/* Persistent Banner Ad across Home & Gameplay (never unmounts on screen switch!) */}
      {(screen === 'home' || screen === 'gameplay') && <BannerAd />}

      {/* Home Modals */}
      <AnimatePresence>
        {showDailyLogin && (
          <DailyLoginModal
            dailyLogin={save.dailyLogin}
            onClaim={handleClaimDailyLogin}
            onClose={() => setShowDailyLogin(false)}
          />
        )}
        {showDailySpin && (
          <DailySpinModal
            freeSpinAvailable={freeSpinAvailable}
            extraSpinsLeft={extraSpinsLeft}
            onWinPrize={handleSpinWin}
            onWatchAdForSpin={handleWatchAdForSpin}
            onClose={() => setShowDailySpin(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
