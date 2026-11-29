import { useCallback, useEffect, useRef } from 'react';
import { AiDifficulty, AnalysisResult, GameState, ShogiMove } from './types';

interface PendingCall {
  resolve: (val: unknown) => void;
  reject: (err: Error) => void;
}

export function useAiWorker() {
  const workerRef = useRef<Worker | null>(null);
  const seqRef = useRef(1);
  const pendingRef = useRef<Map<number, PendingCall>>(new Map());

  useEffect(() => {
    const worker = new Worker(new URL('./aiWorker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event) => {
      const msg = event.data;
      const pending = pendingRef.current.get(msg.id);
      if (!pending) return;
      pendingRef.current.delete(msg.id);
      if (msg.type === 'error') {
        pending.reject(new Error(msg.error));
      } else {
        pending.resolve(msg);
      }
    };
    worker.onerror = (err) => {
      for (const p of pendingRef.current.values()) {
        p.reject(new Error(err.message || 'AI Worker Error'));
      }
      pendingRef.current.clear();
    };
    workerRef.current = worker;

    return () => {
      worker.terminate();
      workerRef.current = null;
      pendingRef.current.clear();
    };
  }, []);

  const searchBestMove = useCallback(
    (
      state: GameState,
      difficulty: AiDifficulty,
    ): Promise<{ move: ShogiMove; analysis: AnalysisResult }> => {
      return new Promise((resolve, reject) => {
        if (!workerRef.current) {
          reject(new Error('AI Worker not initialized'));
          return;
        }
        const id = seqRef.current++;
        pendingRef.current.set(id, {
          resolve: (val) => resolve(val as { move: ShogiMove; analysis: AnalysisResult }),
          reject,
        });
        workerRef.current.postMessage({ id, type: 'search', state, difficulty });
      });
    },
    [],
  );

  const analyzePosition = useCallback(
    (state: GameState, timeMs = 850, maxDepth = 6): Promise<AnalysisResult> => {
      return new Promise((resolve, reject) => {
        if (!workerRef.current) {
          reject(new Error('AI Worker not initialized'));
          return;
        }
        const id = seqRef.current++;
        pendingRef.current.set(id, {
          resolve: (val) => resolve((val as { analysis: AnalysisResult }).analysis),
          reject,
        });
        workerRef.current.postMessage({
          id,
          type: 'analyze',
          state,
          timeMs,
          maxDepth,
        });
      });
    },
    [],
  );

  return { searchBestMove, analyzePosition };
}
