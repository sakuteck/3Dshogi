import React, { useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  History,
  Link2,
  Play,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { CLASSIC_KIFU_PRESETS } from '../shogi/rules';
import { SavedGameRecord } from '../shogi/kifuStorage';
import { AiDifficulty, PlayMode, Side } from '../shogi/types';

export interface OnlineRoomInfo {
  code: string;
  role: Side | 'spectator';
  presence: {
    senteConnected: boolean;
    goteConnected: boolean;
    senteClaimed: boolean;
    goteClaimed: boolean;
  };
}

interface MatchSetupModalProps {
  open: boolean;
  initialTab?: 'ai' | 'online' | 'local' | 'review';
  currentMode: PlayMode;
  hasCurrentKifu: boolean;
  savedGames: SavedGameRecord[];
  onlineRoom: OnlineRoomInfo | null;
  onlineError: string | null;
  onlineLoading: boolean;
  onClose: () => void;
  onStartAi: (difficulty: AiDifficulty, playerSide: Side | 'random') => void;
  onStartLocal: () => void;
  onCreateOnlineRoom: (preferredSide: Side | 'random') => void;
  onJoinOnlineRoom: (code: string) => void;
  onStartReviewCurrent: () => void;
  onLoadSavedReview: (record: SavedGameRecord) => void;
  onDeleteSaved: (id: string) => void;
  onLoadPresetReview: (presetId: string) => void;
}

const AI_TIERS: {
  id: AiDifficulty;
  title: string;
  rank: string;
  desc: string;
}[] = [
  {
    id: 'novice',
    title: '入門',
    rank: '初心者向け',
    desc: '自然な序盤と優しい指し回しで、基本を試しながら楽しめる相手。',
  },
  {
    id: 'intermediate',
    title: '中級',
    rank: 'アマ2級格',
    desc: '基本的な取り合いや成りを見逃しにくい、ほどよい手応えの相手。',
  },
  {
    id: 'advanced',
    title: '上級',
    rank: '初〜二段格',
    desc: '定跡と手筋をバランスよく指しこなす手強い実戦派。',
  },
  {
    id: 'unbeatable',
    title: '神域（不敗）',
    rank: '最強・絶対勝てないレベル',
    desc: 'プロ定跡書＋最大12手深読み＋王手・詰み探索を総動員する最強AI。',
  },
];

export const MatchSetupModal: React.FC<MatchSetupModalProps> = ({
  open,
  initialTab = 'ai',
  hasCurrentKifu,
  savedGames,
  onlineRoom,
  onlineError,
  onlineLoading,
  onClose,
  onStartAi,
  onStartLocal,
  onCreateOnlineRoom,
  onJoinOnlineRoom,
  onStartReviewCurrent,
  onLoadSavedReview,
  onDeleteSaved,
  onLoadPresetReview,
}) => {
  const [tab, setTab] = useState<'ai' | 'online' | 'local' | 'review'>(initialTab);
  const [difficulty, setDifficulty] = useState<AiDifficulty>('advanced');
  const [playerSide, setPlayerSide] = useState<Side | 'random'>('sente');
  const [onlineSide, setOnlineSide] = useState<Side | 'random'>('sente');
  const [joinCode, setJoinCode] = useState('');
  const [copiedType, setCopiedType] = useState<'code' | 'url' | null>(null);

  React.useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  if (!open) return null;

  const handleCopy = async (text: string, type: 'code' | 'url') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const shareUrl = onlineRoom
    ? `${window.location.origin}${window.location.pathname}?room=${onlineRoom.code}`
    : '';

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-2xl rounded-xl border border-[#d4af6c]/25 bg-[#17130f] text-[#f4ede2] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#d4af6c]/15 px-6 py-4">
          <div>
            <h2 className="font-display text-xl font-bold tracking-wide text-[#f7efe4]">
              対局・戦局メニュー
            </h2>
            <p className="mt-0.5 text-xs text-[#b5a795]">
              AI対局 / コード共有オンライン対局 / 二人交互対局 / 棋譜振り返り
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#d4af6c]/20 text-[#cfc2b0] transition-colors hover:bg-[#2a2119] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-4 gap-1 border-b border-[#d4af6c]/15 bg-[#120e0b] p-2">
          <button
            type="button"
            onClick={() => setTab('ai')}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
              tab === 'ai'
                ? 'bg-[#c89646] text-[#140f0a]'
                : 'text-[#bfb2a0] hover:bg-[#221b15] hover:text-white'
            }`}
          >
            <Bot className="h-4 w-4 shrink-0" />
            <span>AI対局</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('online')}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
              tab === 'online'
                ? 'bg-[#c89646] text-[#140f0a]'
                : 'text-[#bfb2a0] hover:bg-[#221b15] hover:text-white'
            }`}
          >
            <Link2 className="h-4 w-4 shrink-0" />
            <span>コード対戦</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('local')}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
              tab === 'local'
                ? 'bg-[#c89646] text-[#140f0a]'
                : 'text-[#bfb2a0] hover:bg-[#221b15] hover:text-white'
            }`}
          >
            <Users className="h-4 w-4 shrink-0" />
            <span>交互対局</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('review')}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
              tab === 'review'
                ? 'bg-[#c89646] text-[#140f0a]'
                : 'text-[#bfb2a0] hover:bg-[#221b15] hover:text-white'
            }`}
          >
            <History className="h-4 w-4 shrink-0" />
            <span>戦局振り返り</span>
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[70vh] overflow-y-auto p-6 kifu-scroll">
          {tab === 'ai' && (
            <div className="space-y-5">
              <div>
                <label className="mb-2.5 block text-xs font-medium text-[#c5b7a5]">
                  AIの強さ（4段階）
                </label>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {AI_TIERS.map((tier) => {
                    const active = difficulty === tier.id;
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        onClick={() => setDifficulty(tier.id)}
                        className={`rounded-lg border p-3.5 text-left transition-colors ${
                          active
                            ? 'border-[#d4a352] bg-[#2a2117]'
                            : 'border-[#d4af6c]/15 bg-[#1d1712] hover:border-[#d4af6c]/35'
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-display text-base font-bold text-[#f7efe4]">
                            {tier.title}
                          </span>
                          <span
                            className={`text-xs ${
                              tier.id === 'unbeatable'
                                ? 'text-[#e07155] font-semibold'
                                : 'text-[#b5a694]'
                            }`}
                          >
                            {tier.rank}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-[#a89a88]">
                          {tier.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-2 block text-xs font-medium text-[#c5b7a5]">
                  あなたの手番
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'sente' as const, label: '先手 ▲（初手）' },
                    { id: 'gote' as const, label: '後手 △' },
                    { id: 'random' as const, label: '振り駒（お任せ）' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPlayerSide(opt.id)}
                      className={`rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors ${
                        playerSide === opt.id
                          ? 'border-[#d4a352] bg-[#2a2117] text-[#f7efe4]'
                          : 'border-[#d4af6c]/15 bg-[#1d1712] text-[#b5a795] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onStartAi(difficulty, playerSide);
                  onClose();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#c89646] px-5 py-3 text-sm font-semibold text-[#140f0a] transition-colors hover:bg-[#d8a756]"
              >
                <Play className="h-4 w-4" />
                <span>この設定で対局を開始する</span>
              </button>
            </div>
          )}

          {tab === 'online' && (
            <div className="space-y-6">
              {onlineRoom ? (
                <div className="space-y-4 rounded-lg border border-[#d4a352]/40 bg-[#231b13] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs text-[#b5a795]">現在の対局コード</div>
                      <div className="font-mono-tabular mt-1 text-2xl font-bold tracking-[0.2em] text-[#f3cb83]">
                        {onlineRoom.code}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopy(onlineRoom.code, 'code')}
                        className="flex items-center gap-1.5 rounded-lg border border-[#d4af6c]/25 bg-[#17120d] px-3 py-2 text-xs font-medium text-[#efe5d7] hover:bg-[#2c2218]"
                      >
                        {copiedType === 'code' ? (
                          <Check className="h-3.5 w-3.5 text-[#5cc48e]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedType === 'code' ? 'コピー済み' : 'コードをコピー'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopy(shareUrl, 'url')}
                        className="flex items-center gap-1.5 rounded-lg bg-[#c89646] px-3 py-2 text-xs font-semibold text-[#140f0a] hover:bg-[#d8a756]"
                      >
                        {copiedType === 'url' ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Link2 className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedType === 'url' ? 'リンクをコピー済み' : '招待リンクをコピー'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 border-t border-[#d4af6c]/15 pt-3 text-xs">
                    <div className="flex items-center justify-between rounded-md bg-[#17130f] px-3 py-2">
                      <span className="text-[#c5b7a5]">
                        先手 ▲ {onlineRoom.role === 'sente' ? '（あなた）' : ''}
                      </span>
                      <span
                        className={
                          onlineRoom.presence.senteConnected
                            ? 'text-[#63c792]'
                            : 'text-[#8e8274]'
                        }
                      >
                        {onlineRoom.presence.senteConnected ? '接続中' : '待機中'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-md bg-[#17130f] px-3 py-2">
                      <span className="text-[#c5b7a5]">
                        後手 △ {onlineRoom.role === 'gote' ? '（あなた）' : ''}
                      </span>
                      <span
                        className={
                          onlineRoom.presence.goteConnected
                            ? 'text-[#63c792]'
                            : 'text-[#8e8274]'
                        }
                      >
                        {onlineRoom.presence.goteConnected ? '接続中' : '待機中'}
                      </span>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Create Room */}
              <div className="space-y-3 rounded-lg border border-[#d4af6c]/15 bg-[#1d1712] p-4">
                <div className="text-sm font-semibold text-[#f4ede2]">
                  新しく対局コードを発行する
                </div>
                <p className="text-xs text-[#a89a88]">
                  発行された6桁のコード（またはURL）を相手に共有すると、リアルタイムで同期対局できます。
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'sente' as const, label: '先手 ▲ で待つ' },
                    { id: 'gote' as const, label: '後手 △ で待つ' },
                    { id: 'random' as const, label: 'ランダム' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOnlineSide(opt.id)}
                      className={`rounded-md border px-2.5 py-2 text-xs font-medium transition-colors ${
                        onlineSide === opt.id
                          ? 'border-[#d4a352] bg-[#2a2117] text-[#f7efe4]'
                          : 'border-[#d4af6c]/15 bg-[#15110d] text-[#b5a795]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={onlineLoading}
                  onClick={() => onCreateOnlineRoom(onlineSide)}
                  className="w-full rounded-lg bg-[#c89646] px-4 py-2.5 text-xs font-semibold text-[#140f0a] transition-colors hover:bg-[#d8a756] disabled:opacity-50"
                >
                  {onlineLoading ? '対局室を準備中...' : '対局コードを発行して部屋を作る'}
                </button>
              </div>

              {/* Join Room */}
              <div className="space-y-3 rounded-lg border border-[#d4af6c]/15 bg-[#1d1712] p-4">
                <div className="text-sm font-semibold text-[#f4ede2]">
                  共有されたコードで参加する
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="例: K7M9P2"
                    maxLength={8}
                    className="font-mono-tabular flex-1 rounded-lg border border-[#d4af6c]/25 bg-[#120e0b] px-3.5 py-2.5 text-sm uppercase tracking-widest text-[#f7efe4] placeholder:text-[#6e6357] focus:border-[#d4a352] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={onlineLoading || joinCode.trim().length < 4}
                    onClick={() => onJoinOnlineRoom(joinCode)}
                    className="rounded-lg border border-[#d4a352] bg-[#2a2117] px-5 py-2.5 text-xs font-semibold text-[#f7efe4] transition-colors hover:bg-[#3a2d1f] disabled:opacity-40"
                  >
                    参加する
                  </button>
                </div>
                {onlineError && (
                  <p className="text-xs text-[#e07155]">{onlineError}</p>
                )}
              </div>
            </div>
          )}

          {tab === 'local' && (
            <div className="space-y-4">
              <div className="rounded-lg border border-[#d4af6c]/15 bg-[#1d1712] p-5">
                <h3 className="font-display text-base font-bold text-[#f7efe4]">
                  盤面交互対局（二人対戦）
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[#a89a88]">
                  ひとつの画面・3D将棋盤を使って、先手と後手が交互に駒を指す対局モードです。研究や対面での対局にご利用いただけます。
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onStartLocal();
                    onClose();
                  }}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-[#c89646] px-4 py-3 text-sm font-semibold text-[#140f0a] hover:bg-[#d8a756]"
                >
                  <Play className="h-4 w-4" />
                  <span>交互対局を開始する</span>
                </button>
              </div>
            </div>
          )}

          {tab === 'review' && (
            <div className="space-y-5">
              {hasCurrentKifu && (
                <div className="rounded-lg border border-[#d4a352]/40 bg-[#231b13] p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-[#f7efe4]">
                        現在の対局を振り返る
                      </div>
                      <div className="mt-0.5 text-xs text-[#b5a795]">
                        これまでの指し手を1手ずつ再生し、形勢グラフやAI最善手を確認できます。
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onStartReviewCurrent();
                        onClose();
                      }}
                      className="shrink-0 rounded-lg bg-[#c89646] px-4 py-2 text-xs font-semibold text-[#140f0a] hover:bg-[#d8a756]"
                    >
                      振り返りへ
                    </button>
                  </div>
                </div>
              )}

              <div>
                <h3 className="mb-2.5 text-xs font-medium text-[#c5b7a5]">
                  保存された対局棋譜（自動記録）
                </h3>
                {savedGames.length === 0 ? (
                  <div className="rounded-lg border border-[#d4af6c]/15 bg-[#1d1712] px-4 py-5 text-center text-xs text-[#8f8273]">
                    保存された棋譜はまだありません。対局を進めるとここに記録されます。
                  </div>
                ) : (
                  <div className="space-y-2">
                    {savedGames.map((rec) => (
                      <div
                        key={rec.id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-[#d4af6c]/15 bg-[#1d1712] px-4 py-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-[#f4ede2]">
                            {rec.title}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-xs text-[#a89a88]">
                            <span>{rec.modeLabel}</span>
                            <span>·</span>
                            <span className="tabular-nums">{rec.totalPlies}手</span>
                            <span>·</span>
                            <span>{rec.savedAt}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onLoadSavedReview(rec);
                              onClose();
                            }}
                            className="rounded-md bg-[#2c2218] px-3 py-1.5 text-xs font-medium text-[#f3cb83] hover:bg-[#3b2e20]"
                          >
                            再生
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteSaved(rec.id)}
                            aria-label="削除"
                            className="rounded-md p-1.5 text-[#8f8273] hover:bg-[#2a1d19] hover:text-[#e07155]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="mb-2.5 text-xs font-medium text-[#c5b7a5]">
                  戦法・定跡サンプル棋譜
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {CLASSIC_KIFU_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        onLoadPresetReview(preset.id);
                        onClose();
                      }}
                      className="rounded-lg border border-[#d4af6c]/15 bg-[#1d1712] p-3.5 text-left transition-colors hover:border-[#d4a352]"
                    >
                      <div className="text-sm font-semibold text-[#f4ede2]">
                        {preset.title}
                      </div>
                      <div className="mt-1 text-xs text-[#a89a88]">
                        {preset.subtitle}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
