import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Lightbulb, Play, RotateCw, Sparkles, X } from 'lucide-react';
import { audio } from '../lib/Audio';
import { CoinIcon } from './CoinIcon';

export interface SpinPrize {
  id: number;
  label: string;
  coins: number;
  hints: number;
  bg: string;
  textColor: string;
  subColor: string;
  weight: number;
}

const PRIZES: SpinPrize[] = [
  { id: 0, label: '15', coins: 15, hints: 0, bg: '#2563EB', textColor: '#FFFFFF', subColor: '#BFDBFE', weight: 22 },
  { id: 1, label: '30', coins: 30, hints: 0, bg: '#F59E0B', textColor: '#451A03', subColor: '#78350F', weight: 18 },
  { id: 2, label: '1 Hint', coins: 0, hints: 1, bg: '#10B981', textColor: '#FFFFFF', subColor: '#D1FAE5', weight: 14 },
  { id: 3, label: '60', coins: 60, hints: 0, bg: '#1E293B', textColor: '#FDE047', subColor: '#CBD5E1', weight: 14 },
  { id: 4, label: '25', coins: 25, hints: 0, bg: '#7C3AED', textColor: '#FFFFFF', subColor: '#DDD6FE', weight: 18 },
  { id: 5, label: '120', coins: 120, hints: 0, bg: '#D97706', textColor: '#FFFFFF', subColor: '#FEF3C7', weight: 7 },
  { id: 6, label: '2 Hints', coins: 0, hints: 2, bg: '#0284C7', textColor: '#FFFFFF', subColor: '#BAE6FD', weight: 5 },
  { id: 7, label: '250', coins: 250, hints: 0, bg: '#DC2626', textColor: '#FEF08A', subColor: '#FECACA', weight: 2 },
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

// Memoized static wheel SVG so state changes never re-render the wheel geometry
const WheelSvg = React.memo(() => {
  const wedges = useMemo(
    () =>
      PRIZES.map((prize, idx) => {
        const startAngle = idx * SLICE_ANGLE;
        const endAngle = startAngle + SLICE_ANGLE;
        const midAngle = startAngle + SLICE_ANGLE / 2;
        const labelPos = polarToCartesian(120, 120, 78, midAngle);
        const subPos = polarToCartesian(120, 120, 56, midAngle);
        return (
          <g key={prize.id}>
            <path
              d={describeArcSlice(120, 120, 120, startAngle, endAngle)}
              fill={prize.bg}
              stroke="#FEF3C7"
              strokeWidth="1.6"
              strokeOpacity="0.7"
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
      }),
    []
  );

  return (
    <svg viewBox="0 0 240 240" className="w-full h-full" textRendering="optimizeSpeed">
      {wedges}
      <circle cx="120" cy="120" r="28" fill="#0F172A" stroke="#FEF08A" strokeWidth="3.5" />
      <circle cx="120" cy="120" r="20" fill="#F59E0B" />
      <path
        d="M120 111 L122.8 116.8 L129.2 117.7 L124.5 122.2 L125.7 128.5 L120 125.5 L114.3 128.5 L115.5 122.2 L110.8 117.7 L117.2 116.8 Z"
        fill="#FFFBEB"
        stroke="#92400E"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
    </svg>
  );
});

const RimBulbsSvg = React.memo(() => (
  <svg viewBox="0 0 280 280" className="absolute inset-0 w-full h-full pointer-events-none">
    {Array.from({ length: BULB_COUNT }).map((_, i) => {
      const pos = polarToCartesian(140, 140, 129.5, (i * 360) / BULB_COUNT);
      const warm = i % 2 === 0;
      return (
        <circle
          key={i}
          cx={pos.x}
          cy={pos.y}
          r={warm ? 4 : 3.4}
          fill={warm ? '#FFFBEB' : '#FDE047'}
        />
      );
    })}
  </svg>
));

interface Props {
  isOpen: boolean;
  freeSpinAvailable: boolean;
  nextFreeSpinAt: number | null;
  isAdBusy: boolean;
  onWinPrize: (prize: SpinPrize, usedExtra: boolean) => void;
  onWatchAdForSpin: (onRewarded: () => void) => void;
  onClose: () => void;
}

function formatRemaining(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

export const DailySpinModal: React.FC<Props> = React.memo(({
  isOpen,
  freeSpinAvailable,
  nextFreeSpinAt,
  isAdBusy,
  onWinPrize,
  onWatchAdForSpin,
  onClose,
}) => {
  const [rotation, setRotation] = useState(0);
  const [isSpinning, setIsSpinning] = useState(false);
  const [wonPrize, setWonPrize] = useState<SpinPrize | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const tickTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen || freeSpinAvailable || !nextFreeSpinAt) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isOpen, freeSpinAvailable, nextFreeSpinAt]);

  useEffect(() => {
    if (!isOpen && tickTimerRef.current !== null && !isSpinning) {
      window.cancelAnimationFrame(tickTimerRef.current);
      tickTimerRef.current = null;
    }
  }, [isOpen, isSpinning]);

  useEffect(() => {
    return () => {
      if (tickTimerRef.current !== null) {
        window.cancelAnimationFrame(tickTimerRef.current);
      }
    };
  }, []);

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
    const fullSpins = 5 * 360;
    const nextRotation = rotation + fullSpins + deltaMod;

    const startAngle = rotation;
    const targetDelta = nextRotation - rotation;
    const durationMs = 3600;
    const startTime = performance.now();
    let lastSliceCrossed = Math.floor(startAngle / SLICE_ANGLE);

    setRotation(nextRotation);

    // Sync tick sound precisely to each 45-degree wedge crossing the top gold pointer
    const easeOutQuart = (x: number) => 1 - Math.pow(1 - x, 3.6);
    const tickLoop = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const currentAngle = startAngle + targetDelta * easeOutQuart(progress);
      const currentSlice = Math.floor(currentAngle / SLICE_ANGLE);
      if (currentSlice > lastSliceCrossed) {
        lastSliceCrossed = currentSlice;
        audio.playTick();
      }
      if (progress < 1) {
        tickTimerRef.current = window.requestAnimationFrame(tickLoop);
      } else {
        tickTimerRef.current = null;
        setIsSpinning(false);
        setWonPrize(prize);
        audio.playCoin();
        onWinPrize(prize, isExtra);
      }
    };
    tickTimerRef.current = window.requestAnimationFrame(tickLoop);
  };

  const handleSpinClick = () => {
    if (isSpinning || isAdBusy) return;
    if (freeSpinAvailable) {
      performSpin(false);
    } else {
      onWatchAdForSpin(() => performSpin(true));
    }
  };

  const remainingMs = nextFreeSpinAt ? Math.max(0, nextFreeSpinAt - nowMs) : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/82 items-center justify-center p-3 sm:p-4"
      style={{ display: isOpen ? 'flex' : 'none', contain: 'layout paint' }}
      onClick={() => !isSpinning && !isAdBusy && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[360px] max-h-[92dvh] overflow-y-auto no-scrollbar rounded-[30px] sm:rounded-[34px] p-5 sm:p-6 border border-amber-400/45 flex flex-col items-center relative bg-[#0F172A]"
      >
        {/* Header */}
        <div className="w-full flex items-start justify-between mb-3 sm:mb-4 relative z-10">
          <div className="min-w-0 pr-2">
            <div className="flex items-center gap-1.5 text-amber-300 text-[11px] font-extrabold uppercase tracking-wider mb-0.5">
              <Sparkles size={13} />
              <span>Bonus Wheel</span>
            </div>
            <h2 className="font-display text-2xl font-extrabold text-white leading-tight">
              Lucky Spin
            </h2>
            <p className="text-xs font-medium text-slate-300/85 mt-0.5 tabular-nums">
              {freeSpinAvailable
                ? '1 free spin ready now'
                : `Next free spin in ${formatRemaining(remainingMs)}`}
            </p>
          </div>
          <button
            onClick={() => !isSpinning && onClose()}
            disabled={isSpinning}
            aria-label="Close lucky spin"
            className="w-10 h-10 rounded-full bg-white/10 border border-white/15 text-white flex items-center justify-center active:scale-95 transition-transform disabled:opacity-40"
          >
            <X size={20} />
          </button>
        </div>

        {/* Premium Metallic Wheel Assembly */}
        <div
          className="relative w-[252px] h-[252px] sm:w-[280px] sm:h-[280px] my-1 flex items-center justify-center shrink-0"
          style={{ contain: 'layout paint' }}
        >
          <div className="absolute inset-2 rounded-full bg-gradient-to-b from-[#FEF08A] via-[#D97706] to-[#78350F] flex items-center justify-center">
            <RimBulbsSvg />
          </div>

          {/* Sculpted Gold Pointer Arrow */}
          <div className="absolute -top-1 left-1/2 -translate-x-1/2 z-30">
            <svg width="36" height="40" viewBox="0 0 36 40">
              <path
                d="M18 37 L4 8 Q4 3 9 3 L27 3 Q32 3 32 8 Z"
                fill="#F59E0B"
                stroke="#FFFBEB"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <circle cx="18" cy="11" r="4" fill="#FFFFFF" />
            </svg>
          </div>

          {/* Rotating Jewel-Tone Wheel */}
          <div
            className="relative z-10 w-[214px] h-[214px] sm:w-[238px] sm:h-[238px] rounded-full overflow-hidden border-[3px] border-[#FEF08A] bg-slate-900 gpu-layer"
            style={{
              transform: `translate3d(0, 0, 0) rotate(${rotation}deg)`,
              transition: isSpinning ? 'transform 3.6s cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
              willChange: isSpinning ? 'transform' : 'auto',
              backfaceVisibility: 'hidden',
            }}
          >
            <WheelSvg />
          </div>
        </div>

        {/* Winning Banner / Prize Hint */}
        <div className="min-h-[48px] flex items-center justify-center my-2 relative z-10 w-full">
          {wonPrize ? (
            <div className="flex items-center gap-2.5 bg-white/10 border border-amber-300/40 px-4 py-2 rounded-full text-base font-display font-extrabold text-amber-200">
              {wonPrize.hints > 0 ? (
                <Lightbulb size={20} className="text-emerald-400" />
              ) : (
                <CoinIcon size={24} />
              )}
              <span className="tabular-nums">
                Won{' '}
                {wonPrize.hints > 0
                  ? `${wonPrize.hints} Hint${wonPrize.hints > 1 ? 's' : ''}`
                  : `${wonPrize.coins} Coins`}
                !
              </span>
            </div>
          ) : (
            <p className="text-xs font-semibold text-slate-400 tracking-wide">
              Win up to 250 Coins or Free Hints
            </p>
          )}
        </div>

        {/* Tactile 3D Spin Action Button (Free every 24h, unlimited Watch Ad spins) */}
        <button
          disabled={isSpinning || isAdBusy}
          onClick={handleSpinClick}
          className={`relative z-10 w-full min-h-[54px] rounded-full font-display font-extrabold text-lg flex items-center justify-center gap-2.5 transition-transform active:translate-y-[2px] ${
            isSpinning || isAdBusy
              ? 'bg-slate-800 border border-slate-700 text-slate-400 cursor-not-allowed'
              : freeSpinAvailable
              ? 'bg-gradient-to-b from-amber-300 via-amber-400 to-orange-500 border-b-[5px] border-orange-800 text-slate-950'
              : 'bg-gradient-to-b from-blue-500 to-blue-600 border-b-[5px] border-blue-900 text-white'
          }`}
        >
          {isSpinning ? (
            <>
              <RotateCw size={20} />
              <span>Spinning...</span>
            </>
          ) : isAdBusy ? (
            <span>Loading Ad...</span>
          ) : freeSpinAvailable ? (
            <>
              <Sparkles size={20} />
              <span>Spin Free Now</span>
            </>
          ) : (
            <>
              <Play size={18} className="fill-white" />
              <span>Watch Ad to Spin</span>
            </>
          )}
        </button>
        {!freeSpinAvailable && (
          <p className="text-[11px] font-medium text-slate-400 mt-2 text-center">
            Watch ads to spin again anytime — no limit!
          </p>
        )}
      </div>
    </div>
  );
});
