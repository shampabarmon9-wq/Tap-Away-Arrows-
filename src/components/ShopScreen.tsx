import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Check, Lightbulb, Lock, Play, Sparkles } from 'lucide-react';
import { SaveData } from '../types';
import { audio } from '../lib/Audio';
import { ARROW_COLORS, ArrowColorCategory, ArrowColorItem, getArrowColorItem } from '../lib/ArrowColors';
import { CoinIcon } from './CoinIcon';

export { ARROW_COLORS };
export type { ArrowColorItem };

const CATEGORIES: Array<'All' | ArrowColorCategory> = ['All', 'Classic', 'Vibrant', 'Neon', 'Luxury'];

const HINT_PACKS = [
  { id: 'hint_1', hints: 1, price: 40, label: 'Single Hint', sub: 'Reveal 1 clear arrow', accent: 'bg-blue-50 text-blue-600' },
  { id: 'hint_3', hints: 3, price: 100, label: 'Hint Pack (3)', sub: 'Best value · save 20 coins', accent: 'bg-amber-50 text-amber-600' },
  { id: 'hint_5', hints: 5, price: 150, label: 'Pro Pack (5)', sub: 'For Hard & Master levels', accent: 'bg-violet-50 text-violet-600' },
];

const SnakePreviewSvg: React.FC<{ item: ArrowColorItem; large?: boolean }> = ({ item, large = false }) => {
  const uid = React.useId().replace(/:/g, '');
  const gradId = `shopArrow_${uid}`;
  const paint = item.isGradient ? `url(#${gradId})` : item.accentHex;
  const isWhite = item.id.toUpperCase() === '#FFFFFF';

  return (
    <svg
      viewBox={large ? '0 0 210 96' : '0 0 120 74'}
      className={large ? 'w-full h-24 overflow-visible' : 'w-24 h-16 overflow-visible'}
    >
      {item.isGradient && item.gradientStops && (
        <defs>
          <linearGradient id={gradId} x1="0%" y1="100%" x2="100%" y2="0%">
            {item.gradientStops.map((s) => (
              <stop key={s.offset} offset={s.offset} stopColor={s.color} />
            ))}
          </linearGradient>
        </defs>
      )}
      {large ? (
        <>
          {isWhite && (
            <path
              d="M 18 72 L 18 46 Q 18 32 34 32 L 74 32 Q 88 32 88 46 L 88 54 Q 88 68 102 68 L 136 68 Q 150 68 150 54 L 150 40 Q 150 28 164 28 L 182 28"
              stroke="#334155"
              strokeWidth="16"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
              opacity="0.45"
            />
          )}
          <path
            d="M 18 72 L 18 46 Q 18 32 34 32 L 74 32 Q 88 32 88 46 L 88 54 Q 88 68 102 68 L 136 68 Q 150 68 150 54 L 150 40 Q 150 28 164 28 L 182 28"
            stroke={paint}
            strokeWidth="11.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <polygon
            points="198,28 171,12 178,28 171,44"
            fill={paint}
            stroke={isWhite ? '#334155' : paint}
            strokeWidth={isWhite ? '2.2' : '3'}
            strokeLinejoin="round"
          />
        </>
      ) : (
        <>
          {isWhite && (
            <path
              d="M 16 54 L 16 36 Q 16 24 28 24 L 54 24 Q 64 24 64 34 L 64 38 Q 64 46 74 46 L 88 46"
              stroke="#334155"
              strokeWidth="14"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
              opacity="0.45"
            />
          )}
          <path
            d="M 16 54 L 16 36 Q 16 24 28 24 L 54 24 Q 64 24 64 34 L 64 38 Q 64 46 74 46 L 88 46"
            stroke={paint}
            strokeWidth="9.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <polygon
            points="105,46 82,31 87,46 82,61"
            fill={paint}
            stroke={isWhite ? '#334155' : paint}
            strokeWidth={isWhite ? '2' : '2.8'}
            strokeLinejoin="round"
          />
        </>
      )}
    </svg>
  );
};

interface Props {
  save: SaveData;
  onUpdateSave: (updates: Partial<SaveData>) => void;
  onWatchAdForHint: () => void;
  onBack: () => void;
}

export const ShopScreen: React.FC<Props> = ({ save, onUpdateSave, onWatchAdForHint, onBack }) => {
  const [tab, setTab] = useState<'colors' | 'hints'>('colors');
  const [category, setCategory] = useState<'All' | ArrowColorCategory>('All');
  const [previewId, setPreviewId] = useState<string>(save.selectedColor || '#1E293B');
  const [feedback, setFeedback] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback((curr) => (curr === msg ? null : curr)), 1800);
  };

  const previewItem = getArrowColorItem(previewId);
  const previewUnlocked = save.unlockedColors.includes(previewItem.id) || previewItem.price === 0;
  const previewSelected = save.selectedColor === previewItem.id;
  const previewAffordable = save.coins >= previewItem.price;

  const visibleColors =
    category === 'All' ? ARROW_COLORS : ARROW_COLORS.filter((c) => c.category === category);

  const handleAction = (item: ArrowColorItem) => {
    const unlocked = save.unlockedColors.includes(item.id) || item.price === 0;
    const selected = save.selectedColor === item.id;
    if (selected) return;

    if (unlocked) {
      audio.playTap();
      onUpdateSave({ selectedColor: item.id });
      setPreviewId(item.id);
      showToast(`${item.name} equipped!`);
      return;
    }

    if (save.coins >= item.price) {
      audio.playCoin();
      onUpdateSave({
        coins: save.coins - item.price,
        unlockedColors: [...save.unlockedColors, item.id],
        selectedColor: item.id,
      });
      setPreviewId(item.id);
      showToast(`Unlocked ${item.name}!`);
    } else {
      audio.playError();
      showToast(`Need ${item.price - save.coins} more coins`);
    }
  };

  return (
    <motion.div
      key="shop"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 16 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="flex-1 flex flex-col bg-gradient-to-b from-[#F8FAFF] to-[#EDF2FA] h-full overflow-hidden"
    >
      {/* Header */}
      <header className="bg-white/95 backdrop-blur-md border-b border-slate-200/80 pt-safe pb-3 px-safe shrink-0 shadow-sm">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                audio.playTap();
                onBack();
              }}
              aria-label="Back to home"
              className="w-11 h-11 rounded-full bg-slate-100 border border-slate-200 border-b-[3px] border-b-slate-300 text-slate-700 flex items-center justify-center active:translate-y-[1px] active:border-b-2 transition-all"
            >
              <ArrowLeft size={21} />
            </button>
            <div>
              <h1 className="font-display text-2xl font-extrabold text-slate-900 leading-none">Shop</h1>
              <p className="text-[11px] font-semibold text-slate-400 mt-0.5 tabular-nums">
                {save.unlockedColors.length}/{ARROW_COLORS.length} Arrow Styles
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 bg-blue-50 border border-blue-200/90 border-b-[3px] border-b-blue-300 px-3 py-1.5 rounded-full text-sm font-display font-extrabold text-blue-700 tabular-nums">
              <Lightbulb size={16} className="text-blue-600" />
              <span>{save.hints}</span>
            </div>
            <div className="flex items-center gap-1.5 bg-amber-50 border border-amber-200/90 border-b-[3px] border-b-amber-300 pl-2 pr-3.5 py-1 rounded-full text-sm font-display font-extrabold text-slate-900 tabular-nums">
              <CoinIcon size={21} />
              <span>{save.coins}</span>
            </div>
          </div>
        </div>

        {/* Upgraded Pill Tabs */}
        <div className="max-w-4xl mx-auto mt-3 flex justify-center sm:justify-start">
          <div className="inline-flex p-1 bg-slate-100 rounded-full gap-1 border border-slate-200/80">
            <button
              onClick={() => {
                audio.playTap();
                setTab('colors');
              }}
              className={`px-5 py-2 text-sm font-display font-bold rounded-full transition-all whitespace-nowrap shrink-0 ${
                tab === 'colors'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Arrow Colors
            </button>
            <button
              onClick={() => {
                audio.playTap();
                setTab('hints');
              }}
              className={`px-5 py-2 text-sm font-display font-bold rounded-full transition-all whitespace-nowrap shrink-0 ${
                tab === 'hints'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Hints & Boosts
            </button>
          </div>
        </div>
      </header>

      {/* Scrollable Body */}
      <main className="flex-1 overflow-y-auto px-safe py-4 pb-safe">
        <div className="max-w-4xl mx-auto">
          {feedback && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-3.5 px-4 py-2.5 rounded-full bg-slate-900 text-white text-sm font-bold text-center shadow-lg"
            >
              {feedback}
            </motion.div>
          )}

          {tab === 'colors' ? (
            <div className="space-y-4">
              {/* Live Featured Arrow Color Preview Stage */}
              <div
                className={`rounded-3xl p-4 sm:p-5 border shadow-sm flex flex-col sm:flex-row items-center justify-between gap-4 transition-colors ${
                  previewItem.darkStage
                    ? 'bg-slate-900 border-slate-800 text-white'
                    : 'bg-white border-slate-200/90 text-slate-900'
                }`}
              >
                <div className="w-full sm:w-56 rounded-2xl px-4 py-2 flex items-center justify-center shrink-0">
                  <SnakePreviewSvg item={previewItem} large />
                </div>

                <div className="flex-1 text-center sm:text-left min-w-0">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider mb-1">
                    {previewItem.isGradient && <Sparkles size={13} className="text-amber-400" />}
                    <span className={previewItem.darkStage ? 'text-slate-300' : 'text-blue-600'}>
                      {previewItem.category} Style
                    </span>
                  </div>
                  <h2 className="font-display text-2xl font-extrabold truncate">{previewItem.name}</h2>
                  <p className={`text-xs mt-0.5 ${previewItem.darkStage ? 'text-slate-400' : 'text-slate-500'}`}>
                    {previewItem.isGradient
                      ? 'Multi-tone flowing gradient across every arrow on your board.'
                      : 'Crisp curved snake finish for all fruit and animal shapes.'}
                  </p>
                </div>

                <button
                  onClick={() => handleAction(previewItem)}
                  disabled={previewSelected}
                  className={`min-h-[48px] px-6 rounded-full font-display font-extrabold text-sm flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all active:translate-y-[1px] tabular-nums ${
                    previewSelected
                      ? previewItem.darkStage
                        ? 'bg-white/15 text-white cursor-default'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                      : previewUnlocked
                      ? 'bg-blue-600 text-white border-b-[4px] border-blue-800 shadow-md shadow-blue-600/25'
                      : previewAffordable
                      ? 'bg-gradient-to-b from-amber-400 to-orange-500 text-white border-b-[4px] border-orange-700 shadow-md shadow-amber-500/25'
                      : previewItem.darkStage
                      ? 'bg-slate-800 text-slate-400 border border-slate-700'
                      : 'bg-slate-100 text-slate-400 border border-slate-200'
                  }`}
                >
                  {previewSelected ? (
                    <>
                      <Check size={16} strokeWidth={3} />
                      <span>Equipped</span>
                    </>
                  ) : previewUnlocked ? (
                    <span>Equip Color</span>
                  ) : (
                    <>
                      {previewAffordable ? <CoinIcon size={18} /> : <Lock size={14} />}
                      <span>Unlock {previewItem.price}</span>
                    </>
                  )}
                </button>
              </div>

              {/* Category Filter Strip */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => {
                      audio.playTap();
                      setCategory(cat);
                    }}
                    className={`px-4 py-1.5 rounded-full text-xs font-display font-bold border transition-all whitespace-nowrap shrink-0 ${
                      category === cat
                        ? 'bg-slate-900 border-slate-900 text-white shadow-sm'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {/* Responsive Color Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                {visibleColors.map((item) => {
                  const isUnlocked = save.unlockedColors.includes(item.id) || item.price === 0;
                  const isSelected = save.selectedColor === item.id;
                  const isPreviewed = previewId === item.id;
                  const canAfford = save.coins >= item.price;

                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        audio.playTap();
                        setPreviewId(item.id);
                      }}
                      className={`cursor-pointer bg-white rounded-3xl p-3 flex flex-col items-center border-2 transition-all active:scale-[0.98] ${
                        isSelected
                          ? 'border-blue-600 shadow-md shadow-blue-600/15'
                          : isPreviewed
                          ? 'border-slate-400 shadow-sm'
                          : 'border-slate-200/80 hover:border-slate-300'
                      }`}
                    >
                      {/* Mini Curved Snake Stage */}
                      <div
                        className={`relative w-full h-20 rounded-2xl mb-2.5 flex items-center justify-center overflow-hidden ${
                          item.darkStage ? 'bg-slate-900' : 'bg-slate-50'
                        }`}
                      >
                        <SnakePreviewSvg item={item} />
                        {item.isGradient && (
                          <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-white/90 shadow-sm flex items-center justify-center">
                            <Sparkles size={11} className="text-amber-500" />
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 mb-2 max-w-full">
                        <span
                          className="w-3 h-3 rounded-full ring-1 ring-black/10 shrink-0"
                          style={{ background: item.swatchCss }}
                        />
                        <span className="text-xs font-display font-bold text-slate-900 truncate">
                          {item.name}
                        </span>
                      </div>

                      {isSelected ? (
                        <div className="w-full min-h-[38px] rounded-full bg-blue-600 text-white text-xs font-display font-extrabold flex items-center justify-center gap-1.5">
                          <Check size={14} strokeWidth={3} />
                          <span>Equipped</span>
                        </div>
                      ) : isUnlocked ? (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAction(item);
                          }}
                          className="w-full min-h-[38px] rounded-full bg-slate-100 border border-slate-200 border-b-[3px] border-b-slate-300 text-slate-800 text-xs font-display font-extrabold active:translate-y-[1px] transition-all"
                        >
                          Use Color
                        </button>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAction(item);
                          }}
                          className={`w-full min-h-[38px] rounded-full text-xs font-display font-extrabold flex items-center justify-center gap-1.5 transition-all active:translate-y-[1px] tabular-nums ${
                            canAfford
                              ? 'bg-gradient-to-b from-amber-400 to-orange-500 border-b-[3px] border-orange-700 text-white shadow-sm'
                              : 'bg-slate-100 border border-slate-200 text-slate-400'
                          }`}
                        >
                          {canAfford ? <CoinIcon size={16} /> : <Lock size={13} />}
                          <span>{item.price}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-3.5 max-w-lg mx-auto pt-1">
              {/* Watch Ad Free Hint */}
              <div className="bg-white rounded-3xl p-4 border-2 border-blue-200 shadow-sm flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="w-13 h-13 rounded-2xl bg-gradient-to-br from-blue-500 to-blue-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-blue-500/25">
                    <Lightbulb size={26} />
                  </div>
                  <div>
                    <div className="font-display font-extrabold text-slate-900">Free Hint</div>
                    <div className="text-xs font-medium text-slate-500">Watch a short ad for +1 hint</div>
                  </div>
                </div>
                <button
                  onClick={onWatchAdForHint}
                  className="min-h-[44px] px-5 rounded-full bg-gradient-to-b from-blue-500 to-blue-600 border-b-[4px] border-blue-800 text-white text-sm font-display font-extrabold flex items-center gap-1.5 active:translate-y-[1px] transition-all whitespace-nowrap shrink-0"
                >
                  <Play size={14} className="fill-white" />
                  <span>Watch Ad</span>
                </button>
              </div>

              {HINT_PACKS.map((pack) => {
                const canAfford = save.coins >= pack.price;
                return (
                  <div
                    key={pack.id}
                    className="bg-white rounded-3xl p-4 border border-slate-200/90 shadow-sm flex items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className={`w-13 h-13 rounded-2xl flex items-center justify-center shrink-0 ${pack.accent}`}>
                        <Lightbulb size={26} />
                      </div>
                      <div>
                        <div className="font-display font-extrabold text-slate-900">{pack.label}</div>
                        <div className="text-xs font-medium text-slate-500">{pack.sub}</div>
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        if (canAfford) {
                          audio.playCoin();
                          onUpdateSave({
                            coins: save.coins - pack.price,
                            hints: save.hints + pack.hints,
                          });
                          showToast(`Added +${pack.hints} hint${pack.hints > 1 ? 's' : ''}!`);
                        } else {
                          audio.playError();
                          showToast(`Need ${pack.price - save.coins} more coins`);
                        }
                      }}
                      className={`min-h-[44px] px-5 rounded-full text-sm font-display font-extrabold flex items-center gap-1.5 active:translate-y-[1px] transition-all whitespace-nowrap shrink-0 tabular-nums ${
                        canAfford
                          ? 'bg-gradient-to-b from-amber-400 to-orange-500 border-b-[4px] border-orange-700 text-white shadow-sm'
                          : 'bg-slate-100 border border-slate-200 text-slate-400'
                      }`}
                    >
                      <CoinIcon size={17} />
                      <span>{pack.price}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </motion.div>
  );
};
