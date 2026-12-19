import { Arrow, DifficultyMode, Direction, LevelData, Point, ShapeCategory } from '../types';

export interface ShapeDefinition {
  name: string;
  category: ShapeCategory;
  /** Aspect ratio (width / height) of the crisp silhouette */
  aspect: number;
  /** Normalized membership test where x,y are in [-1, 1] (y = -1 top, +1 bottom) */
  contains: (x: number, y: number) => boolean;
}

// Geometry helpers for razor-smooth parametric silhouettes
function ellipse(x: number, y: number, cx: number, cy: number, rx: number, ry: number): boolean {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  return dx * dx + dy * dy <= 1;
}

function rotEllipse(
  x: number,
  y: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angleRad: number
): boolean {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const px = x - cx;
  const py = y - cy;
  const lx = (px * c + py * s) / rx;
  const ly = (-px * s + py * c) / ry;
  return lx * lx + ly * ly <= 1;
}

function segDistSq(x: number, y: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return (x - x1) * (x - x1) + (y - y1) * (y - y1);
  let t = ((x - x1) * dx + (y - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const px = x1 + t * dx;
  const py = y1 + t * dy;
  return (x - px) * (x - px) + (y - py) * (y - py);
}

function capsule(x: number, y: number, x1: number, y1: number, x2: number, y2: number, r: number): boolean {
  return segDistSq(x, y, x1, y1, x2, y2) <= r * r;
}

function inPolygon(x: number, y: number, pts: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * 24 iconic, unmistakable fruit, animal, and classic silhouettes defined mathematically
 * so they remain razor-sharp at every level from 16×16 up to 36×36+.
 */
export const SHAPES: ShapeDefinition[] = [
  {
    name: 'Apple',
    category: 'Fruit',
    aspect: 0.96,
    contains: (x, y) => {
      // Plump unmistakable twin-cheek apple body
      const leftLobe = ellipse(x, y, -0.32, 0.14, 0.5, 0.56);
      const rightLobe = ellipse(x, y, 0.32, 0.14, 0.5, 0.56);
      const centerFill = ellipse(x, y, 0, 0.18, 0.58, 0.52);
      const bottomTaper = ellipse(x, y, -0.22, 0.44, 0.35, 0.37) || ellipse(x, y, 0.22, 0.44, 0.35, 0.37);
      // Clean apple indentation top & bottom
      const topNotch = ellipse(x, y, 0, -0.45, 0.17, 0.17);
      const botNotch = ellipse(x, y, 0, 0.87, 0.15, 0.17);
      const body = (leftLobe || rightLobe || centerFill || bottomTaper) && !topNotch && !botNotch;
      // Bold curved stem + crisp leaf attached cleanly
      const stem = capsule(x, y, -0.02, -0.26, 0.06, -0.78, 0.11);
      const leaf = rotEllipse(x, y, 0.32, -0.62, 0.28, 0.16, -0.52);
      return body || stem || leaf;
    },
  },
  {
    name: 'Fish',
    category: 'Animal',
    aspect: 1.24,
    contains: (x, y) => {
      // Streamlined plump fish body facing left
      const body = ellipse(x, y, -0.22, 0.02, 0.64, 0.48);
      const snout = ellipse(x, y, -0.72, 0.03, 0.18, 0.23);
      // Thick neck into a bold forked V-tail on the right
      const tailStem = ellipse(x, y, 0.36, 0.02, 0.16, 0.2);
      const tail = inPolygon(x, y, [
        [0.26, 0.02],
        [0.9, -0.56],
        [0.7, 0.02],
        [0.9, 0.6],
      ]);
      // Crisp top dorsal fin & bottom belly fin
      const dorsal = inPolygon(x, y, [
        [-0.38, -0.34],
        [-0.06, -0.74],
        [0.26, -0.3],
      ]);
      const ventral = inPolygon(x, y, [
        [-0.14, 0.38],
        [0.08, 0.7],
        [0.28, 0.36],
      ]);
      return body || snout || tailStem || tail || dorsal || ventral;
    },
  },
  {
    name: 'Heart',
    category: 'Classic',
    aspect: 1.08,
    contains: (x, y) => {
      // Classic smooth parametric heart
      const hx = x * 1.15;
      const hy = -(y + 0.08) * 1.21;
      const a = hx * hx + hy * hy - 0.74;
      return a * a * a - hx * hx * hy * hy * hy <= 0;
    },
  },
  {
    name: 'Butterfly',
    category: 'Animal',
    aspect: 1.24,
    contains: (x, y) => {
      const ax = Math.abs(x);
      // Bold symmetrical upper & lower wings
      const upper = rotEllipse(ax, y, 0.46, -0.25, 0.46, 0.38, -0.36);
      const lower = rotEllipse(ax, y, 0.38, 0.35, 0.32, 0.33, 0.44);
      // Solid central body
      const body = capsule(x, y, 0, -0.46, 0, 0.56, 0.14);
      // Graceful antennae connected smoothly
      const ant = capsule(ax, y, 0.04, -0.42, 0.24, -0.78, 0.075);
      return upper || lower || body || ant;
    },
  },
  {
    name: 'Strawberry',
    category: 'Fruit',
    aspect: 0.9,
    contains: (x, y) => {
      // Plump rounded shoulders tapering cleanly to berry tip
      const sy = y - 0.12;
      const width = sy < -0.58 || sy > 0.8 ? 0 : Math.pow(Math.max(0, 1 - (sy + 0.58) / 1.38), 0.72) * 0.95;
      const berry =
        sy >= -0.58 && sy <= 0.78 && Math.abs(x) <= width && (sy > -0.25 || ellipse(x, sy, 0, -0.24, 0.76, 0.38));
      // Crown of leafy sepals on top
      const stem = capsule(x, y, 0, -0.48, 0, -0.82, 0.09);
      const leafL = rotEllipse(x, y, -0.3, -0.52, 0.3, 0.14, 0.35);
      const leafR = rotEllipse(x, y, 0.3, -0.52, 0.3, 0.14, -0.35);
      const leafC = ellipse(x, y, 0, -0.52, 0.24, 0.18);
      return berry || stem || leafL || leafR || leafC;
    },
  },
  {
    name: 'Cat',
    category: 'Animal',
    aspect: 0.94,
    contains: (x, y) => {
      // Round cat head
      const head = ellipse(x, y, -0.06, -0.36, 0.44, 0.34);
      // Pointed ears
      const earL = inPolygon(x, y, [
        [-0.44, -0.46],
        [-0.36, -0.92],
        [-0.08, -0.62],
      ]);
      const earR = inPolygon(x, y, [
        [0.32, -0.46],
        [0.26, -0.92],
        [-0.04, -0.62],
      ]);
      // Sitting plump body
      const body = ellipse(x, y, -0.08, 0.34, 0.46, 0.52);
      const base = inPolygon(x, y, [
        [-0.5, 0.32],
        [0.34, 0.32],
        [0.44, 0.86],
        [-0.54, 0.86],
      ]);
      // Iconic curled tail on the right
      const tail1 = capsule(x, y, 0.22, 0.7, 0.68, 0.46, 0.15);
      const tail2 = capsule(x, y, 0.68, 0.46, 0.7, 0.02, 0.14);
      const tailTip = ellipse(x, y, 0.64, -0.02, 0.14, 0.14);
      return head || earL || earR || body || base || tail1 || tail2 || tailTip;
    },
  },
  {
    name: 'Pear',
    category: 'Fruit',
    aspect: 0.82,
    contains: (x, y) => {
      const top = ellipse(x, y, 0, -0.22, 0.4, 0.42);
      const waist = ellipse(x, y, 0, 0.06, 0.52, 0.38);
      const bottom = ellipse(x, y, 0, 0.38, 0.72, 0.5);
      const stem = capsule(x, y, 0, -0.58, 0.06, -0.88, 0.085);
      const leaf = rotEllipse(x, y, 0.28, -0.7, 0.24, 0.12, -0.45);
      return top || waist || bottom || stem || leaf;
    },
  },
  {
    name: 'Star',
    category: 'Classic',
    aspect: 1.04,
    contains: (x, y) => {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < 10; i++) {
        const ang = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? 0.92 : 0.4;
        pts.push([Math.cos(ang) * r, Math.sin(ang) * r + 0.05]);
      }
      return inPolygon(x, y, pts);
    },
  },
  {
    name: 'Cherry',
    category: 'Fruit',
    aspect: 1.04,
    contains: (x, y) => {
      // Twin plump cherries
      const left = ellipse(x, y, -0.42, 0.42, 0.38, 0.36);
      const right = ellipse(x, y, 0.42, 0.46, 0.38, 0.36);
      // Graceful arching stems joined at top
      const stemL = capsule(x, y, -0.34, 0.16, -0.02, -0.74, 0.08);
      const stemR = capsule(x, y, 0.34, 0.2, -0.02, -0.74, 0.08);
      const knot = ellipse(x, y, -0.02, -0.74, 0.1, 0.1);
      // Attached leaf
      const leaf = rotEllipse(x, y, 0.32, -0.62, 0.32, 0.15, -0.35);
      return left || right || stemL || stemR || knot || leaf;
    },
  },
  {
    name: 'Whale',
    category: 'Animal',
    aspect: 1.28,
    contains: (x, y) => {
      // Plump smiling whale body
      const body = ellipse(x, y, -0.18, 0.18, 0.66, 0.48);
      const flatBelly = x >= -0.78 && x <= 0.38 && y >= 0.08 && y <= 0.62;
      const tailCurve = capsule(x, y, 0.34, 0.28, 0.72, -0.06, 0.2);
      const flukeL = rotEllipse(x, y, 0.56, -0.26, 0.28, 0.14, 0.5);
      const flukeR = rotEllipse(x, y, 0.8, -0.22, 0.22, 0.13, -0.5);
      // Water spout plume on top
      const spout = capsule(x, y, -0.24, -0.28, -0.24, -0.66, 0.085);
      const dropL = ellipse(x, y, -0.4, -0.68, 0.15, 0.13);
      const dropR = ellipse(x, y, -0.08, -0.68, 0.15, 0.13);
      return (body && (y <= 0.56 || flatBelly)) || tailCurve || flukeL || flukeR || spout || dropL || dropR;
    },
  },
  {
    name: 'Crown',
    category: 'Classic',
    aspect: 1.22,
    contains: (x, y) => {
      const band = x >= -0.82 && x <= 0.82 && y >= 0.38 && y <= 0.72;
      const body = inPolygon(x, y, [
        [-0.82, 0.42],
        [-0.88, -0.34],
        [-0.36, 0.08],
        [0, -0.58],
        [0.36, 0.08],
        [0.88, -0.34],
        [0.82, 0.42],
      ]);
      const orbL = ellipse(x, y, -0.86, -0.42, 0.13, 0.13);
      const orbC = ellipse(x, y, 0, -0.66, 0.15, 0.15);
      const orbR = ellipse(x, y, 0.86, -0.42, 0.13, 0.13);
      return band || body || orbL || orbC || orbR;
    },
  },
  {
    name: 'Turtle',
    category: 'Animal',
    aspect: 1.22,
    contains: (x, y) => {
      // Domed oval shell
      const shell = ellipse(x, y, -0.1, 0.02, 0.56, 0.46);
      // Head reaching right
      const head = ellipse(x, y, 0.68, -0.06, 0.24, 0.2);
      const neck = capsule(x, y, 0.34, -0.02, 0.56, -0.04, 0.14);
      // Four cute flippers
      const legFL = rotEllipse(x, y, 0.24, -0.48, 0.18, 0.26, 0.38);
      const legFR = rotEllipse(x, y, 0.24, 0.52, 0.18, 0.26, -0.38);
      const legBL = rotEllipse(x, y, -0.42, -0.46, 0.18, 0.24, -0.38);
      const legBR = rotEllipse(x, y, -0.42, 0.5, 0.18, 0.24, 0.38);
      const tail = inPolygon(x, y, [
        [-0.6, -0.08],
        [-0.92, 0.02],
        [-0.6, 0.12],
      ]);
      return shell || head || neck || legFL || legFR || legBL || legBR || tail;
    },
  },
  {
    name: 'Watermelon',
    category: 'Fruit',
    aspect: 1.32,
    contains: (x, y) => {
      // Classic bold smiling melon slice
      const sy = y + 0.28;
      return sy >= 0 && x * x * 1.05 + sy * sy * 0.92 <= 0.88;
    },
  },
  {
    name: 'Owl',
    category: 'Animal',
    aspect: 0.88,
    contains: (x, y) => {
      // Chunky oval body + rounded head
      const body = ellipse(x, y, 0, 0.14, 0.66, 0.66);
      const head = ellipse(x, y, 0, -0.38, 0.56, 0.36);
      // Iconic ear tufts
      const earL = inPolygon(x, y, [
        [-0.52, -0.42],
        [-0.5, -0.9],
        [-0.14, -0.62],
      ]);
      const earR = inPolygon(x, y, [
        [0.52, -0.42],
        [0.5, -0.9],
        [0.14, -0.62],
      ]);
      // Side wings
      const wingL = rotEllipse(x, y, -0.58, 0.22, 0.2, 0.38, -0.2);
      const wingR = rotEllipse(x, y, 0.58, 0.22, 0.2, 0.38, 0.2);
      // Little feet
      const footL = ellipse(x, y, -0.24, 0.82, 0.18, 0.12);
      const footR = ellipse(x, y, 0.24, 0.82, 0.18, 0.12);
      return body || head || earL || earR || wingL || wingR || footL || footR;
    },
  },
  {
    name: 'Pineapple',
    category: 'Fruit',
    aspect: 0.78,
    contains: (x, y) => {
      // Plump pineapple fruit body
      const body = ellipse(x, y, 0, 0.28, 0.62, 0.6);
      // Dramatic spiky leaf crown
      const frondC = inPolygon(x, y, [
        [-0.18, -0.18],
        [0, -0.94],
        [0.18, -0.18],
      ]);
      const frondL = inPolygon(x, y, [
        [-0.12, -0.18],
        [-0.58, -0.74],
        [-0.36, -0.12],
      ]);
      const frondR = inPolygon(x, y, [
        [0.12, -0.18],
        [0.58, -0.74],
        [0.36, -0.12],
      ]);
      return body || frondC || frondL || frondR;
    },
  },
  {
    name: 'Diamond',
    category: 'Classic',
    aspect: 1.08,
    contains: (x, y) =>
      inPolygon(x, y, [
        [-0.52, -0.68],
        [0.52, -0.68],
        [0.92, -0.18],
        [0, 0.82],
        [-0.92, -0.18],
      ]),
  },
  {
    name: 'Bunny',
    category: 'Animal',
    aspect: 0.84,
    contains: (x, y) => {
      // Tall cute bunny ears
      const earL = rotEllipse(x, y, -0.26, -0.58, 0.16, 0.36, -0.12);
      const earR = rotEllipse(x, y, 0.26, -0.58, 0.16, 0.36, 0.12);
      // Chubby round head
      const head = ellipse(x, y, 0, -0.12, 0.44, 0.34);
      // Cute plump sitting body
      const body = ellipse(x, y, 0, 0.44, 0.56, 0.44);
      // Fluffy cotton tail bump on right
      const tail = ellipse(x, y, 0.58, 0.62, 0.18, 0.18);
      return earL || earR || head || body || tail;
    },
  },
  {
    name: 'Mango',
    category: 'Fruit',
    aspect: 0.94,
    contains: (x, y) => {
      // Iconic plump curved teardrop mango
      const upper = rotEllipse(x, y, 0.08, -0.18, 0.54, 0.52, 0.32);
      const lower = rotEllipse(x, y, -0.14, 0.3, 0.42, 0.48, 0.45);
      const stem = capsule(x, y, 0.18, -0.6, 0.26, -0.88, 0.085);
      const leaf = rotEllipse(x, y, -0.14, -0.7, 0.3, 0.14, 0.36);
      return upper || lower || stem || leaf;
    },
  },
  {
    name: 'Penguin',
    category: 'Animal',
    aspect: 0.88,
    contains: (x, y) => {
      const head = ellipse(x, y, 0, -0.46, 0.42, 0.34);
      const body = ellipse(x, y, 0, 0.18, 0.54, 0.62);
      const flipL = rotEllipse(x, y, -0.6, 0.14, 0.18, 0.36, -0.45);
      const flipR = rotEllipse(x, y, 0.6, 0.14, 0.18, 0.36, 0.45);
      const footL = ellipse(x, y, -0.26, 0.8, 0.22, 0.11);
      const footR = ellipse(x, y, 0.26, 0.8, 0.22, 0.11);
      return head || body || flipL || flipR || footL || footR;
    },
  },
  {
    name: 'Infinity',
    category: 'Classic',
    aspect: 1.56,
    contains: (x, y) => {
      // Bold thick lemniscate / figure-8 loop
      const leftOuter = ellipse(x, y, -0.46, 0, 0.48, 0.56);
      const leftInner = ellipse(x, y, -0.48, 0, 0.22, 0.26);
      const rightOuter = ellipse(x, y, 0.46, 0, 0.48, 0.56);
      const rightInner = ellipse(x, y, 0.48, 0, 0.22, 0.26);
      const bridge = ellipse(x, y, 0, 0, 0.22, 0.26);
      return (leftOuter && !leftInner) || (rightOuter && !rightInner) || bridge;
    },
  },
  {
    name: 'Trophy',
    category: 'Classic',
    aspect: 1.04,
    contains: (x, y) => {
      // Wide trophy cup
      const cup = x >= -0.58 && x <= 0.58 && y >= -0.78 && y <= -0.18;
      const cupBottom = ellipse(x, y, 0, -0.22, 0.56, 0.44);
      // Curved handles on both sides
      const hLOuter = ellipse(x, y, -0.58, -0.44, 0.3, 0.3);
      const hLInner = ellipse(x, y, -0.58, -0.44, 0.14, 0.16);
      const hROuter = ellipse(x, y, 0.58, -0.44, 0.3, 0.3);
      const hRInner = ellipse(x, y, 0.58, -0.44, 0.14, 0.16);
      // Pedestal stem & base
      const stem = Math.abs(x) <= 0.16 && y >= 0.12 && y <= 0.58;
      const base = Math.abs(x) <= 0.52 && y >= 0.56 && y <= 0.84;
      const step = Math.abs(x) <= 0.38 && y >= 0.46 && y <= 0.62;
      return cup || cupBottom || (hLOuter && !hLInner) || (hROuter && !hRInner) || stem || step || base;
    },
  },
  {
    name: 'Rocket',
    category: 'Classic',
    aspect: 0.84,
    contains: (x, y) => {
      // Nose cone + sleek body
      const nose = inPolygon(x, y, [
        [0, -0.94],
        [0.42, -0.32],
        [-0.42, -0.32],
      ]);
      const body = ellipse(x, y, 0, 0.04, 0.44, 0.62) || (Math.abs(x) <= 0.42 && y >= -0.36 && y <= 0.42);
      // Swept-back fins
      const finL = inPolygon(x, y, [
        [-0.36, 0.02],
        [-0.86, 0.68],
        [-0.36, 0.48],
      ]);
      const finR = inPolygon(x, y, [
        [0.36, 0.02],
        [0.86, 0.68],
        [0.36, 0.48],
      ]);
      // Exhaust flame plume
      const flame = inPolygon(x, y, [
        [-0.24, 0.5],
        [0, 0.94],
        [0.24, 0.5],
      ]);
      return nose || body || finL || finR || flame;
    },
  },
  {
    name: 'Pine Tree',
    category: 'Classic',
    aspect: 0.9,
    contains: (x, y) => {
      const t1 = inPolygon(x, y, [
        [0, -0.92],
        [0.52, -0.3],
        [-0.52, -0.3],
      ]);
      const t2 = inPolygon(x, y, [
        [0, -0.52],
        [0.72, 0.16],
        [-0.72, 0.16],
      ]);
      const t3 = inPolygon(x, y, [
        [0, -0.06],
        [0.9, 0.62],
        [-0.9, 0.62],
      ]);
      const trunk = Math.abs(x) <= 0.18 && y >= 0.56 && y <= 0.9;
      return t1 || t2 || t3 || trunk;
    },
  },
  {
    name: 'House',
    category: 'Classic',
    aspect: 1.04,
    contains: (x, y) => {
      const roof = inPolygon(x, y, [
        [0, -0.84],
        [0.92, -0.04],
        [-0.92, -0.04],
      ]);
      const chimney = x >= 0.36 && x <= 0.62 && y >= -0.78 && y <= -0.18;
      const walls = Math.abs(x) <= 0.68 && y >= -0.08 && y <= 0.82;
      return roof || chimney || walls;
    },
  },
];

/**
 * Sample a parametric silhouette cleanly at target resolution and retain only the largest
 * connected component so there are never stray disconnected floating cells.
 */
function rasterizeShape(shape: ShapeDefinition, targetMaxDim: number): { mask: boolean[][]; width: number; height: number } {
  let width: number;
  let height: number;
  if (shape.aspect >= 1) {
    width = targetMaxDim;
    height = Math.max(10, Math.round(targetMaxDim / shape.aspect));
  } else {
    height = targetMaxDim;
    width = Math.max(10, Math.round(targetMaxDim * shape.aspect));
  }

  const mask: boolean[][] = Array.from({ length: height }, () => Array<boolean>(width).fill(false));

  // 2×2 supersampling per grid cell makes curved edges remarkably crisp & faithful
  const sub = [-0.25, 0.25];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let hits = 0;
      for (const oy of sub) {
        for (const ox of sub) {
          const nx = ((x + 0.5 + ox) / width) * 2 - 1;
          const ny = ((y + 0.5 + oy) / height) * 2 - 1;
          if (shape.contains(nx, ny)) hits++;
        }
      }
      mask[y][x] = hits >= 2;
    }
  }

  // Keep only the largest 4-connected component to avoid orphaned stray specks
  const visited = Array.from({ length: height }, () => Array<boolean>(width).fill(false));
  let bestComp: Array<[number, number]> = [];
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y][x] || visited[y][x]) continue;
      const comp: Array<[number, number]> = [];
      const stack: Array<[number, number]> = [[x, y]];
      visited[y][x] = true;
      while (stack.length > 0) {
        const [cx, cy] = stack.pop()!;
        comp.push([cx, cy]);
        for (const [dx, dy] of dirs) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx >= 0 && nx < width && ny >= 0 && ny < height && mask[ny][nx] && !visited[ny][nx]) {
            visited[ny][nx] = true;
            stack.push([nx, ny]);
          }
        }
      }
      if (comp.length > bestComp.length) bestComp = comp;
    }
  }

  const cleanMask = Array.from({ length: height }, () => Array<boolean>(width).fill(false));
  for (const [cx, cy] of bestComp) cleanMask[cy][cx] = true;

  return { mask: cleanMask, width, height };
}

/**
 * Progressive board density:
 * Level 1 starts crisp & friendly (17 cells), then grows steadily denser up to 36+ cells
 * so higher levels fit the entire dense fruit/animal silhouette on screen for pinch-to-zoom play!
 */
export function getLevelMeta(
  levelIndex: number,
  isDaily: boolean = false
): {
  shape: ShapeDefinition;
  difficulty: DifficultyMode;
  targetDim: number;
  rewardCoins: number;
} {
  if (isDaily) {
    const today = new Date();
    const dayIndex = (today.getDate() + today.getMonth() * 31) % SHAPES.length;
    return {
      shape: SHAPES[dayIndex],
      difficulty: 'Hard',
      targetDim: 29,
      rewardCoins: 80,
    };
  }

  const shape = SHAPES[(levelIndex - 1) % SHAPES.length];

  if (levelIndex <= 2) {
    return { shape, difficulty: 'Easy', targetDim: 20 + (levelIndex - 1), rewardCoins: 15 };
  }
  if (levelIndex <= 5) {
    return { shape, difficulty: 'Medium', targetDim: 23 + (levelIndex - 3), rewardCoins: 25 };
  }
  if (levelIndex <= 9) {
    return { shape, difficulty: 'Hard', targetDim: 26 + (levelIndex - 6), rewardCoins: 35 };
  }
  if (levelIndex <= 14) {
    return { shape, difficulty: 'Expert', targetDim: 30 + (levelIndex - 10), rewardCoins: 50 };
  }
  // Master scales smoothly upward toward dense zoomable mega-shapes (capped at 42 for silky mobile SVG perf)
  const targetDim = Math.min(42, 35 + Math.floor((levelIndex - 15) * 0.7));
  return { shape, difficulty: 'Master', targetDim, rewardCoins: 70 + Math.min(60, Math.max(0, levelIndex - 15) * 2) };
}

function isEscapeClear(x: number, y: number, dir: Direction, grid: boolean[], width: number, height: number): boolean {
  let cx = x;
  let cy = y;
  while (true) {
    if (dir === 'UP') cy--;
    else if (dir === 'DOWN') cy++;
    else if (dir === 'LEFT') cx--;
    else if (dir === 'RIGHT') cx++;

    if (cx < 0 || cx >= width || cy < 0 || cy >= height) return true;
    if (grid[cy * width + cx]) return false;
  }
}

function makeRng(seedInput: number) {
  let seed = Math.abs(seedInput * 16807 + 7919) % 2147483647;
  if (seed <= 0) seed = 12345;
  return () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function generateAttempt(
  mask: boolean[][],
  width: number,
  height: number,
  difficulty: DifficultyMode,
  levelIndex: number,
  seed: number
): Arrow[] {
  const random = makeRng(seed);
  const dirs: Direction[] = ['UP', 'DOWN', 'LEFT', 'RIGHT'];
  const offsets: Array<[number, number]> = [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
  ];

  const remaining = Array<boolean>(width * height).fill(false);
  let emptyCount = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y][x]) {
        remaining[y * width + x] = true;
        emptyCount++;
      }
    }
  }

  const getBackDelta = (dir: Direction): [number, number] => {
    if (dir === 'UP') return [0, 1];
    if (dir === 'DOWN') return [0, -1];
    if (dir === 'LEFT') return [1, 0];
    return [-1, 0];
  };

  const arrows: Arrow[] = [];

  while (emptyCount > 0) {
    const validHeads: Array<{ x: number; y: number; d: Direction; hasNeck: boolean }> = [];

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!remaining[y * width + x]) continue;
        for (const d of dirs) {
          if (!isEscapeClear(x, y, d, remaining, width, height)) continue;
          const [bx, by] = getBackDelta(d);
          const nx = x + bx;
          const ny = y + by;
          const hasNeck = nx >= 0 && nx < width && ny >= 0 && ny < height && remaining[ny * width + nx];
          validHeads.push({ x, y, d, hasNeck });
        }
      }
    }

    if (validHeads.length === 0) break;

    const neckHeads = validHeads.filter((h) => h.hasNeck);
    const pool = neckHeads.length > 0 ? neckHeads : validHeads;

    const preferredDir = dirs[Math.floor(random() * dirs.length)];
    const dirPool = pool.filter((h) => h.d === preferredDir);
    const finalPool = dirPool.length > 0 && random() < 0.72 ? dirPool : pool;

    const start = finalPool[Math.floor(random() * finalPool.length)];
    const cells: Point[] = [{ x: start.x, y: start.y }];

    const r = random();
    const prefersSnakeTurn = random() < 0.72;
    let targetLen: number;

    // Rich balanced mix of short (3-5), medium (6-10), and long (11-24) snake arrows
    if (difficulty === 'Easy') {
      targetLen =
        r < 0.25 ? 3 + Math.floor(random() * 3) : r < 0.65 ? 6 + Math.floor(random() * 5) : 11 + Math.floor(random() * 6);
    } else if (difficulty === 'Medium') {
      targetLen =
        r < 0.22 ? 3 + Math.floor(random() * 3) : r < 0.6 ? 6 + Math.floor(random() * 5) : 11 + Math.floor(random() * 8);
    } else if (difficulty === 'Hard') {
      targetLen =
        r < 0.2 ? 4 + Math.floor(random() * 2) : r < 0.56 ? 6 + Math.floor(random() * 5) : 11 + Math.floor(random() * 11);
    } else {
      targetLen =
        r < 0.18 ? 4 + Math.floor(random() * 2) : r < 0.5 ? 6 + Math.floor(random() * 5) : 11 + Math.floor(random() * 14);
    }

    let currentLen = 1;
    while (currentLen < targetLen) {
      const tail = cells[0];
      const validNeighbors: Point[] = [];

      if (currentLen === 1) {
        const [dx, dy] = getBackDelta(start.d);
        const nx = tail.x + dx;
        const ny = tail.y + dy;
        if (nx >= 0 && nx < width && ny >= 0 && ny < height && remaining[ny * width + nx]) {
          validNeighbors.push({ x: nx, y: ny });
        }
      } else {
        for (const [dx, dy] of offsets) {
          const nx = tail.x + dx;
          const ny = tail.y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height || !remaining[ny * width + nx]) continue;

          let invalid = false;
          for (let i = 0; i < cells.length; i++) {
            const dist = Math.abs(cells[i].x - nx) + Math.abs(cells[i].y - ny);
            if (dist === 0) {
              invalid = true;
              break;
            }
            if (i >= 2 && dist === 1) {
              invalid = true;
              break;
            }
          }
          if (!invalid) validNeighbors.push({ x: nx, y: ny });
        }
      }

      if (validNeighbors.length === 0) break;

      const countOpen = (cx: number, cy: number) => {
        let count = 0;
        for (const [dx, dy] of offsets) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height || !remaining[ny * width + nx]) continue;
          let occupied = false;
          for (let i = 0; i < cells.length; i++) {
            if (cells[i].x === nx && cells[i].y === ny) {
              occupied = true;
              break;
            }
          }
          if (!occupied) count++;
        }
        return count;
      };

      const scoreNeighbor = (pt: Point) => {
        const open = countOpen(pt.x, pt.y);
        // Strongly avoid stepping in a way that leaves an adjacent cell completely isolated (0 open neighbors)
        let createsOrphan = 0;
        for (const [dx, dy] of offsets) {
          const nx = pt.x + dx;
          const ny = pt.y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height || !remaining[ny * width + nx]) continue;
          let occupied = false;
          for (let i = 0; i < cells.length; i++) {
            if (cells[i].x === nx && cells[i].y === ny) {
              occupied = true;
              break;
            }
          }
          if (occupied) continue;
          // Count open neighbors of (nx, ny) excluding pt itself
          let nOpen = 0;
          for (const [ox, oy] of offsets) {
            const tx = nx + ox;
            const ty = ny + oy;
            if (tx === pt.x && ty === pt.y) continue;
            if (tx < 0 || tx >= width || ty < 0 || ty >= height || !remaining[ty * width + tx]) continue;
            let occ2 = false;
            for (let i = 0; i < cells.length; i++) {
              if (cells[i].x === tx && cells[i].y === ty) {
                occ2 = true;
                break;
              }
            }
            if (!occ2) nOpen++;
          }
          if (nOpen === 0) createsOrphan += 3.5;
        }
        let turnBonus = 0;
        if (cells.length >= 2 && prefersSnakeTurn) {
          const neck = cells[1];
          const prevDx = tail.x - neck.x;
          const prevDy = tail.y - neck.y;
          const isTurn = pt.x - tail.x !== prevDx || pt.y - tail.y !== prevDy;
          turnBonus = isTurn ? -0.55 : 0;
        }
        return open + createsOrphan + turnBonus;
      };

      validNeighbors.sort((a, b) => scoreNeighbor(a) - scoreNeighbor(b));
      const bestScore = scoreNeighbor(validNeighbors[0]);
      const bests = validNeighbors.filter((n) => Math.abs(scoreNeighbor(n) - bestScore) < 0.01);
      const nextTail = bests[Math.floor(random() * bests.length)];
      cells.unshift(nextTail);
      currentLen++;
    }

    cells.forEach((c) => {
      remaining[c.y * width + c.x] = false;
    });
    emptyCount -= cells.length;

    arrows.push({
      id: `arr_${levelIndex}_${arrows.length}`,
      cells,
      direction: start.d,
    });
  }

  return arrows;
}

function isBoardSolvable(arrows: Arrow[], width: number, height: number): boolean {
  const grid = new Uint8Array(width * height);
  for (let i = 0; i < arrows.length; i++) {
    const cells = arrows[i].cells;
    for (let j = 0; j < cells.length; j++) grid[cells[j].y * width + cells[j].x] = 1;
  }

  let active = arrows;
  while (active.length > 0) {
    let removedAny = false;
    const next: Arrow[] = [];
    for (let i = 0; i < active.length; i++) {
      const a = active[i];
      const head = a.cells[a.cells.length - 1];
      let cx = head.x;
      let cy = head.y;
      let blocked = false;
      while (true) {
        if (a.direction === 'UP') cy--;
        else if (a.direction === 'DOWN') cy++;
        else if (a.direction === 'LEFT') cx--;
        else cx++;
        if (cx < 0 || cx >= width || cy < 0 || cy >= height) break;
        if (grid[cy * width + cx] === 1) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        for (let j = 0; j < a.cells.length; j++) grid[a.cells[j].y * width + a.cells[j].x] = 0;
        removedAny = true;
      } else {
        next.push(a);
      }
    }
    if (!removedAny) return false;
    active = next;
  }
  return true;
}

function getDirBetween(from: Point, to: Point): Direction | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 1 && dy === 0) return 'RIGHT';
  if (dx === -1 && dy === 0) return 'LEFT';
  if (dx === 0 && dy === 1) return 'DOWN';
  if (dx === 0 && dy === -1) return 'UP';
  return null;
}

function reduceTinyArrows(arrows: Arrow[], width: number, height: number): Arrow[] {
  let list = arrows.map((a) => ({ ...a, cells: [...a.cells] }));
  let changed = true;
  let maxPasses = list.length > 120 ? 35 : 65;

  // Pass 1: absorb 1-cell arrows into adjacent arrow tails (preserving solvability)
  while (changed && maxPasses-- > 0) {
    changed = false;
    for (let i = 0; i < list.length; i++) {
      const tiny = list[i];
      if (tiny.cells.length !== 1) continue;
      const cell = tiny.cells[0];

      // Prefer attaching to shorter/medium neighbors first so arrows stay balanced instead of giant
      const candidateTargets: number[] = [];
      for (let j = 0; j < list.length; j++) {
        if (i === j) continue;
        const tail = list[j].cells[0];
        if (Math.abs(tail.x - cell.x) + Math.abs(tail.y - cell.y) === 1) {
          candidateTargets.push(j);
        }
      }
      candidateTargets.sort((a, b) => list[a].cells.length - list[b].cells.length);

      for (const j of candidateTargets) {
        const target = list[j];
        let touchesOther = false;
        for (let k = 1; k < target.cells.length; k++) {
          const dist = Math.abs(target.cells[k].x - cell.x) + Math.abs(target.cells[k].y - cell.y);
          if (dist <= 1) {
            touchesOther = true;
            break;
          }
        }
        if (touchesOther) continue;

        // If merging two 1-cell arrows, ensure direction points away from the new tail
        const newDir =
          target.cells.length === 1
            ? getDirBetween(cell, target.cells[0]) ?? target.direction
            : target.direction;

        const candidateTarget: Arrow = {
          ...target,
          direction: newDir,
          cells: [cell, ...target.cells],
        };
        const candidateList = list.filter((_, idx) => idx !== i).map((a) => (a.id === target.id ? candidateTarget : a));

        if (isBoardSolvable(candidateList, width, height)) {
          list = candidateList;
          changed = true;
          break;
        }
      }
      if (changed) break;
    }
  }

  // Pass 2: merge remaining pairs of adjacent 1-cell arrows into crisp 2-cell short arrows
  changed = true;
  let pairPasses = 25;
  while (changed && pairPasses-- > 0) {
    changed = false;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.cells.length !== 1) continue;
      const ca = a.cells[0];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (b.cells.length !== 1) continue;
        const cb = b.cells[0];
        if (Math.abs(ca.x - cb.x) + Math.abs(ca.y - cb.y) !== 1) continue;

        // Try either orientation (ca -> cb or cb -> ca)
        const dAB = getDirBetween(ca, cb);
        const dBA = getDirBetween(cb, ca);
        const attempts: Array<Arrow> = [];
        if (dAB) attempts.push({ id: a.id, cells: [ca, cb], direction: dAB });
        if (dBA) attempts.push({ id: b.id, cells: [cb, ca], direction: dBA });

        for (const merged of attempts) {
          const candidateList = list.filter((_, idx) => idx !== i && idx !== j);
          candidateList.push(merged);
          if (isBoardSolvable(candidateList, width, height)) {
            list = candidateList;
            changed = true;
            break;
          }
        }
        if (changed) break;
      }
      if (changed) break;
    }
  }

  return list;
}

function fillRemainingMaskGaps(
  mask: boolean[][],
  arrows: Arrow[],
  width: number,
  height: number,
  levelIndex: number
): Arrow[] {
  const occupied = new Uint8Array(width * height);
  for (const a of arrows) {
    for (const c of a.cells) occupied[c.y * width + c.x] = 1;
  }

  const missing: Point[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y][x] && occupied[y * width + x] === 0) missing.push({ x, y });
    }
  }
  if (missing.length === 0) return arrows;

  const list = [...arrows];
  const dirs: Direction[] = ['UP', 'DOWN', 'LEFT', 'RIGHT'];
  for (const pt of missing) {
    for (const d of dirs) {
      const candidate: Arrow = {
        id: `arr_${levelIndex}_fill_${pt.x}_${pt.y}`,
        cells: [pt],
        direction: d,
      };
      const next = [...list, candidate];
      if (isBoardSolvable(next, width, height)) {
        list.push(candidate);
        occupied[pt.y * width + pt.x] = 1;
        break;
      }
    }
  }
  return list;
}

export function generateLevel(levelIndex: number, isDaily: boolean = false): LevelData {
  const { shape, difficulty, targetDim, rewardCoins } = getLevelMeta(levelIndex, isDaily);
  const { mask, width, height } = rasterizeShape(shape, targetDim);

  const targetCount = mask.flat().filter(Boolean).length;
  if (targetCount === 0) {
    return {
      level: levelIndex,
      width,
      height,
      arrows: [],
      name: shape.name,
      category: shape.category,
      difficulty,
      rewardCoins,
      isDaily,
    };
  }

  const baseSeed = isDaily
    ? new Date().getFullYear() * 366 + (new Date().getMonth() + 1) * 31 + new Date().getDate()
    : levelIndex * 997 + 131;

  let bestArrows: Arrow[] = [];
  let bestScore = Infinity;
  // Adaptive attempt count picks the cleanest, most tightly packed layout while staying fast on mobile
  const attempts = targetCount > 520 ? 5 : targetCount > 300 ? 7 : 12;

  for (let i = 0; i < attempts; i++) {
    const raw = generateAttempt(mask, width, height, difficulty, levelIndex, baseSeed + i * 733);
    const filled = fillRemainingMaskGaps(mask, raw, width, height, levelIndex);
    const candidate = reduceTinyArrows(filled, width, height);
    const tinyCount = candidate.filter((a) => a.cells.length === 1).length;
    const shortCount = candidate.filter((a) => a.cells.length === 2).length;
    const medCount = candidate.filter((a) => a.cells.length >= 6 && a.cells.length <= 10).length;
    const longCount = candidate.filter((a) => a.cells.length >= 11).length;
    const totalPlaced = candidate.reduce((acc, a) => acc + a.cells.length, 0);
    const missingCells = targetCount - totalPlaced;
    const avgLen = candidate.length > 0 ? totalPlaced / candidate.length : 0;
    const dirCount = new Set(candidate.map((a) => a.direction)).size;

    const score =
      missingCells * 1000 +
      tinyCount * 260 +
      shortCount * 22 -
      medCount * 8 -
      longCount * 10 -
      avgLen * 10 -
      dirCount * 15;
    if (score < bestScore) {
      bestScore = score;
      bestArrows = candidate;
    }
    if (missingCells === 0 && tinyCount === 0 && shortCount <= 2) {
      break;
    }
  }

  bestArrows.reverse();

  let minX = width;
  let maxX = 0;
  let minY = height;
  let maxY = 0;
  bestArrows.forEach((a) =>
    a.cells.forEach((c) => {
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.y < minY) minY = c.y;
      if (c.y > maxY) maxY = c.y;
    })
  );

  if (bestArrows.length === 0) {
    minX = 0;
    minY = 0;
    maxX = width - 1;
    maxY = height - 1;
  }

  bestArrows.forEach((a) =>
    a.cells.forEach((c) => {
      c.x -= minX;
      c.y -= minY;
    })
  );

  return {
    level: levelIndex,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
    arrows: bestArrows,
    name: shape.name,
    category: shape.category,
    difficulty,
    rewardCoins,
    isDaily,
  };
}
