import { KifuEntry, Side } from './types';

export interface SavedGameRecord {
  id: string;
  title: string;
  modeLabel: string;
  savedAt: string;
  winner: Side | null;
  totalPlies: number;
  kifu: KifuEntry[];
}

const STORAGE_KEY = 'kaya_3d_shogi_saved_games_v1';

export function loadSavedGames(): SavedGameRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCompletedGame(record: Omit<SavedGameRecord, 'id' | 'savedAt'>): SavedGameRecord[] {
  if (record.kifu.length === 0) return loadSavedGames();
  const list = loadSavedGames();
  const entry: SavedGameRecord = {
    ...record,
    id: `game-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    savedAt: new Date().toLocaleString('ja-JP', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
  };
  const updated = [entry, ...list].slice(0, 15);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}

export function deleteSavedGame(id: string): SavedGameRecord[] {
  const updated = loadSavedGames().filter((g) => g.id !== id);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore
  }
  return updated;
}
