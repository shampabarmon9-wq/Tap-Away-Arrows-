import React, { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Lightbulb, Play, RotateCw, Sparkles, X } from 'lucide-react';
import { audio } from '../lib/Audio';
import { CoinIcon } from './CoinIcon';

export interface SpinPrize {
  id: number;
  label: string;
  coins: number;
  hints: number;
  gradStart: string;
  gradEnd: string;
  textColor: string;
  subColor: string;
  weight: number;
}

const PRIZES: SpinPrize[] = [
  { id: 0, label: '15', coins: 15, hints: 0, gradStart: '#1E3A8A', gradEnd: '#2563EB', textColor: '#FFFFFF', subColor: '#BFDBFE', weight: 22 },
  { id: 1, label: '30', coins: 30, hints: 0, gradStart: '#F59E0B', gradEnd: '#FDE047', textColor: '#451A03', subColor: '#78350F', weight: 18 },
  { id: 2, label: '1 Hint', coins: 0, hints: 1, gradStart: '#047857', gradEnd: '#10B981', textColor: '#FFFFFF', subColor: '#A7F3D0', weight: 14 },
  { id: 3, label: '60', coins: 60, hints: 0, gradStart: '#0F172A', gradEnd: '#334155', textColor: '#FDE047', subColor: '#CBD5E1', weight: 14 },
  { id: 4, label: '25', coins: 25, hints: 0, gradStart: '#6D28D9', gradEnd: '#8B5CF6', textColor: '#FFFFFF', subColor: '#DDD6FE', weight: 18 },
  { id: 5, label: '120', coins: 120, hints: 0, gradStart: '#B45309', gradEnd: '#F59E0B', textColor: '#FFFFFF', subColor: '#FEF3C7', weight: 7 },
  { id: 6, label: '2 Hints', coins: 0, hints: 2, gradStart: '#0369A1', gradEnd: '#0EA5E9', textColor: '#FFFFFF', subColor: '#BAE6FD', weight: 5 },
  { id: 7, label: '250', coins: 250, hints: 0, gradStart: '#991B1B', gradEnd: '#EF4444', textColor: '#FEF08A', subColor: '#FECACA', weight: 2 },
];

const SLICE_ANGLE = 360 / PRIZES.length;
const BULB_COUNT = 16;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArcSlice(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArcFlag} 0 ${end.x} ${end.y} Z`;
}

function pickWeightedPrizeIndex(): number {
  const total = PRIZES.reduce((sum, p) => sum + p.weight, 0);
  let r = Math.random() * total;
  for (let i = 0; i < PRIZES.length; i++) {
    r -= PRIZES[i].weight;
    if (r <= 0) return i;
  }
  return 0;
}

interface Props {
  freeSpinAvailable: boolean;
  extraSpinsLeft: number;
  onWinPrize: (prize: SpinPrize, usedExtra: boolean) => void;
  onWatchAdForSpin: (callback: () => void) => void;
  onClose: () => void;
}

export const DailySpinModal: React.FC<Props> = ({
  freeSpinAvailable,
  extraSpinsLeft,
  onWinPrize,
  onWatchAdForSpin,
  onClose,
}) => {
  const [rotation, setRotation] = useState(0);
  const [isSpinning, setIsSpinning] = useState(false);
  const [wonPrize, setWonPrize] = useState<SpinPrize | null>(null);
  const tickTimerRef = useRef<number | null>(null);
  const uid = React.useId().replace(/:/g, '');

  const performSpin = (isExtra: boolean) => {
    if (isSpinning) return;
    audio.unlock();
    setWonPrize(null);
    setIsSpinning(true);

    const targetIndex = pickWeightedPrizeIndex();
    const prize = PRIZES[targetIndex];

    const targetSliceCenter = targetIndex * SLICE_ANGLE + SLICE_ANGLE / 2;
    const extraJitter = (Math.random() - 0.5) * (SLICE_ANGLE * 0.4);
    const normalizedCurrent = ((rotation % 360) + 360) % 360;
    const desiredMod = (360 - targetSliceCenter + extraJitter + 360) % 360;
    const deltaMod = (desiredMod - normalizedCurrent + 360) % 360;
    const fullSpins = 6 * 360;
    const nextRotation = rotation + fullSpins + deltaMod;

    setRotation(nextRotation);

    let tickCount = 0;
    const scheduleTick = () => {
      if (tickCount > 26) return;
      audio.playTick();
      tickCount++;
      const delay = 55 + tickCount * tickCount * 1.05;
      tickTimerRef.current = window.setTimeout(scheduleTick, delay);
    };
    scheduleTick();

    window.setTimeout(() => {
      if (tickTimerRef.current) {
        window.clearTimeout(tickTimerRef.current);
      }
      setIsSpinning(false);
      setWonPrize(prize);
      audio.playCoin();
      onWinPrize(prize, isExtra);
    }, 3900);
  };

  const handleSpinClick = () => {
    if (freeSpinAvailable) {
      performSpin(false);
    } else if (extraSpinsLeft > 0) {
      onWatchAdForSpin(() => performSpin(true));
    }
  };

  const canSpin = freeSpinAvailable || extraSpinsLeft > 0;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-4"
      onClick={() => !isSpinning && onClose()}
    >
      <motion.div
        initial={{ scale: 0.9, y: 24, opacity: 0 }}
        animate={{ scale: 1, y: 0, opacity: 1 }}
        exit={{ scale: 0.92, y: 18, opacity: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[360px] rounded-[34px] p-6 shadow-2xl border border-amber-400/40 flex flex-col items-center relative overflow-hidden bg-gradient-to-b from-[#17213B] via-[#0F172A] to-[#0B1221]"
      >
        {/* Ambient golden crown glow */}
        <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-64 h-64 rounded-full bg-amber-400/20 blur-3xl" />

        {/* Header */}
        <div className="w-full flex items-start justify-between mb-4 relative z-10">
          <div>
            <div className="flex items-center gap-1.5 text-amber-300 text-[11px] font-extrabold uppercase tracking-wider mb-0.5">
              <Sparkles size={13} />
              <span>Bonus Wheel</span>
            </div>
            <h2 className="font-display text-2xl font-extrabold text-white leading-tight">
              Lucky Spin
            </h2>
            <p className="text-xs font-medium text-slate-300/80 mt-0.5">
              {freeSpinAvailable
                ? '1 free spin ready today'
                : extraSpinsLeft > 0
                ? `${extraSpinsLeft} bonus ad spin${extraSpinsLeft > 1 ? 's' : ''} left`
                : 'Come back tomorrow for more spins'}
            </p>
          </div>
          <button
            onClick={() => !isSpinning && onClose()}
            disabled={isSpinning}
            aria-label="Close lucky spin"
            className="w-10 h-10 rounded-full bg-white/10 border border-white/15 text-white flex items-center justify-center hover:bg-white/20 active:scale-95 transition-all disabled:opacity-40"
          >
            <X size={20} />
          </button>
        </div>

        {/* Premium Metallic Wheel Assembly */}
        <div className="relative w-[280px] h-[280px] my-1 flex items-center justify-center">
          {/* Outer subtle golden halo */}
          <div className="absolute inset-1 rounded-full bg-gradient-to-tr from-amber-500/35 via-yellow-200/15 to-amber-500/35 blur-md pointer-events-none" />

          {/* Gold Rim with Twinkling Lights */}
          <div className="absolute inset-2 rounded-full bg-gradient-to-b from-[#FEF08A] via-[#D97706] to-[#78350F] shadow-[0_14px_34px_rgba(0,0,0,0.6),inset_0_2px_4px_rgba(255,255,255,0.7)] flex items-center justify-center">
            <svg viewBox="0 0 280 280" className="absolute inset-0 w-full h-full pointer-events-none">
              {Array.from({ length: BULB_COUNT }).map((_, i) => {
                const pos = polarToCartesian(140, 140, 129.5, (i * 360) / BULB_COUNT);
                const warm = i % 2 === 0;
                return (
                  <circle
                    key={i}
                    cx={pos.x}
                    cy={pos.y}
                    r={isSpinning ? 4.2 : 3.6}
                    fill={warm ? '#FFFBEB' : '#FDE047'}
                    opacity={isSpinning ? (i % 2 === 0 ? 1 : 0.6) : 0.95}
                    className={isSpinning ? 'animate-pulse' : ''}
                  />
                );
              })}
            </svg>
          </div>

          {/* Sculpted Gold Pointer Arrow at Top */}
          <div className="absolute -top-1 left-1/2 -translate-x-1/2 z-30 drop-shadow-[0_6px_8px_rgba(0,0,0,0.65)]">
            <svg width="36" height="40" viewBox="0 0 36 40">
              <defs>
                <linearGradient id={`ptr_${uid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FEF08A" />
                  <stop offset="55%" stopColor="#F59E0B" />
                  <stop offset="100%" stopColor="#B45309" />
                </linearGradient>
              </defs>
              <path
                d="M18 37 L4 8 Q4 3 9 3 L27 3 Q32 3 32 8 Z"
                fill={`url(#ptr_${uid})`}
                stroke="#FFFBEB"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <circle cx="18" cy="11" r="4" fill="#FFFFFF" opacity="0.9" />
            </svg>
          </div>

          {/* Rotating Jewel-Tone Wheel */}
          <div
            className="relative z-10 w-[238px] h-[238px] rounded-full overflow-hidden border-[3px] border-[#FEF08A]/90 shadow-inner bg-slate-900"
            style={{
              transform: `rotate(${rotation}deg)`,
              transition: isSpinning ? 'transform 3.85s cubic-bezier(0.12, 0.88, 0.14, 1)' : 'none',
            }}
          >
            <svg viewBox="0 0 240 240" className="w-full h-full">
              <defs>
                {PRIZES.map((p) => (
                  <linearGradient key={p.id} id={`wedge_${uid}_${p.id}`} x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor={p.gradStart} />
                    <stop offset="100%" stopColor={p.gradEnd} />
                  </linearGradient>
                ))}
                <radialGradient id={`hub_${uid}`} cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="#FEF08A" />
                  <stop offset="55%" stopColor="#F59E0B" />
                  <stop offset="100%" stopColor="#92400E" />
                </radialGradient>
              </defs>

              {PRIZES.map((prize, idx) => {
                const startAngle = idx * SLICE_ANGLE;
                const endAngle = startAngle + SLICE_ANGLE;
                const midAngle = startAngle + SLICE_ANGLE / 2;
                const labelPos = polarToCartesian(120, 120, 78, midAngle);
                const subPos = polarToCartesian(120, 120, 56, midAngle);
                return (
                  <g key={prize.id}>
                    <path
                      d={describeArcSlice(120, 120, 120, startAngle, endAngle)}
                      fill={`url(#wedge_${uid}_${prize.id})`}
                      stroke="#FEF3C7"
                      strokeWidth="1.6"
                      strokeOpacity="0.65"
                    />
                    <text
                      x={labelPos.x}
                      y={labelPos.y}
                      fill={prize.textColor}
                      fontSize={prize.hints > 0 ? '13' : '18'}
                      fontWeight="800"
                      textAnchor="middle"
                      dominantBaseline="middle"
                      transform={`rotate(${midAngle}, ${labelPos.x}, ${labelPos.y})`}
                    >
                      {prize.label}
                    </text>
                    {prize.coins > 0 && (
                      <text
                        x={subPos.x}
                        y={subPos.y}
                        fill={prize.subColor}
                        fontSize="8.5"
                        fontWeight="700"
                        textAnchor="middle"
                        dominantBaseline="middle"
                        letterSpacing="0.8"
                        transform={`rotate(${midAngle}, ${subPos.x}, ${subPos.y})`}
                      >
                        COINS
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Center Royal Gold Hub */}
              <circle cx="120" cy="120" r="28" fill="#0F172A" stroke="#FEF08A" strokeWidth="3.5" />
              <circle cx="120" cy="120" r="20" fill={`url(#hub_${uid})`} />
              <path
                d="M120 111 L122.8 116.8 L129.2 117.7 L124.5 122.2 L125.7 128.5 L120 125.5 L114.3 128.5 L115.5 122.2 L110.8 117.7 L117.2 116.8 Z"
                fill="#FFFBEB"
                stroke="#92400E"
                strokeWidth="0.9"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>

        {/* Winning Banner / Prize Hint */}
        <div className="min-h-[48px] flex items-center justify-center my-2 relative z-10 w-full">
          <AnimatePresence mode="wait">
            {wonPrize ? (
              <motion.div
                key="won"
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex items-center gap-2.5 bg-white/10 border border-amber-300/40 px-4 py-2 rounded-full text-base font-display font-extrabold text-amber-200 shadow-lg"
              >
                {wonPrize.hints > 0 ? (
                  <Lightbulb size={20} className="text-emerald-400" />
                ) : (
                  <CoinIcon size={24} />
                )}
                <span className="tabular-nums">
                  Won {wonPrize.hints > 0 ? `${wonPrize.hints} Hint${wonPrize.hints > 1 ? 's' : ''}` : `${wonPrize.coins} Coins`}!
                </span>
              </motion.div>
            ) : (
              <motion.p
                key="idle"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="text-xs font-semibold text-slate-400 tracking-wide"
              >
                Win up to 250 Coins or Free Hints
              </motion.p>
            )}
          </AnimatePresence>
        </div>

        {/* Upgraded 3D Spin Action Button */}
        <button
          disabled={isSpinning || !canSpin}
          onClick={handleSpinClick}
          className={`relative z-10 w-full min-h-[56px] rounded-full font-display font-extrabold text-lg flex items-center justify-center gap-2.5 transition-all active:translate-y-[2px] ${
            isSpinning || !canSpin
              ? 'bg-slate-800 border border-slate-700 text-slate-500 cursor-not-allowed'
              : freeSpinAvailable
              ? 'bg-gradient-to-b from-amber-300 via-amber-400 to-orange-500 border-b-[5px] border-orange-800 text-slate-950 shadow-[0_10px_24px_rgba(245,158,11,0.4)]'
              : 'bg-gradient-to-b from-blue-500 to-blue-600 border-b-[5px] border-blue-900 text-white shadow-[0_10px_24px_rgba(37,99,235,0.4)]'
          }`}
        >
          {isSpinning ? (
            <>
              <RotateCw size={20} className="animate-spin" />
              <span>Spinning...</span>
            </>
          ) : freeSpinAvailable ? (
            <>
              <Sparkles size={20} />
              <span>Spin Free Now</span>
            </>
          ) : extraSpinsLeft > 0 ? (
            <>
              <Play size={18} className="fill-white" />
              <span>Watch Ad to Spin</span>
            </>
          ) : (
            <span>Come Back Tomorrow</span>
          )}
        </button>
      </motion.div>
    </motion.div>
  );
};
