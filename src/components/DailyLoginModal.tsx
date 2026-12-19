import React from 'react';
import { motion } from 'motion/react';
import { Check, Gift, Lightbulb, Sparkles, X } from 'lucide-react';
import { DailyLoginState } from '../types';
import { getTodayKey, getYesterdayKey } from '../lib/Storage';
import { CoinIcon } from './CoinIcon';

export interface DailyRewardItem {
  day: number;
  type: 'coins' | 'hint' | 'bundle';
  coins: number;
  hints: number;
  label: string;
}

export const DAILY_REWARDS: DailyRewardItem[] = [
  { day: 1, type: 'coins', coins: 15, hints: 0, label: '15 Coins' },
  { day: 2, type: 'coins', coins: 25, hints: 0, label: '25 Coins' },
  { day: 3, type: 'hint', coins: 0, hints: 1, label: '1 Hint' },
  { day: 4, type: 'coins', coins: 40, hints: 0, label: '40 Coins' },
  { day: 5, type: 'coins', coins: 60, hints: 0, label: '60 Coins' },
  { day: 6, type: 'hint', coins: 0, hints: 2, label: '2 Hints' },
  { day: 7, type: 'bundle', coins: 150, hints: 1, label: '150 + Hint' },
];

export function getDailyLoginStatus(dailyLogin: DailyLoginState) {
  const today = getTodayKey();
  const yesterday = getYesterdayKey();
  const claimedToday = dailyLogin.lastClaimDate === today;

  let nextStreak = 1;
  if (claimedToday) {
    nextStreak = dailyLogin.streak;
  } else if (dailyLogin.lastClaimDate === yesterday) {
    nextStreak = (dailyLogin.streak % 7) + 1;
  }

  return {
    claimedToday,
    activeDay: nextStreak,
    completedDays: claimedToday ? nextStreak : nextStreak - 1,
    reward: DAILY_REWARDS[nextStreak - 1],
  };
}

interface Props {
  dailyLogin: DailyLoginState;
  onClaim: (reward: DailyRewardItem, newStreak: number) => void;
  onClose: () => void;
}

export const DailyLoginModal: React.FC<Props> = ({ dailyLogin, onClaim, onClose }) => {
  const { claimedToday, activeDay, completedDays, reward } = getDailyLoginStatus(dailyLogin);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.9, y: 24, opacity: 0 }}
        animate={{ scale: 1, y: 0, opacity: 1 }}
        exit={{ scale: 0.92, y: 18, opacity: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[380px] rounded-[34px] p-6 shadow-2xl border border-amber-400/40 relative overflow-hidden bg-gradient-to-b from-[#17213B] via-[#0F172A] to-[#0B1221]"
      >
        {/* Ambient golden crown glow */}
        <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-64 h-64 rounded-full bg-amber-400/20 blur-3xl" />

        {/* Header */}
        <div className="flex items-start justify-between mb-5 relative z-10">
          <div>
            <div className="flex items-center gap-1.5 text-amber-300 text-[11px] font-extrabold uppercase tracking-wider mb-0.5">
              <Sparkles size={13} />
              <span>7-Day Streak Bonus</span>
            </div>
            <h2 className="font-display text-2xl font-extrabold text-white leading-tight">
              Daily Rewards
            </h2>
            <p className="text-xs font-medium text-slate-300/80 mt-0.5 tabular-nums">
              Day {activeDay} of 7 · {claimedToday ? 'Claimed today' : 'Ready to collect'}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close daily rewards"
            className="w-10 h-10 rounded-full bg-white/10 border border-white/15 text-white flex items-center justify-center hover:bg-white/20 active:scale-95 transition-all"
          >
            <X size={20} />
          </button>
        </div>

        {/* Streak progress bar */}
        <div className="relative z-10 mb-4 flex items-center gap-1.5">
          {DAILY_REWARDS.map((d) => {
            const done = d.day <= completedDays;
            const current = d.day === activeDay && !claimedToday;
            return (
              <div
                key={d.day}
                className={`h-1.5 flex-1 rounded-full transition-colors ${
                  done
                    ? 'bg-emerald-400'
                    : current
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-white/12'
                }`}
              />
            );
          })}
        </div>

        {/* Days 1-6 Premium Grid */}
        <div className="grid grid-cols-3 gap-2.5 mb-3.5 relative z-10">
          {DAILY_REWARDS.slice(0, 6).map((item) => {
            const isClaimed = item.day <= completedDays;
            const isToday = item.day === activeDay && !claimedToday;
            return (
              <div
                key={item.day}
                className={`relative rounded-2xl p-3 flex flex-col items-center justify-center text-center border transition-all ${
                  isClaimed
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                    : isToday
                    ? 'bg-gradient-to-b from-amber-400/25 to-orange-500/15 border-amber-300 text-white shadow-[0_0_20px_rgba(251,191,36,0.22)] scale-[1.03]'
                    : 'bg-white/6 border-white/10 text-slate-300'
                }`}
              >
                {isToday && (
                  <span className="absolute -top-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[9px] font-extrabold uppercase tracking-wide shadow-sm">
                    Today
                  </span>
                )}
                <span className="text-[11px] font-bold mb-1.5 opacity-85 tabular-nums">
                  Day {item.day}
                </span>
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center mb-1.5 shadow-inner ${
                    isClaimed
                      ? 'bg-emerald-500/25'
                      : isToday
                      ? 'bg-amber-400/25 ring-1 ring-amber-300/60'
                      : 'bg-white/10'
                  }`}
                >
                  {isClaimed ? (
                    <Check size={20} className="text-emerald-300" strokeWidth={3} />
                  ) : item.type === 'hint' ? (
                    <Lightbulb size={20} className={isToday ? 'text-sky-300' : 'text-blue-300'} />
                  ) : (
                    <CoinIcon size={24} />
                  )}
                </div>
                <span className="text-xs font-display font-extrabold tabular-nums leading-tight">
                  {isClaimed ? 'Done' : item.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Day 7 Mega Gold Bonus Card */}
        {(() => {
          const item = DAILY_REWARDS[6];
          const isClaimed = item.day <= completedDays;
          const isToday = item.day === activeDay && !claimedToday;
          return (
            <div
              className={`relative z-10 rounded-2xl p-4 mb-5 flex items-center justify-between border overflow-hidden ${
                isClaimed
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : isToday
                  ? 'bg-gradient-to-r from-amber-500/35 via-yellow-400/25 to-orange-500/35 border-amber-300 text-white shadow-[0_0_24px_rgba(245,158,11,0.3)]'
                  : 'bg-gradient-to-r from-amber-500/15 via-yellow-500/10 to-orange-500/15 border-amber-400/30 text-amber-100'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-b from-amber-300 to-orange-500 text-slate-950 shadow-lg flex items-center justify-center shrink-0">
                  {isClaimed ? (
                    <Check size={24} className="text-slate-950" strokeWidth={3} />
                  ) : (
                    <Gift size={24} strokeWidth={2.3} />
                  )}
                </div>
                <div>
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
                    Day 7 Mega Gift
                  </div>
                  <div className="font-display font-extrabold text-lg text-white tabular-nums flex items-center gap-1.5">
                    <CoinIcon size={20} />
                    <span>150 + 1 Hint</span>
                  </div>
                </div>
              </div>
              <span
                className={`text-[11px] font-extrabold px-2.5 py-1 rounded-full ${
                  isClaimed
                    ? 'bg-emerald-500/25 text-emerald-200'
                    : isToday
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-white/10 text-amber-200'
                }`}
              >
                {isClaimed ? 'Done' : isToday ? 'Ready' : 'Day 7'}
              </span>
            </div>
          );
        })()}

        {/* Tactile 3D Claim Button */}
        <button
          disabled={claimedToday}
          onClick={() => onClaim(reward, activeDay)}
          className={`relative z-10 w-full min-h-[56px] rounded-full font-display font-extrabold text-lg flex items-center justify-center gap-2 transition-all active:translate-y-[2px] ${
            claimedToday
              ? 'bg-slate-800 border border-slate-700 text-slate-500 cursor-not-allowed'
              : 'bg-gradient-to-b from-amber-300 via-amber-400 to-orange-500 border-b-[5px] border-orange-800 text-slate-950 shadow-[0_10px_24px_rgba(245,158,11,0.4)]'
          }`}
        >
          {claimedToday ? (
            <span>Come Back Tomorrow</span>
          ) : (
            <>
              <Sparkles size={19} />
              <span>Claim {reward.label}</span>
            </>
          )}
        </button>
      </motion.div>
    </motion.div>
  );
};
