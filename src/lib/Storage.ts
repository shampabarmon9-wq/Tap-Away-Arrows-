import { SaveData } from '../types';

const SAVE_KEY = 'tap_away_arrows_save_v3';

export function getTodayKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getYesterdayKey(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return getTodayKey(d);
}

export const defaultSaveData: SaveData = {
  currentLevel: 1,
  coins: 0,
  hints: 3,
  freeResets: 3,
  unlockedLevels: 1,
  unlockedColors: ['#1E293B'],
  selectedColor: '#1E293B',
  totalLevelsCompleted: 0,
  dailyLogin: {
    lastClaimDate: null,
    streak: 0,
  },
  lastSpinDate: null,
  lastSpinTimestamp: null,
  extraSpinDate: null,
  extraSpinsUsed: 0,
  lastDailyChallengeDate: null,
  settings: {
    sound: true,
    music: true,
    haptics: true,
  },
};

export function loadData(): SaveData {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...defaultSaveData,
        ...parsed,
        dailyLogin: {
          ...defaultSaveData.dailyLogin,
          ...(parsed.dailyLogin || {}),
        },
        settings: {
          ...defaultSaveData.settings,
          ...(parsed.settings || {}),
        },
      };
    }
  } catch (e) {
    console.error('Failed to load save data', e);
  }
  return { ...defaultSaveData, dailyLogin: { ...defaultSaveData.dailyLogin }, settings: { ...defaultSaveData.settings } };
}

export function saveData(data: SaveData) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch (e) {
    console.error('Failed to save data', e);
  }
}

export function resetData(): SaveData {
  const fresh: SaveData = {
    ...defaultSaveData,
    dailyLogin: { ...defaultSaveData.dailyLogin },
    settings: { ...defaultSaveData.settings },
  };
  saveData(fresh);
  return fresh;
}
