import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Arrow, LevelData, Direction, Point } from '../types';
import { audio } from '../lib/Audio';
import { getArrowColorItem } from '../lib/ArrowColors';
import { Lightbulb, RotateCcw, ZoomIn, ZoomOut, Maximize, Ruler, Pointer, Play } from 'lucide-react';
import { TransformWrapper, TransformComponent, ReactZoomPanPinchRef } from 'react-zoom-pan-pinch';
import { BannerAd } from './BannerAd';
import { CoinIcon } from './CoinIcon';

export const RESTART_COST = 200;

interface Props {
  levelData: LevelData;
  onWin: () => void;
  onMistake: () => void;
  requestHint: (onSuccess: () => void) => void;
  onRequestRestart: (onConfirmed: () => void) => void;
  haptics: boolean;
  selectedColor: string;
  hints: number;
  coins: number;
  freeResets: number;
}

const S = 50; // Cell size in SVG units
const CORNER_R = 21; // Generous curve radius for smooth snake-like bends
const ESCAPE_DURATION_MS = 460;
const TAP_MAX_MOVE_PX = 14;
const HIT_RADIUS_SVG = 38; // Forgiving hit radius around every arrow body/head

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-4) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

function getHeadAnchor(arrow: Arrow): { x: number; y: number } {
  const head = arrow.cells[arrow.cells.length - 1];
  const baseX = head.x * S + S / 2;
  const baseY = head.y * S + S / 2;
  if (arrow.cells.length === 1) {
    if (arrow.direction === 'LEFT') return { x: baseX - 6, y: baseY };
    if (arrow.direction === 'RIGHT') return { x: baseX + 6, y: baseY };
    if (arrow.direction === 'UP') return { x: baseX, y: baseY - 6 };
    if (arrow.direction === 'DOWN') return { x: baseX, y: baseY + 6 };
  }
  return { x: baseX, y: baseY };
}

function distanceToArrow(px: number, py: number, arrow: Arrow): number {
  const cells = arrow.cells;
  if (cells.length === 1) {
    const cx = cells[0].x * S + S / 2;
    const cy = cells[0].y * S + S / 2;
    return Math.hypot(px - cx, py - cy);
  }
  let best = Infinity;
  for (let i = 0; i < cells.length - 1; i++) {
    const x1 = cells[i].x * S + S / 2;
    const y1 = cells[i].y * S + S / 2;
    const x2 = cells[i + 1].x * S + S / 2;
    const y2 = cells[i + 1].y * S + S / 2;
    const d = distToSegment(px, py, x1, y1, x2, y2);
    if (d < best) best = d;
  }
  // Slightly widen sensitivity right around the arrowhead tip
  const head = getHeadAnchor(arrow);
  const tipOffset = 10;
  const tx =
    head.x + (arrow.direction === 'RIGHT' ? tipOffset : arrow.direction === 'LEFT' ? -tipOffset : 0);
  const ty =
    head.y + (arrow.direction === 'DOWN' ? tipOffset : arrow.direction === 'UP' ? -tipOffset : 0);
  const headDist = Math.hypot(px - tx, py - ty) - 3;
  return Math.min(best, headDist);
}

function buildSmoothArrowPath(
  arrow: Arrow,
  headAnchorX: number,
  headAnchorY: number
): { d: string; bodyLength: number } {
  if (arrow.cells.length === 1) {
    const tailOffset = 28;
    let sx = headAnchorX;
    let sy = headAnchorY;
    if (arrow.direction === 'UP') sy += tailOffset;
    else if (arrow.direction === 'DOWN') sy -= tailOffset;
    else if (arrow.direction === 'LEFT') sx += tailOffset;
    else if (arrow.direction === 'RIGHT') sx -= tailOffset;
    return {
      d: `M ${sx} ${sy} L ${headAnchorX} ${headAnchorY}`,
      bodyLength: tailOffset,
    };
  }

  const pts: Point[] = arrow.cells.map((c) => ({
    x: c.x * S + S / 2,
    y: c.y * S + S / 2,
  }));

  let d = `M ${pts[0].x} ${pts[0].y}`;
  let length = 0;
  let lastX = pts[0].x;
  let lastY = pts[0].y;

  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;

    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);

    const cross = Math.abs(v1x * v2y - v1y * v2x);
    if (cross < 0.01 || len1 < 1 || len2 < 1) {
      d += ` L ${curr.x} ${curr.y}`;
      length += Math.hypot(curr.x - lastX, curr.y - lastY);
      lastX = curr.x;
      lastY = curr.y;
      continue;
    }

    const r = Math.min(CORNER_R, len1 * 0.48, len2 * 0.48);
    const startX = curr.x - (v1x / len1) * r;
    const startY = curr.y - (v1y / len1) * r;
    const endX = curr.x + (v2x / len2) * r;
    const endY = curr.y + (v2y / len2) * r;

    d += ` L ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`;
    length += Math.hypot(startX - lastX, startY - lastY) + Math.PI * 0.5 * r * 0.92;
    lastX = endX;
    lastY = endY;
  }

  const endPt = pts[pts.length - 1];
  d += ` L ${endPt.x} ${endPt.y}`;
  length += Math.hypot(endPt.x - lastX, endPt.y - lastY);

  return { d, bodyLength: length };
}

interface ArrowItemProps {
  arrow: Arrow;
  isEscaping: boolean;
  isHinted: boolean;
  isShaking: boolean;
  paintRef: string;
  isWhite: boolean;
  escapeDist: number;
  getArrowHead: (dir: Direction, cx: number, cy: number) => string;
}

const ArrowItem = React.memo(
  ({
    arrow,
    isEscaping,
    isHinted,
    isShaking,
    paintRef,
    isWhite,
    escapeDist,
    getArrowHead,
  }: ArrowItemProps) => {
    const { x: headAnchorX, y: headAnchorY } = getHeadAnchor(arrow);

    const { d, bodyLength } = React.useMemo(
      () => buildSmoothArrowPath(arrow, headAnchorX, headAnchorY),
      [arrow, headAnchorX, headAnchorY]
    );

    let dx = 0;
    let dy = 0;
    if (arrow.direction === 'UP') dy = -escapeDist;
    if (arrow.direction === 'DOWN') dy = escapeDist;
    if (arrow.direction === 'LEFT') dx = -escapeDist;
    if (arrow.direction === 'RIGHT') dx = escapeDist;

    const fullPath = `${d} L ${headAnchorX + dx} ${headAnchorY + dy}`;

    const isLightColor = isWhite && !isShaking && !isEscaping && !isHinted;
    const color = isShaking
      ? '#EF4444'
      : isEscaping
      ? '#2563EB'
      : isHinted
      ? '#F59E0B'
      : paintRef;

    const strokeWidth = arrow.cells.length === 1 ? 11 : 10;

    return (
      <motion.g
        animate={isShaking ? { x: [-5, 5, -4, 4, 0] } : { x: 0 }}
        transition={{ duration: 0.24 }}
        style={{ willChange: 'transform', pointerEvents: 'none' }}
      >
        {isLightColor && (
          <path
            d={d}
            stroke="#334155"
            strokeWidth={strokeWidth + 4.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            opacity="0.5"
          />
        )}

        <motion.path
          style={{ willChange: 'stroke-dashoffset' }}
          d={fullPath}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
          strokeDasharray={`${Math.max(bodyLength, 0.1)} ${escapeDist + 2600}`}
          initial={{ strokeDashoffset: 0 }}
          animate={isEscaping ? { strokeDashoffset: -escapeDist } : { strokeDashoffset: 0 }}
          transition={{ duration: ESCAPE_DURATION_MS / 1000, ease: [0.32, 0.04, 0.25, 1] }}
        />

        <motion.g
          style={{ willChange: 'transform' }}
          initial={{ x: 0, y: 0 }}
          animate={isEscaping ? { x: dx, y: dy } : { x: 0, y: 0 }}
          transition={{ duration: ESCAPE_DURATION_MS / 1000, ease: [0.32, 0.04, 0.25, 1] }}
        >
          <polygon
            points={getArrowHead(arrow.direction, headAnchorX, headAnchorY)}
            fill={color}
            stroke={isLightColor ? '#334155' : color}
            strokeWidth={isLightColor ? '2.5' : '3'}
            strokeLinejoin="round"
          />
        </motion.g>

        {isHinted && !isEscaping && (
          <motion.g
            initial={{ y: -8, opacity: 0 }}
            animate={{ y: [0, -10, 0], opacity: 1 }}
            transition={{ repeat: Infinity, duration: 0.9, ease: 'easeInOut' }}
            className="pointer-events-none"
          >
            <foreignObject
              x={headAnchorX - 44}
              y={headAnchorY - 44}
              width="88"
              height="88"
              style={{ overflow: 'visible' }}
            >
              <div className="flex items-center justify-center w-full h-full">
                <div className="relative flex items-center justify-center">
                  <div className="absolute inset-0 bg-amber-300 rounded-full animate-ping opacity-45 blur-sm" />
                  <Pointer
                    size={76}
                    fill="#FFFFFF"
                    stroke="#0F172A"
                    strokeWidth={1.75}
                    className="drop-shadow-xl relative z-10"
                  />
                </div>
              </div>
            </foreignObject>
          </motion.g>
        )}
      </motion.g>
    );
  },
  (prev, next) =>
    prev.isEscaping === next.isEscaping &&
    prev.isHinted === next.isHinted &&
    prev.isShaking === next.isShaking &&
    prev.paintRef === next.paintRef &&
    prev.isWhite === next.isWhite &&
    prev.escapeDist === next.escapeDist
);

export const ArrowBoard: React.FC<Props> = ({
  levelData,
  onWin,
  onMistake,
  requestHint,
  onRequestRestart,
  haptics,
  selectedColor,
  hints,
  coins,
  freeResets,
}) => {
  const [arrows, setArrows] = useState<Arrow[]>(levelData.arrows);
  const [escapingIds, setEscapingIds] = useState<string[]>([]);
  const [hintedId, setHintedId] = useState<string | null>(null);
  const [shakeId, setShakeId] = useState<string | null>(null);
  const [isScaleMode, setIsScaleMode] = useState(false);
  const [showRestartConfirm, setShowRestartConfirm] = useState(false);

  const arrowsRef = useRef<Arrow[]>(levelData.arrows);
  const escapingIdsRef = useRef<string[]>([]);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const transformRef = useRef<ReactZoomPanPinchRef | null>(null);

  // Deterministic timers for escape removal, win trigger, and shake clearing
  const escapeTimersRef = useRef<Map<string, number>>(new Map());
  const shakeTimerRef = useRef<number | null>(null);
  const winTimerRef = useRef<number | null>(null);
  const winTriggeredRef = useRef(false);

  // Capture-phase single-pointer tap tracking (immune to TransformComponent cancel glitches)
  const activePointersRef = useRef<Set<number>>(new Set());
  const tapStartRef = useRef<{ x: number; y: number; time: number; pointerId: number } | null>(null);
  const isPinchRef = useRef(false);

  const gradUid = React.useId().replace(/:/g, '');
  const colorItem = getArrowColorItem(selectedColor);
  const gradId = `boardArrowGrad_${gradUid}`;
  const paintRef = colorItem.isGradient ? `url(#${gradId})` : colorItem.accentHex;
  const isWhite = colorItem.id.toUpperCase() === '#FFFFFF';

  const boardW = levelData.width * S;
  const boardH = levelData.height * S;
  const escapeDist = Math.max(2200, Math.max(boardW, boardH) * 1.5);
  const hasFreeReset = freeResets > 0;
  const canAffordRestart = coins >= RESTART_COST;

  const clearAllTimers = useCallback(() => {
    escapeTimersRef.current.forEach((tid) => window.clearTimeout(tid));
    escapeTimersRef.current.clear();
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = null;
    }
    if (winTimerRef.current !== null) {
      window.clearTimeout(winTimerRef.current);
      winTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearAllTimers();
    winTriggeredRef.current = false;
    setArrows(levelData.arrows);
    arrowsRef.current = levelData.arrows;
    escapingIdsRef.current = [];
    setEscapingIds([]);
    setHintedId(null);
    setShakeId(null);
    setIsScaleMode(false);
    setShowRestartConfirm(false);
    const tid = window.setTimeout(() => transformRef.current?.resetTransform(0), 20);
    return () => {
      window.clearTimeout(tid);
    };
  }, [levelData, clearAllTimers]);

  useEffect(() => {
    return () => clearAllTimers();
  }, [clearAllTimers]);

  const { silhouetteOutline, silhouetteFill } = React.useMemo(() => {
    const seen = new Set<string>();
    const outline: React.ReactElement[] = [];
    const fill: React.ReactElement[] = [];
    levelData.arrows.forEach((a) => {
      a.cells.forEach((c) => {
        const key = `${c.x},${c.y}`;
        if (seen.has(key)) return;
        seen.add(key);
        outline.push(
          <rect
            key={`o_${key}`}
            x={c.x * S - 5}
            y={c.y * S - 5}
            width={S + 10}
            height={S + 10}
            rx={24}
            fill="#CBD5E1"
          />
        );
        fill.push(
          <rect
            key={`f_${key}`}
            x={c.x * S - 1}
            y={c.y * S - 1}
            width={S + 2}
            height={S + 2}
            rx={20}
            fill="#E7EEF8"
          />
        );
      });
    });
    return { silhouetteOutline: outline, silhouetteFill: fill };
  }, [levelData.arrows]);

  const triggerHaptic = useCallback(
    (type: 'light' | 'heavy') => {
      if (!haptics || typeof navigator === 'undefined' || !navigator.vibrate) return;
      try {
        navigator.vibrate(type === 'light' ? 10 : 28);
      } catch {}
    },
    [haptics]
  );

  const checkCanEscape = useCallback(
    (arrow: Arrow, currentArrows: Arrow[], currentlyEscaping: string[]) => {
      const solidArrows = currentArrows.filter(
        (a) => !currentlyEscaping.includes(a.id) && a.id !== arrow.id
      );
      const grid = new Uint8Array(levelData.width * levelData.height);
      for (let i = 0; i < solidArrows.length; i++) {
        const cells = solidArrows[i].cells;
        for (let j = 0; j < cells.length; j++) {
          const c = cells[j];
          grid[c.y * levelData.width + c.x] = 1;
        }
      }

      const head = arrow.cells[arrow.cells.length - 1];
      let cx = head.x;
      let cy = head.y;
      while (true) {
        if (arrow.direction === 'UP') cy--;
        else if (arrow.direction === 'DOWN') cy++;
        else if (arrow.direction === 'LEFT') cx--;
        else if (arrow.direction === 'RIGHT') cx++;

        if (cx < 0 || cx >= levelData.width || cy < 0 || cy >= levelData.height) return true;
        if (grid[cy * levelData.width + cx] === 1) return false;
      }
    },
    [levelData.width, levelData.height]
  );

  const handleEscapeComplete = useCallback(
    (id: string) => {
      escapeTimersRef.current.delete(id);
      const nextArrows = arrowsRef.current.filter((a) => a.id !== id);
      const nextEscaping = escapingIdsRef.current.filter((e) => e !== id);
      arrowsRef.current = nextArrows;
      escapingIdsRef.current = nextEscaping;
      setArrows(nextArrows);
      setEscapingIds(nextEscaping);

      if (nextArrows.length === 0 && !winTriggeredRef.current) {
        winTriggeredRef.current = true;
        winTimerRef.current = window.setTimeout(() => onWin(), 90);
      }
    },
    [onWin]
  );

  const handleTap = useCallback(
    (arrow: Arrow) => {
      audio.unlock();
      const currentEscaping = escapingIdsRef.current;
      const currentArrows = arrowsRef.current;

      if (currentEscaping.includes(arrow.id)) return;

      if (checkCanEscape(arrow, currentArrows, currentEscaping)) {
        audio.playPop();
        triggerHaptic('light');
        const nextEscaping = [...currentEscaping, arrow.id];
        escapingIdsRef.current = nextEscaping;
        setEscapingIds(nextEscaping);
        setHintedId((curr) => (curr === arrow.id ? null : curr));

        // Deterministic removal timer guarantees arrow never gets stuck mid-flight
        const existing = escapeTimersRef.current.get(arrow.id);
        if (existing) window.clearTimeout(existing);
        const tid = window.setTimeout(() => handleEscapeComplete(arrow.id), ESCAPE_DURATION_MS + 20);
        escapeTimersRef.current.set(arrow.id, tid);
      } else {
        audio.playError();
        triggerHaptic('heavy');
        setShakeId(arrow.id);
        if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
        shakeTimerRef.current = window.setTimeout(() => {
          setShakeId((curr) => (curr === arrow.id ? null : curr));
          shakeTimerRef.current = null;
        }, 260);
        onMistake();
      }
    },
    [checkCanEscape, triggerHaptic, handleEscapeComplete, onMistake]
  );

  // Convert exact client screen coordinate into SVG board space (accurate at every zoom/pan level)
  const findArrowAtClientPoint = useCallback((clientX: number, clientY: number): Arrow | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;

    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const svgPt = pt.matrixTransform(ctm.inverse());

    const activeArrows = arrowsRef.current;
    const escaping = escapingIdsRef.current;
    let bestArrow: Arrow | null = null;
    let bestDist = HIT_RADIUS_SVG;

    for (let i = 0; i < activeArrows.length; i++) {
      const a = activeArrows[i];
      if (escaping.includes(a.id)) continue;
      const d = distanceToArrow(svgPt.x, svgPt.y, a);
      if (d < bestDist) {
        bestDist = d;
        bestArrow = a;
      }
    }

    return bestArrow;
  }, []);

  // Capture-phase tap detection on the board container so every single tap fires on the very first press
  const handleBoardPointerDownCapture = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement | null)?.closest('button')) return;
    activePointersRef.current.add(e.pointerId);
    if (activePointersRef.current.size > 1) {
      isPinchRef.current = true;
      tapStartRef.current = null;
      return;
    }
    isPinchRef.current = false;
    tapStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      time: performance.now(),
      pointerId: e.pointerId,
    };
  }, []);

  const handleBoardPointerUpCapture = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      activePointersRef.current.delete(e.pointerId);
      const start = tapStartRef.current;
      if (activePointersRef.current.size === 0) {
        tapStartRef.current = null;
      }
      if (!start || isPinchRef.current || start.pointerId !== e.pointerId) {
        if (activePointersRef.current.size === 0) isPinchRef.current = false;
        return;
      }
      if ((e.target as HTMLElement | null)?.closest('button')) return;

      const moveDist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
      const elapsed = performance.now() - start.time;
      if (moveDist <= TAP_MAX_MOVE_PX && elapsed <= 650) {
        const hit = findArrowAtClientPoint(e.clientX, e.clientY);
        if (hit) {
          handleTap(hit);
        }
      }
    },
    [findArrowAtClientPoint, handleTap]
  );

  const handleBoardPointerCancelCapture = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size === 0) {
      tapStartRef.current = null;
      isPinchRef.current = false;
    }
  }, []);

  const executeBoardReset = () => {
    clearAllTimers();
    winTriggeredRef.current = false;
    arrowsRef.current = levelData.arrows;
    escapingIdsRef.current = [];
    setArrows(levelData.arrows);
    setEscapingIds([]);
    setHintedId(null);
    setShakeId(null);
    setIsScaleMode(false);
    transformRef.current?.resetTransform(200);
  };

  const handleConfirmRestart = () => {
    setShowRestartConfirm(false);
    onRequestRestart(() => {
      executeBoardReset();
    });
  };

  const handleHintClick = () => {
    audio.unlock();
    const valid = arrowsRef.current.find(
      (a) =>
        !escapingIdsRef.current.includes(a.id) &&
        checkCanEscape(a, arrowsRef.current, escapingIdsRef.current)
    );
    if (!valid) return;
    requestHint(() => {
      setHintedId(valid.id);
    });
  };

  const handleScaleClick = () => {
    audio.playTap();
    setIsScaleMode((v) => !v);
  };

  const sightLines = React.useMemo(() => {
    if (!isScaleMode) return null;
    const grid = new Uint8Array(levelData.width * levelData.height);
    arrows.forEach((a) => {
      if (!escapingIds.includes(a.id)) {
        a.cells.forEach((c) => {
          grid[c.y * levelData.width + c.x] = 1;
        });
      }
    });

    const elements: React.ReactElement[] = [];

    arrows.forEach((arrow) => {
      if (escapingIds.includes(arrow.id)) return;
      const head = arrow.cells[arrow.cells.length - 1];
      const sx = head.x * S + S / 2;
      const sy = head.y * S + S / 2;

      let cx = head.x;
      let cy = head.y;
      let blocked = false;
      while (true) {
        if (arrow.direction === 'UP') cy--;
        else if (arrow.direction === 'DOWN') cy++;
        else if (arrow.direction === 'LEFT') cx--;
        else if (arrow.direction === 'RIGHT') cx++;

        if (cx < 0 || cx >= levelData.width || cy < 0 || cy >= levelData.height) {
          break;
        }
        const isOwn = arrow.cells.some((c) => c.x === cx && c.y === cy);
        if (!isOwn && grid[cy * levelData.width + cx] === 1) {
          blocked = true;
          break;
        }
      }

      if (!blocked) {
        let ex = sx;
        let ey = sy;
        if (arrow.direction === 'UP') ey = -34;
        if (arrow.direction === 'DOWN') ey = boardH + 34;
        if (arrow.direction === 'LEFT') ex = -34;
        if (arrow.direction === 'RIGHT') ex = boardW + 34;

        elements.push(
          <g key={`ray_${arrow.id}`} className="pointer-events-none">
            <line
              x1={sx}
              y1={sy}
              x2={ex}
              y2={ey}
              stroke="#10B981"
              strokeWidth="6"
              strokeDasharray="12 10"
              strokeLinecap="round"
              opacity="0.88"
            />
            <circle cx={ex} cy={ey} r="7.5" fill="#10B981" stroke="#FFFFFF" strokeWidth="2.5" />
          </g>
        );
      } else {
        const ex = cx * S + S / 2;
        const ey = cy * S + S / 2;
        elements.push(
          <g key={`ray_${arrow.id}`} className="pointer-events-none">
            <line
              x1={sx}
              y1={sy}
              x2={ex}
              y2={ey}
              stroke="#EF4444"
              strokeWidth="3.5"
              strokeDasharray="7 8"
              strokeLinecap="round"
              opacity="0.58"
            />
            <circle cx={ex} cy={ey} r="9" fill="#EF4444" fillOpacity="0.18" stroke="#EF4444" strokeWidth="2.5" />
            <path
              d={`M ${ex - 4} ${ey - 4} L ${ex + 4} ${ey + 4} M ${ex + 4} ${ey - 4} L ${ex - 4} ${ey + 4}`}
              stroke="#EF4444"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </g>
        );
      }
    });

    return elements;
  }, [isScaleMode, arrows, escapingIds, levelData.width, levelData.height, boardW, boardH]);

  const getArrowHead = useCallback((dir: Direction, cx: number, cy: number) => {
    const tip = 19;
    const back = 12;
    const width = 16.5;
    if (dir === 'UP')
      return `${cx},${cy - tip} ${cx - width},${cy + back} ${cx},${cy + back - 6} ${cx + width},${cy + back}`;
    if (dir === 'DOWN')
      return `${cx},${cy + tip} ${cx - width},${cy - back} ${cx},${cy - back + 6} ${cx + width},${cy - back}`;
    if (dir === 'LEFT')
      return `${cx - tip},${cy} ${cx + back},${cy - width} ${cx + back - 6},${cy} ${cx + back},${cy + width}`;
    if (dir === 'RIGHT')
      return `${cx + tip},${cy} ${cx - back},${cy - width} ${cx - back + 6},${cy} ${cx - back},${cy + width}`;
    return '';
  }, []);

  const remainingCount = Math.max(0, arrows.length - escapingIds.length);
  const totalCount = levelData.arrows.length;

  return (
    <div className="flex flex-col h-full w-full justify-between items-center relative">
      {/* Main Play Area */}
      <div className="flex-1 w-full max-w-4xl mx-auto px-3 pt-1 flex flex-col min-h-0 justify-between items-center">
        {/* Progress indicator */}
        <div className="w-full max-w-md flex items-center justify-between gap-3 px-2 pb-1 text-xs font-semibold text-slate-500 tabular-nums">
          <span>
            {remainingCount} left · {totalCount} arrows
          </span>
          <div className="flex-1 max-w-[140px] h-1.5 bg-slate-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-600 rounded-full transition-transform duration-200 origin-left"
              style={{
                transform: `scaleX(${totalCount > 0 ? (totalCount - remainingCount) / totalCount : 0})`,
              }}
            />
          </div>
        </div>

        {/* Board Surface with capture-phase mathematical hit detection */}
        <div
          onPointerDownCapture={handleBoardPointerDownCapture}
          onPointerUpCapture={handleBoardPointerUpCapture}
          onPointerCancelCapture={handleBoardPointerCancelCapture}
          className="flex-1 w-full flex items-center justify-center min-h-0 relative overflow-hidden rounded-3xl board-canvas border border-slate-200/80 shadow-inner touch-none cursor-pointer select-none"
        >
          <TransformWrapper
            ref={transformRef}
            initialScale={1}
            minScale={0.5}
            maxScale={7}
            centerOnInit={true}
            wheel={{ step: 0.14 }}
            pinch={{ step: 5 }}
            doubleClick={{ disabled: true }}
          >
            {({ zoomIn, zoomOut, resetTransform }) => (
              <>
                <div className="absolute right-3 top-3 flex flex-col gap-2 z-10">
                  <button
                    onClick={() => zoomIn()}
                    aria-label="Zoom in"
                    className="w-10 h-10 bg-white/95 border border-slate-200 shadow-sm rounded-full flex items-center justify-center text-slate-700 active:scale-95 transition-transform"
                  >
                    <ZoomIn size={18} />
                  </button>
                  <button
                    onClick={() => zoomOut()}
                    aria-label="Zoom out"
                    className="w-10 h-10 bg-white/95 border border-slate-200 shadow-sm rounded-full flex items-center justify-center text-slate-700 active:scale-95 transition-transform"
                  >
                    <ZoomOut size={18} />
                  </button>
                  <button
                    onClick={() => resetTransform()}
                    aria-label="Fit shape"
                    className="w-10 h-10 bg-white/95 border border-slate-200 shadow-sm rounded-full flex items-center justify-center text-slate-700 active:scale-95 transition-transform"
                  >
                    <Maximize size={18} />
                  </button>
                </div>

                {isScaleMode && (
                  <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2.5 bg-white/92 backdrop-blur-sm border border-slate-200 px-3 py-1.5 rounded-full text-[11px] font-bold text-slate-700 shadow-sm z-10">
                    <span className="flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                      Clear
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                      Blocked
                    </span>
                  </div>
                )}

                {levelData.width >= 26 && (
                  <div className="pointer-events-none absolute left-3 bottom-3 bg-slate-900/70 backdrop-blur-sm text-white text-[11px] font-semibold px-2.5 py-1 rounded-full">
                    Pinch or + to zoom
                  </div>
                )}

                <TransformComponent
                  wrapperStyle={{ width: '100%', height: '100%' }}
                  contentStyle={{
                    width: '100%',
                    height: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '10px',
                  }}
                >
                  <svg
                    ref={svgRef}
                    viewBox={`-44 -44 ${boardW + 88} ${boardH + 88}`}
                    preserveAspectRatio="xMidYMid meet"
                    className="w-full h-full overflow-visible"
                  >
                    {colorItem.isGradient && colorItem.gradientStops && (
                      <defs>
                        <linearGradient
                          id={gradId}
                          x1="0"
                          y1="0"
                          x2={boardW}
                          y2={boardH}
                          gradientUnits="userSpaceOnUse"
                        >
                          {colorItem.gradientStops.map((stop) => (
                            <stop key={stop.offset} offset={stop.offset} stopColor={stop.color} />
                          ))}
                        </linearGradient>
                      </defs>
                    )}

                    {/* Seamless organic fruit/animal silhouette backing */}
                    <g className="pointer-events-none" opacity="0.58">
                      {silhouetteOutline}
                      {silhouetteFill}
                    </g>

                    {/* Laser sight rays rendered clearly */}
                    {isScaleMode && <g className="pointer-events-none">{sightLines}</g>}

                    <AnimatePresence>
                      {arrows.map((arrow) => (
                        <ArrowItem
                          key={arrow.id}
                          arrow={arrow}
                          isEscaping={escapingIds.includes(arrow.id)}
                          isHinted={hintedId === arrow.id}
                          isShaking={shakeId === arrow.id}
                          paintRef={paintRef}
                          isWhite={isWhite}
                          escapeDist={escapeDist}
                          getArrowHead={getArrowHead}
                        />
                      ))}
                    </AnimatePresence>
                  </svg>
                </TransformComponent>
              </>
            )}
          </TransformWrapper>
        </div>

        {/* Classic Round Circular Buttons — Hint | Sight Lasers | Restart (Free x3 -> 200 Coins -> Ad) */}
        <div className="flex flex-row justify-center items-center gap-6 py-3.5">
          <button
            onClick={handleHintClick}
            aria-label="Hint"
            className="w-16 h-16 rounded-full bg-white border border-blue-200 shadow-[0_6px_0_rgba(191,219,254,0.9),0_10px_20px_rgba(37,99,235,0.14)] flex items-center justify-center text-blue-600 active:translate-y-1 active:shadow-sm transition-all relative"
          >
            <Lightbulb size={28} strokeWidth={2.2} />
            <span className="absolute -top-1.5 -right-1.5 min-w-[26px] h-[22px] px-1.5 rounded-full bg-blue-600 text-white text-[10px] font-extrabold border-2 border-white shadow-sm flex items-center justify-center leading-none tabular-nums">
              {hints > 0 ? hints : 'Ad'}
            </span>
          </button>

          <button
            onClick={handleScaleClick}
            aria-label="Sight mode"
            className={`w-16 h-16 rounded-full border flex items-center justify-center active:translate-y-1 active:shadow-sm transition-all ${
              isScaleMode
                ? 'bg-emerald-600 border-emerald-700 text-white shadow-[0_6px_0_rgba(4,120,87,0.8),0_10px_20px_rgba(16,185,129,0.28)]'
                : 'bg-white border-emerald-200 text-emerald-600 shadow-[0_6px_0_rgba(167,243,208,0.9),0_10px_20px_rgba(16,185,129,0.14)]'
            }`}
          >
            <Ruler size={28} strokeWidth={2.2} />
          </button>

          <button
            onClick={() => {
              audio.playTap();
              setShowRestartConfirm(true);
            }}
            aria-label="Restart level"
            className="w-16 h-16 rounded-full bg-white border border-amber-200 shadow-[0_6px_0_rgba(253,230,138,0.9),0_10px_20px_rgba(245,158,11,0.15)] flex items-center justify-center text-slate-800 active:translate-y-1 active:shadow-sm transition-all relative"
          >
            <RotateCcw size={27} strokeWidth={2.2} />
            <span
              className={`absolute -top-1.5 -right-2 min-w-[28px] h-[22px] px-1.5 rounded-full text-white text-[10px] font-extrabold border-2 border-white shadow-sm flex items-center justify-center leading-none tabular-nums ${
                hasFreeReset
                  ? 'bg-emerald-500'
                  : canAffordRestart
                  ? 'bg-amber-500'
                  : 'bg-rose-500'
              }`}
            >
              {hasFreeReset ? freeResets : canAffordRestart ? RESTART_COST : 'Ad'}
            </span>
          </button>
        </div>
      </div>

      {/* Dedicated Bottom Banner Ad */}
      <BannerAd />

      {/* Restart Confirmation Modal (Free x3 -> 200 Coins -> Rewarded Ad) */}
      <AnimatePresence>
        {showRestartConfirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-sm flex items-center justify-center p-5"
            onClick={() => setShowRestartConfirm(false)}
          >
            <motion.div
              initial={{ scale: 0.92, y: 18, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.92, y: 14, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs bg-white rounded-3xl p-6 shadow-2xl border border-slate-200 flex flex-col items-center text-center"
            >
              <div
                className={`w-16 h-16 rounded-full border flex items-center justify-center mb-3 ${
                  hasFreeReset
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-600'
                    : 'bg-amber-50 border-amber-200 text-amber-600'
                }`}
              >
                <RotateCcw size={30} strokeWidth={2.4} />
              </div>
              <h3 className="font-display text-2xl font-extrabold text-slate-900 mb-1">
                Restart Level?
              </h3>
              <p className="text-sm text-slate-500 mb-5">
                {hasFreeReset
                  ? `Use 1 free restart (${freeResets} left) to reset all arrows and refill 3 hearts.`
                  : canAffordRestart
                  ? `Use ${RESTART_COST} coins to reset all arrows and refill 3 hearts.`
                  : `You need ${RESTART_COST} coins to restart. Watch a short ad to restart for free!`}
              </p>

              <button
                onClick={handleConfirmRestart}
                className={`w-full min-h-[52px] rounded-full font-display font-extrabold text-base flex items-center justify-center gap-2 mb-2.5 active:translate-y-[1px] transition-all tabular-nums ${
                  hasFreeReset
                    ? 'bg-gradient-to-b from-emerald-500 to-emerald-600 border-b-[4px] border-emerald-800 text-white shadow-md shadow-emerald-500/25'
                    : canAffordRestart
                    ? 'bg-gradient-to-b from-amber-400 to-orange-500 border-b-[4px] border-orange-700 text-white shadow-md shadow-amber-500/25'
                    : 'bg-gradient-to-b from-blue-500 to-blue-600 border-b-[4px] border-blue-800 text-white shadow-md shadow-blue-600/25'
                }`}
              >
                {hasFreeReset ? (
                  <span>Free Restart ({freeResets} left)</span>
                ) : canAffordRestart ? (
                  <>
                    <CoinIcon size={20} />
                    <span>Restart ({RESTART_COST})</span>
                  </>
                ) : (
                  <>
                    <Play size={17} className="fill-white" />
                    <span>Watch Ad to Restart</span>
                  </>
                )}
              </button>

              <button
                onClick={() => setShowRestartConfirm(false)}
                className="w-full min-h-[44px] rounded-full bg-slate-100 text-slate-700 font-display font-bold text-sm"
              >
                Cancel
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
