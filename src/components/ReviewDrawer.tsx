import React from 'react';
import {
  ChevronRight,
  Cpu,
  Film,
  Play,
  X,
} from 'lucide-react';
import { AnalysisResult, KifuEntry } from '../shogi/types';

interface ReviewDrawerProps {
  open: boolean;
  isMobile?: boolean;
  kifu: KifuEntry[];
  currentPly: number;
  evalSeries: (number | null)[];
  analysis: AnalysisResult | null;
  analyzing: boolean;
  batchAnalyzing: boolean;
  onClose: () => void;
  onJumpToPly: (ply: number) => void;
  onAnalyzeCurrent: () => void;
  onAnalyzeAll: () => void;
  onBranchFromHere: () => void;
  onStartHighlight: () => void;
}

function clampEval(score: number): number {
  return Math.max(-1500, Math.min(1500, score));
}

export const ReviewDrawer: React.FC<ReviewDrawerProps> = ({
  open,
  isMobile = false,
  kifu,
  currentPly,
  evalSeries,
  analysis,
  analyzing,
  batchAnalyzing,
  onClose,
  onJumpToPly,
  onAnalyzeCurrent,
  onAnalyzeAll,
  onBranchFromHere,
  onStartHighlight,
}) => {
  if (!open) return null;

  const currentEval =
    analysis?.score ??
    (currentPly > 0 ? evalSeries[currentPly - 1] ?? 0 : 0);

  const sentePct = Math.round(((clampEval(currentEval) + 1500) / 3000) * 100);

  // Build SVG path for eval graph
  const graphW = 320;
  const graphH = 74;
  const totalPoints = Math.max(1, kifu.length);
  const points: string[] = [];
  for (let i = 0; i < kifu.length; i++) {
    const val = evalSeries[i];
    if (val === null || val === undefined) continue;
    const x = totalPoints <= 1 ? graphW / 2 : (i / (totalPoints - 1)) * graphW;
    const norm = (clampEval(val) + 1500) / 3000; // 0 = Gote, 1 = Sente
    const y = graphH - norm * (graphH - 8) - 4;
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }

  const markerX =
    currentPly === 0 || totalPoints <= 1
      ? 0
      : ((currentPly - 1) / (totalPoints - 1)) * graphW;

  const formatScoreText = (sc: number, mateIn?: number) => {
    if (mateIn !== undefined) {
      return mateIn > 0 ? `先手詰み (${mateIn}手)` : `後手詰み (${Math.abs(mateIn)}手)`;
    }
    if (Math.abs(sc) < 40) return `互角 (${sc >= 0 ? '+' : ''}${sc})`;
    return sc > 0 ? `先手有利 (+${sc})` : `後手有利 (${sc})`;
  };

  return (
    <div
      className={
        isMobile
          ? 'fixed inset-x-2 bottom-28 z-30 flex max-h-[48vh] flex-col rounded-xl border border-[#d4af6c]/30 bg-[#17130f]/96 text-[#f4ede2] shadow-2xl'
          : 'fixed right-4 top-16 bottom-28 z-30 flex w-80 max-w-[90vw] flex-col rounded-xl border border-[#d4af6c]/25 bg-[#17130f]/95 text-[#f4ede2] shadow-2xl'
      }
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#d4af6c]/15 px-4 py-2.5">
        <span className="font-display text-sm font-bold tracking-wide text-[#f7efe4]">
          棋譜・戦局解析
        </span>
        <div className="flex items-center gap-1.5">
          {kifu.length > 0 && (
            <button
              type="button"
              onClick={onStartHighlight}
              className="flex items-center gap-1 rounded-md bg-[#c89646] px-2 py-1 text-[11px] font-bold text-[#140f0a] hover:bg-[#d8a756]"
            >
              <Film className="h-3 w-3" />
              <span>1分ハイライト</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="rounded-md p-1 text-[#b5a795] hover:bg-[#2a2119] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Advantage Bar + Graph */}
      <div className="border-b border-[#d4af6c]/15 px-4 py-3 space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-[#e5d9c7]">形勢判断</span>
          <span className="font-mono-tabular text-[#f3cb83]">
            {formatScoreText(currentEval, analysis?.mateIn)}
          </span>
        </div>

        {/* Sente vs Gote split bar */}
        <div className="flex h-2 w-full overflow-hidden rounded-sm bg-[#2c241d]">
          <div
            className="bg-[#d6a354] transition-[width] duration-200"
            style={{ width: `${sentePct}%` }}
          />
        </div>
        <div className="flex justify-between text-[11px] text-[#9b8d7c]">
          <span>▲ 先手 {sentePct}%</span>
          <span>後手 {100 - sentePct}% △</span>
        </div>

        {/* Eval Sparkline */}
        <div className="relative rounded-md border border-[#d4af6c]/10 bg-[#110d0a] p-1.5">
          <svg
            viewBox={`0 0 ${graphW} ${graphH}`}
            className="h-16 w-full cursor-pointer"
            onClick={(e) => {
              if (kifu.length === 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              const target = Math.round(ratio * kifu.length);
              onJumpToPly(target);
            }}
          >
            {/* Center zero line */}
            <line
              x1={0}
              y1={graphH / 2}
              x2={graphW}
              y2={graphH / 2}
              stroke="rgba(212,175,108,0.22)"
              strokeDasharray="3 3"
              strokeWidth={1}
            />
            {points.length >= 2 && (
              <polyline
                fill="none"
                stroke="#d6a354"
                strokeWidth={2}
                points={points.join(' ')}
              />
            )}
            {currentPly > 0 && (
              <line
                x1={markerX}
                y1={0}
                x2={markerX}
                y2={graphH}
                stroke="#3ec48f"
                strokeWidth={1.5}
              />
            )}
          </svg>
          <div className="mt-1 flex items-center justify-between text-[11px] text-[#9b8d7c]">
            <span>形勢推移グラフ（クリックで移動）</span>
            <button
              type="button"
              disabled={batchAnalyzing || kifu.length === 0}
              onClick={onAnalyzeAll}
              className="text-[#d6a354] hover:underline disabled:opacity-40"
            >
              {batchAnalyzing ? '全手解析中...' : '全手を解析'}
            </button>
          </div>
        </div>
      </div>

      {/* Engine Best Move Analysis */}
      <div className="border-b border-[#d4af6c]/15 px-4 py-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[#c5b7a5]">現局面のAI候補手</span>
          <button
            type="button"
            disabled={analyzing}
            onClick={onAnalyzeCurrent}
            className="flex items-center gap-1 rounded-md border border-[#3ec48f]/40 bg-[#152820] px-2.5 py-1 text-xs font-medium text-[#6de0b0] hover:bg-[#1b352a] disabled:opacity-50"
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>{analyzing ? '解析中...' : '局面解析'}</span>
          </button>
        </div>

        {analysis ? (
          <div className="rounded-md bg-[#120e0b] p-2.5 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[#9b8d7c]">最善手</span>
              <span className="font-semibold text-[#6de0b0]">
                {analysis.bestMoveNotation}
              </span>
            </div>
            {analysis.pvNotations.length > 0 && (
              <div className="text-[11px] leading-relaxed text-[#b8aa98]">
                読み筋: {analysis.pvNotations.join(' → ')}
              </div>
            )}
            <div className="font-mono-tabular text-[11px] text-[#7e7264]">
              探索深さ {analysis.depth}手 · {analysis.nodes.toLocaleString()}局面
            </div>
          </div>
        ) : (
          <div className="text-[11px] text-[#857869]">
            「局面解析」を押すと最善手を3D盤面上に緑の軌道で表示します。
          </div>
        )}
      </div>

      {/* Kifu Move List */}
      <div className="flex-1 overflow-y-auto px-3 py-2 kifu-scroll">
        <button
          type="button"
          onClick={() => onJumpToPly(0)}
          className={`mb-1 flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs transition-colors ${
            currentPly === 0
              ? 'bg-[#c89646]/20 text-[#f3cb83] font-semibold'
              : 'text-[#b5a795] hover:bg-[#231c15]'
          }`}
        >
          <span>開始局面（平手）</span>
          <span className="font-mono-tabular text-[11px] text-[#7e7264]">0手</span>
        </button>

        {kifu.map((entry) => {
          const active = currentPly === entry.ply;
          const sc = evalSeries[entry.ply - 1];
          return (
            <button
              key={entry.ply}
              type="button"
              onClick={() => onJumpToPly(entry.ply)}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                active
                  ? 'bg-[#c89646]/25 text-[#f7efe4] font-semibold'
                  : 'text-[#cfc2b0] hover:bg-[#231c15]'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="font-mono-tabular w-6 text-right text-[11px] text-[#857869]">
                  {entry.ply}.
                </span>
                <span>{entry.notation}</span>
              </div>
              <div className="flex items-center gap-1.5">
                {typeof sc === 'number' && (
                  <span className="font-mono-tabular text-[11px] text-[#9b8d7c]">
                    {sc > 0 ? `+${sc}` : sc}
                  </span>
                )}
                {active && <ChevronRight className="h-3.5 w-3.5 text-[#f3cb83]" />}
              </div>
            </button>
          );
        })}
      </div>

      {/* Footer Branch Action */}
      <div className="border-t border-[#d4af6c]/15 p-3">
        <button
          type="button"
          onClick={onBranchFromHere}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#d4a352]/40 bg-[#271e15] px-3 py-2 text-xs font-medium text-[#f3cb83] transition-colors hover:bg-[#34281b]"
        >
          <Play className="h-3.5 w-3.5" />
          <span>この局面（{currentPly}手目）から対局を再開</span>
        </button>
      </div>
    </div>
  );
};
