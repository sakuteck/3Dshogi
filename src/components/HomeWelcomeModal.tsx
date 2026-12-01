import React from 'react';
import { Monitor, Play, ShieldCheck, Smartphone, Swords } from 'lucide-react';
import { QualityMode } from '../three/textures';

export type UiLayoutMode = 'pc' | 'mobile';

interface HomeWelcomeModalProps {
  open: boolean;
  detectedMobile: boolean;
  qualityMode: QualityMode;
  onSelectQuality: (q: QualityMode) => void;
  onChooseDevice: (layout: UiLayoutMode, openModeMenu?: boolean) => void;
}

export const HomeWelcomeModal: React.FC<HomeWelcomeModalProps> = ({
  open,
  detectedMobile,
  qualityMode,
  onSelectQuality,
  onChooseDevice,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#0e0a07]/88 p-3 sm:p-6">
      <div className="my-auto w-full max-w-3xl rounded-2xl border border-[#d4af6c]/35 bg-[#17120e] text-[#f5efe6] shadow-2xl">
        {/* Top Hero Header */}
        <div className="border-b border-[#d4af6c]/20 px-5 py-5 sm:px-7 sm:py-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-widest text-[#f8efe1] sm:text-3xl">
                本榧将棋
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-[#bfb2a0] sm:text-sm">
                御蔵島黄楊の盛上駒と本榧盤が織りなす本格3D将棋。はじめにプレイ環境をお選びください。
              </p>
            </div>
            <div className="rounded-lg border border-[#d4a352]/40 bg-[#241b12] px-3 py-1.5 text-[11px] font-semibold text-[#f3cb83]">
              後からいつでも切替可能
            </div>
          </div>

          {/* Ultra Quality Callout */}
          <div className="mt-4 flex flex-col gap-2.5 rounded-xl border border-[#d4a352]/45 bg-[#221910] p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#f0be69]" />
              <div>
                <div className="text-xs font-bold text-[#f7e7c8] sm:text-sm">
                  超高画質モードはスペックの良いPCなら絶対推奨！
                </div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-[#c6b6a0]">
                  読み込み時は軽快な「通常画質」から始まります。PCの方はぜひ「超高画質」をお試しください（行灯の暖光・障子の木漏れ日・4K影・盛上駒の立体漆と虎斑木目が格別な美しさを生み出します）。
                </div>
              </div>
            </div>
            <div
              className="flex shrink-0 items-center gap-1 self-start rounded-lg border border-[#d4af6c]/25 bg-[#120d09] p-1 sm:self-center"
              role="group"
              aria-label="画質選択"
            >
              <button
                type="button"
                onClick={() => onSelectQuality('standard')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  qualityMode === 'standard'
                    ? 'bg-[#382b1e] text-[#f3cb83] font-bold'
                    : 'text-[#bfb2a0] hover:text-white'
                }`}
              >
                通常画質（標準）
              </button>
              <button
                type="button"
                onClick={() => onSelectQuality('ultra')}
                className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  qualityMode === 'ultra'
                    ? 'bg-[#c89646] text-[#140f0a]'
                    : 'text-[#bfb2a0] hover:text-white'
                }`}
              >
                超高画質（PC推奨）
              </button>
            </div>
          </div>
        </div>

        {/* Device Choice Cards */}
        <div className="grid grid-cols-1 gap-3.5 p-5 sm:grid-cols-2 sm:gap-5 sm:p-7">
          {/* PC Card */}
          <div className="flex flex-col justify-between rounded-xl border border-[#d4a352]/40 bg-[#1e1711] p-5 transition-colors hover:border-[#e6b968]">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#d4a352]/40 bg-[#2b2117]">
                    <Monitor className="h-5 w-5 text-[#f0be69]" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#f8efe1]">
                      PC でプレイ
                    </h2>
                    <span className="text-[11px] font-medium text-[#d4a352]">
                      {!detectedMobile ? '現在の端末に推奨' : 'デスクトップ・ノートPC向け'}
                    </span>
                  </div>
                </div>
              </div>
              <ul className="mt-3.5 space-y-1.5 text-xs leading-relaxed text-[#bfb2a0]">
                <li>・ ワイドな操作バーと詳細な戦局解析パネル表示</li>
                <li>・ 超高画質モードで重厚な木目・漆の反射を満喫</li>
                <li>・ キーボード操作（H: パネル収納 / F: 全画面）対応</li>
              </ul>
            </div>

            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => onChooseDevice('pc', false)}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#c89646] px-4 py-2.5 text-sm font-bold text-[#140f0a] transition-colors hover:bg-[#d8a756]"
              >
                <Play className="h-4 w-4" />
                <span>PC版で対局画面へ</span>
              </button>
              <button
                type="button"
                onClick={() => onChooseDevice('pc', true)}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#d4af6c]/25 bg-[#261d15] px-4 py-2 text-xs font-semibold text-[#efe5d7] transition-colors hover:bg-[#33271d]"
              >
                <Swords className="h-3.5 w-3.5 text-[#e0b261]" />
                <span>モードを選んで始める（AI / 通信 / 振り返り）</span>
              </button>
            </div>
          </div>

          {/* Mobile Card */}
          <div className="flex flex-col justify-between rounded-xl border border-[#d4af6c]/25 bg-[#1c1611] p-5 transition-colors hover:border-[#d4a352]/65">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#d4af6c]/30 bg-[#271f17]">
                    <Smartphone className="h-5 w-5 text-[#e0b261]" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#f8efe1]">
                      スマホ でプレイ
                    </h2>
                    <span className="text-[11px] font-medium text-[#b5a795]">
                      {detectedMobile ? '現在の端末に最適化（推奨）' : '縦持ち・タッチ操作向け'}
                    </span>
                  </div>
                </div>
              </div>
              <ul className="mt-3.5 space-y-1.5 text-xs leading-relaxed text-[#bfb2a0]">
                <li>・ 縦画面でも9筋すべて＆駒台が収まる自動画角調整</li>
                <li>・ 親指で押しやすい大型持ち駒・操作ドックレイアウト</li>
                <li>・ 発熱・電池消耗を抑える快適描画（画質はいつでも変更可）</li>
              </ul>
            </div>

            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => onChooseDevice('mobile', false)}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#d4a352] bg-[#2d2217] px-4 py-2.5 text-sm font-bold text-[#f7efe4] transition-colors hover:bg-[#3b2d1f]"
              >
                <Play className="h-4 w-4 text-[#f0be69]" />
                <span>スマホ版で対局画面へ</span>
              </button>
              <button
                type="button"
                onClick={() => onChooseDevice('mobile', true)}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#d4af6c]/25 bg-[#231b14] px-4 py-2 text-xs font-semibold text-[#efe5d7] transition-colors hover:bg-[#30251c]"
              >
                <Swords className="h-3.5 w-3.5 text-[#e0b261]" />
                <span>モードを選んで始める</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
