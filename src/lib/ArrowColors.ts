export type ArrowColorCategory = 'Classic' | 'Vibrant' | 'Neon' | 'Luxury';

export interface ArrowColorItem {
  id: string;
  name: string;
  price: number;
  category: ArrowColorCategory;
  darkStage?: boolean;
  isGradient?: boolean;
  /** CSS background value for swatch previews and buttons */
  swatchCss: string;
  /** SVG gradient stops when isGradient is true */
  gradientStops?: Array<{ offset: string; color: string }>;
  /** Fallback primary solid color (used for stroke accents or simple dots) */
  accentHex: string;
}

export const ARROW_COLORS: ArrowColorItem[] = [
  // Classic
  { id: '#1E293B', name: 'Classic Slate', price: 0, category: 'Classic', swatchCss: '#1E293B', accentHex: '#1E293B' },
  { id: '#475569', name: 'Steel Gray', price: 40, category: 'Classic', swatchCss: '#475569', accentHex: '#475569' },
  { id: '#1E3A8A', name: 'Midnight Navy', price: 70, category: 'Classic', swatchCss: '#1E3A8A', accentHex: '#1E3A8A' },
  { id: '#5C3D2E', name: 'Espresso', price: 90, category: 'Classic', swatchCss: '#5C3D2E', accentHex: '#5C3D2E' },

  // Vibrant
  { id: '#EF4444', name: 'Ruby Red', price: 100, category: 'Vibrant', swatchCss: '#EF4444', accentHex: '#EF4444' },
  { id: '#FF6B6B', name: 'Coral Pop', price: 120, category: 'Vibrant', swatchCss: '#FF6B6B', accentHex: '#FF6B6B' },
  { id: '#F97316', name: 'Sunset Orange', price: 140, category: 'Vibrant', swatchCss: '#F97316', accentHex: '#F97316' },
  { id: '#F59E0B', name: 'Amber Glow', price: 160, category: 'Vibrant', swatchCss: '#F59E0B', accentHex: '#F59E0B' },
  { id: '#10B981', name: 'Emerald', price: 180, category: 'Vibrant', swatchCss: '#10B981', accentHex: '#10B981' },
  { id: '#059669', name: 'Forest Jade', price: 200, category: 'Vibrant', swatchCss: '#059669', accentHex: '#059669' },
  { id: '#2563EB', name: 'Royal Blue', price: 220, category: 'Vibrant', swatchCss: '#2563EB', accentHex: '#2563EB' },
  { id: '#0EA5E9', name: 'Sky Azure', price: 240, category: 'Vibrant', swatchCss: '#0EA5E9', accentHex: '#0EA5E9' },

  // Neon
  { id: '#06B6D4', name: 'Ocean Cyan', price: 280, category: 'Neon', swatchCss: '#06B6D4', accentHex: '#06B6D4' },
  { id: '#14B8A6', name: 'Aqua Spark', price: 300, category: 'Neon', swatchCss: '#14B8A6', accentHex: '#14B8A6' },
  { id: '#84CC16', name: 'Fresh Lime', price: 320, category: 'Neon', swatchCss: '#84CC16', accentHex: '#84CC16' },
  { id: '#6366F1', name: 'Electric Indigo', price: 360, category: 'Neon', swatchCss: '#6366F1', accentHex: '#6366F1' },
  { id: '#8B5CF6', name: 'Amethyst', price: 380, category: 'Neon', swatchCss: '#8B5CF6', accentHex: '#8B5CF6' },
  { id: '#EC4899', name: 'Berry Pink', price: 420, category: 'Neon', swatchCss: '#EC4899', accentHex: '#EC4899' },
  { id: '#D946EF', name: 'Hot Magenta', price: 460, category: 'Neon', swatchCss: '#D946EF', accentHex: '#D946EF' },
  { id: '#F43F5E', name: 'Crimson Rose', price: 500, category: 'Neon', swatchCss: '#F43F5E', accentHex: '#F43F5E' },

  // Luxury Gradients & Signature Finishes
  {
    id: 'grad_ocean',
    name: 'Ocean Wave',
    price: 550,
    category: 'Luxury',
    isGradient: true,
    swatchCss: 'linear-gradient(135deg, #06B6D4 0%, #2563EB 55%, #4F46E5 100%)',
    gradientStops: [
      { offset: '0%', color: '#06B6D4' },
      { offset: '55%', color: '#2563EB' },
      { offset: '100%', color: '#4F46E5' },
    ],
    accentHex: '#2563EB',
  },
  {
    id: 'grad_sunset',
    name: 'Sunset Fire',
    price: 650,
    category: 'Luxury',
    isGradient: true,
    swatchCss: 'linear-gradient(135deg, #F59E0B 0%, #F97316 50%, #E11D48 100%)',
    gradientStops: [
      { offset: '0%', color: '#F59E0B' },
      { offset: '50%', color: '#F97316' },
      { offset: '100%', color: '#E11D48' },
    ],
    accentHex: '#F97316',
  },
  {
    id: 'grad_aurora',
    name: 'Aurora Mint',
    price: 750,
    category: 'Luxury',
    isGradient: true,
    swatchCss: 'linear-gradient(135deg, #10B981 0%, #06B6D4 55%, #6366F1 100%)',
    gradientStops: [
      { offset: '0%', color: '#10B981' },
      { offset: '55%', color: '#06B6D4' },
      { offset: '100%', color: '#6366F1' },
    ],
    accentHex: '#10B981',
  },
  {
    id: 'grad_berry',
    name: 'Neon Berry',
    price: 850,
    category: 'Luxury',
    isGradient: true,
    swatchCss: 'linear-gradient(135deg, #EC4899 0%, #A855F7 55%, #3B82F6 100%)',
    gradientStops: [
      { offset: '0%', color: '#EC4899' },
      { offset: '55%', color: '#A855F7' },
      { offset: '100%', color: '#3B82F6' },
    ],
    accentHex: '#A855F7',
  },
  {
    id: 'grad_gold',
    name: 'Royal Gold',
    price: 950,
    category: 'Luxury',
    darkStage: true,
    isGradient: true,
    swatchCss: 'linear-gradient(135deg, #FEF08A 0%, #F59E0B 50%, #B45309 100%)',
    gradientStops: [
      { offset: '0%', color: '#FEF08A' },
      { offset: '50%', color: '#F59E0B' },
      { offset: '100%', color: '#B45309' },
    ],
    accentHex: '#D97706',
  },
  { id: '#000000', name: 'Obsidian', price: 1000, category: 'Luxury', swatchCss: '#000000', accentHex: '#000000' },
  { id: '#FFFFFF', name: 'Pure White', price: 1200, category: 'Luxury', darkStage: true, swatchCss: '#FFFFFF', accentHex: '#FFFFFF' },
];

export function getArrowColorItem(id: string): ArrowColorItem {
  return ARROW_COLORS.find((c) => c.id === id) || ARROW_COLORS[0];
}
