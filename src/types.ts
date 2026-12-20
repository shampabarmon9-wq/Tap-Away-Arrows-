export type Direction = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';

export type DifficultyMode = 'Easy' | 'Medium' | 'Hard' | 'Expert' | 'Master';

export type ShapeCategory = 'Fruit' | 'Animal' | 'Classic';

export interface Point {
  x: number;
  y: number;
}

export interface Arrow {
  id: string;
  cells: Point[];
  direction: Direction;
}

export interface LevelData {
  level: number;
  width: number;
  height: number;
  arrows: Arrow[];
  name: string;
  category: ShapeCategory;
  difficulty: DifficultyMode;
  rewardCoins: number;
  isDaily?: boolean;
}

export interface DailyLoginState {
  lastClaimDate: string | null;
  streak: number;
}

export interface SaveData {
  currentLevel: number;
  coins: number;
  hints: number;
  freeResets: number;
  unlockedLevels: number;
  unlockedColors: string[];
  selectedColor: string;
  totalLevelsCompleted: number;
  dailyLogin: DailyLoginState;
  lastSpinDate: string | null;
  lastSpinTimestamp?: number | null;
  extraSpinDate: string | null;
  extraSpinsUsed: number;
  lastDailyChallengeDate: string | null;
  settings: {
    sound: boolean;
    music: boolean;
    haptics: boolean;
  };
}
