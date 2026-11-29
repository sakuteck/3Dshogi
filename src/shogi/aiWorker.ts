import { analyzePosition, searchBestMove } from './aiEngine';
import { AiDifficulty, GameState } from './types';

export type WorkerRequest =
  | { id: number; type: 'search'; state: GameState; difficulty: AiDifficulty }
  | { id: number; type: 'analyze'; state: GameState; timeMs?: number; maxDepth?: number };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'search') {
      const result = searchBestMove(msg.state, msg.difficulty);
      self.postMessage({ id: msg.id, type: 'searchResult', ...result });
    } else if (msg.type === 'analyze') {
      const analysis = analyzePosition(msg.state, msg.timeMs ?? 850, msg.maxDepth ?? 6);
      self.postMessage({ id: msg.id, type: 'analyzeResult', analysis });
    }
  } catch (err) {
    self.postMessage({
      id: msg.id,
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
