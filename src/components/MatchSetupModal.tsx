import React, { useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  Film,
  History,
  Link2,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { P2PConnectionStatus } from '../net/p2pMatch';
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

export interface P2PRoomUiInfo {
  role: 'host' | 'guest';
  mySide: Side;
  status: P2PConnectionStatus;
  detail: string;
  inviteToken: string;
  answerToken: string;
  peerConnected: boolean;
}

interface MatchSetupModalProps {
  open: boolean;
  initialTab?: 'ai' | 'online' | 'local' | 'review';
  currentMode: PlayMode;
  hasCurrentKifu: boolean;
  savedGames: SavedGameRecord[];
  backendAvailable: boolean;
  onlineRoom: OnlineRoomInfo | null;
  onlineError: string | null;
  onlineLoading: boolean;
  p2pInfo: P2PRoomUiInfo | null;
  p2pInvitePrefill: string;
  p2pError: string | null;
  p2pLoading: boolean;
  onClose: () => void;
  onStartAi: (difficulty: AiDifficulty, playerSide: Side | 'random') => void;
  onStartLocal: () => void;
  onCreateOnlineRoom: (preferredSide: Side | 'random') => void;
  onJoinOnlineRoom: (code: string) => void;
  onCreateP2PInvite: (preferredSide: Side | 'random') => void;
  onAcceptP2PInvite: (rawInvite: string) => void;
  onApplyP2PAnswer: (rawAnswer: string) => void;
  onResetP2P: () => void;
  onStartReviewCurrent: () => void;
  onStartHighlightCurrent: () => void;
  onLoadSavedReview: (record: SavedGameRecord) => void;
  onLoadSavedHighlight: (record: SavedGameRecord) => void;
  onDeleteSaved: (id: string) => void;
  onLoadPresetReview: (presetId: string) => void;
  onLoadPresetHighlight: (presetId: string) => void;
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
  backendAvailable,
  onlineRoom,
  onlineError,
  onlineLoading,
  p2pInfo,
  p2pInvitePrefill,
  p2pError,
  p2pLoading,
  onClose,
  onStartAi,
  onStartLocal,
  onCreateOnlineRoom,
  onJoinOnlineRoom,
  onCreateP2PInvite,
  onAcceptP2PInvite,
  onApplyP2PAnswer,
  onResetP2P,
  onStartReviewCurrent,
  onStartHighlightCurrent,
  onLoadSavedReview,
  onLoadSavedHighlight,
  onDeleteSaved,
  onLoadPresetReview,
  onLoadPresetHighlight,
}) => {
  const [tab, setTab] = useState<'ai' | 'online' | 'local' | 'review'>(initialTab);
  const [onlineTransport, setOnlineTransport] = useState<'p2p' | 'server'>('p2p');
  const [difficulty, setDifficulty] = useState<AiDifficulty>('advanced');
  const [playerSide, setPlayerSide] = useState<Side | 'random'>('sente');
  const [onlineSide, setOnlineSide] = useState<Side | 'random'>('sente');
  const [joinCode, setJoinCode] = useState('');
  const [p2pInviteInput, setP2pInviteInput] = useState('');
  const [p2pAnswerInput, setP2pAnswerInput] = useState('');
  const [copiedType, setCopiedType] = useState<
    'code' | 'url' | 'p2pInvite' | 'p2pUrl' | 'p2pAnswer' | null
  >(null);

  React.useEffect(() => {
    if (open) {
      setTab(initialTab);
      if (p2pInvitePrefill) {
        setP2pInviteInput(p2pInvitePrefill);
        setOnlineTransport('p2p');
      }
      if (!backendAvailable) {
        setOnlineTransport('p2p');
      }
    }
  }, [open, initialTab, p2pInvitePrefill, backendAvailable]);

  if (!open) return null;

  const handleCopy = async (
    text: string,
    type: 'code' | 'url' | 'p2pInvite' | 'p2pUrl' | 'p2pAnswer',
  ) => {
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
  const p2pShareUrl = p2pInfo?.inviteToken
    ? `${window.location.origin}${window.location.pathname}?p2p=${encodeURIComponent(p2pInfo.inviteToken)}`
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
        <div className="grid grid-cols-2 gap-1 border-b border-[#d4af6c]/15 bg-[#120e0b] p-2 sm:grid-cols-4">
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
              <p className="text-center text-[11px] text-[#9b8d7c]">
                ※ 超高画質モードはスペックの良いPCなら絶対推奨です（上部バーで切替可）
              </p>
            </div>
          )}

          {tab === 'online' && (
            <div className="space-y-4">
              {/* Transport Switcher (Serverless P2P always works; Server Room only shown if backend exists) */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#d4af6c]/20 bg-[#120e0a] p-2">
                <div className="flex items-center gap-2 px-1.5 text-xs text-[#d6c9b8]">
                  <Wifi className="h-4 w-4 text-[#63c792]" />
                  <span>
                    {onlineTransport === 'p2p'
                      ? '中継サーバー不要・P2P直接対戦 (WebRTC)'
                      : '専用サーバー6桁コード対戦'}
                  </span>
                </div>
                {backendAvailable && (
                  <div className="flex items-center gap-1 rounded-md bg-[#1c1610] p-0.5">
                    <button
                      type="button"
                      onClick={() => setOnlineTransport('p2p')}
                      className={`rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        onlineTransport === 'p2p'
                          ? 'bg-[#c89646] text-[#140f0a]'
                          : 'text-[#b5a795] hover:text-white'
                      }`}
                    >
                      P2P（サーバー不要）
                    </button>
                    <button
                      type="button"
                      onClick={() => setOnlineTransport('server')}
                      className={`rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        onlineTransport === 'server'
                          ? 'bg-[#c89646] text-[#140f0a]'
                          : 'text-[#b5a795] hover:text-white'
                      }`}
                    >
                      部屋コード（サーバー）
                    </button>
                  </div>
                )}
              </div>

              {onlineTransport === 'p2p' ? (
                <div className="space-y-4">
                  {/* Info Notice */}
                  <div className="flex items-start gap-2 rounded-lg border border-[#d4a352]/25 bg-[#1e1711] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#c6b6a0]">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#f0be69]" />
                    <div>
                      中継サーバーを一切使わず、お互いのブラウザ間で直接通信（WebRTC）してオンライン対局します。静的ホスティング（Cloudflare Pages等）でもそのまま動作します。
                    </div>
                  </div>

                  {/* Active P2P Status Banner */}
                  {p2pInfo && (
                    <div
                      className={`rounded-lg border p-3.5 text-xs ${
                        p2pInfo.peerConnected
                          ? 'border-[#3ec48f]/45 bg-[#14241c]'
                          : p2pInfo.status === 'error'
                          ? 'border-[#e07155]/45 bg-[#291613]'
                          : 'border-[#d4a352]/40 bg-[#231b13]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold text-[#f7efe4]">
                          {p2pInfo.peerConnected
                            ? `P2P接続完了（あなたは ${p2pInfo.mySide === 'sente' ? '▲ 先手' : '△ 後手'}）`
                            : p2pInfo.detail || '接続準備中'}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setP2pAnswerInput('');
                            onResetP2P();
                          }}
                          className="flex items-center gap-1 rounded border border-[#d4af6c]/25 bg-[#17120d] px-2.5 py-1 text-[11px] text-[#cfc2b0] hover:text-white"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>リセット</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {p2pError && (
                    <p className="rounded-lg border border-[#e07155]/40 bg-[#291512] px-3.5 py-2 text-xs text-[#f2917a]">
                      {p2pError}
                    </p>
                  )}

                  {/* Host Card: Create Invite & Apply Answer */}
                  {(!p2pInfo || p2pInfo.role === 'host') && !p2pInfo?.peerConnected && (
                    <div className="space-y-3 rounded-lg border border-[#d4af6c]/15 bg-[#1d1712] p-4">
                      <div className="text-sm font-semibold text-[#f4ede2]">
                        1. 部屋を作って相手を招待する（ホスト側）
                      </div>
                      {!p2pInfo?.inviteToken ? (
                        <>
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
                            disabled={p2pLoading}
                            onClick={() => onCreateP2PInvite(onlineSide)}
                            className="w-full rounded-lg bg-[#c89646] px-4 py-2.5 text-xs font-bold text-[#140f0a] transition-colors hover:bg-[#d8a756] disabled:opacity-50"
                          >
                            {p2pLoading
                              ? '通信経路（STUN）を収集中...'
                              : '招待コード・招待URLを発行する'}
                          </button>
                        </>
                      ) : (
                        <div className="space-y-3">
                          <div className="text-xs text-[#cfc2b0]">
                            ① 下の「招待URL」または「招待コード」をLINE等で相手に送ってください。
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => handleCopy(p2pShareUrl, 'p2pUrl')}
                              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#c89646] px-3 py-2 text-xs font-bold text-[#140f0a] hover:bg-[#d8a756]"
                            >
                              {copiedType === 'p2pUrl' ? (
                                <Check className="h-3.5 w-3.5" />
                              ) : (
                                <Link2 className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {copiedType === 'p2pUrl'
                                  ? '招待URLをコピー済み'
                                  : '招待URLをコピー（おすすめ）'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopy(p2pInfo.inviteToken, 'p2pInvite')}
                              className="flex items-center justify-center gap-1.5 rounded-lg border border-[#d4af6c]/30 bg-[#15110d] px-3 py-2 text-xs font-medium text-[#efe5d7] hover:bg-[#2a2117]"
                            >
                              {copiedType === 'p2pInvite' ? (
                                <Check className="h-3.5 w-3.5 text-[#5cc48e]" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {copiedType === 'p2pInvite' ? 'コピー済み' : 'コードのみコピー'}
                              </span>
                            </button>
                          </div>

                          <div className="border-t border-[#d4af6c]/15 pt-3">
                            <label className="mb-1.5 block text-xs text-[#cfc2b0]">
                              ② 相手から返ってきた「参加返答コード」を貼り付けて接続
                            </label>
                            <div className="flex gap-2">
                              <input
                                type="text"
                                value={p2pAnswerInput}
                                onChange={(e) => setP2pAnswerInput(e.target.value)}
                                placeholder="KAYA-A1:... を貼り付け"
                                className="flex-1 rounded-lg border border-[#d4af6c]/25 bg-[#120e0b] px-3 py-2 text-xs text-[#f7efe4] placeholder:text-[#6e6357] focus:border-[#d4a352] focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={p2pLoading || p2pAnswerInput.trim().length < 12}
                                onClick={() => onApplyP2PAnswer(p2pAnswerInput)}
                                className="rounded-lg bg-[#3ec48f] px-4 py-2 text-xs font-bold text-[#0e1914] transition-colors hover:bg-[#52d49f] disabled:opacity-40"
                              >
                                {p2pLoading ? '接続中...' : '接続して開始'}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Guest Card: Accept Invite & Generate Answer */}
                  {(!p2pInfo || p2pInfo.role === 'guest') && !p2pInfo?.peerConnected && (
                    <div className="space-y-3 rounded-lg border border-[#d4af6c]/15 bg-[#1d1712] p-4">
                      <div className="text-sm font-semibold text-[#f4ede2]">
                        2. 招待コード・URLから参加する（ゲスト側）
                      </div>
                      {!p2pInfo?.answerToken ? (
                        <>
                          <p className="text-xs text-[#a89a88]">
                            相手から届いた招待コード（または招待URL）を貼り付けて「返答コードを生成」を押してください。
                          </p>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={p2pInviteInput}
                              onChange={(e) => setP2pInviteInput(e.target.value)}
                              placeholder="KAYA-I1:... または招待URLを貼り付け"
                              className="flex-1 rounded-lg border border-[#d4af6c]/25 bg-[#120e0b] px-3 py-2 text-xs text-[#f7efe4] placeholder:text-[#6e6357] focus:border-[#d4a352] focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={p2pLoading || p2pInviteInput.trim().length < 12}
                              onClick={() => onAcceptP2PInvite(p2pInviteInput)}
                              className="rounded-lg border border-[#d4a352] bg-[#2a2117] px-4 py-2 text-xs font-semibold text-[#f7efe4] transition-colors hover:bg-[#3a2d1f] disabled:opacity-40 whitespace-nowrap"
                            >
                              {p2pLoading ? '生成中...' : '返答コードを生成'}
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="space-y-2.5">
                          <p className="text-xs text-[#cfc2b0]">
                            下の「参加返答コード」をコピーしてホストに送ってください。ホストが接続を押すと自動的に対局画面へ切り替わります。
                          </p>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              readOnly
                              value={p2pInfo.answerToken}
                              className="flex-1 rounded-lg border border-[#d4af6c]/25 bg-[#120e0b] px-3 py-2 text-xs text-[#f3cb83] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleCopy(p2pInfo.answerToken, 'p2pAnswer')}
                              className="flex items-center gap-1.5 rounded-lg bg-[#c89646] px-4 py-2 text-xs font-bold text-[#140f0a] hover:bg-[#d8a756] whitespace-nowrap"
                            >
                              {copiedType === 'p2pAnswer' ? (
                                <Check className="h-3.5 w-3.5" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {copiedType === 'p2pAnswer' ? 'コピー済み' : '返答コードをコピー'}
                              </span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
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
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-[#f7efe4]">
                        現在の対局を振り返る
                      </div>
                      <div className="mt-0.5 text-xs text-[#b5a795]">
                        AIが名場面を抽出する約1分ハイライト再生、または1手ずつの棋譜解析を行えます。
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onStartHighlightCurrent();
                          onClose();
                        }}
                        className="flex items-center gap-1.5 rounded-lg bg-[#c89646] px-3.5 py-2 text-xs font-bold text-[#140f0a] hover:bg-[#d8a756]"
                      >
                        <Film className="h-3.5 w-3.5" />
                        <span>1分ハイライト</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onStartReviewCurrent();
                          onClose();
                        }}
                        className="shrink-0 rounded-lg border border-[#d4a352]/45 bg-[#2d2217] px-3.5 py-2 text-xs font-semibold text-[#f3cb83] hover:bg-[#3a2c1e]"
                      >
                        棋譜振り返り
                      </button>
                    </div>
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
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#d4af6c]/15 bg-[#1d1712] px-4 py-3"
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
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onLoadSavedHighlight(rec);
                              onClose();
                            }}
                            className="flex items-center gap-1 rounded-md bg-[#c89646] px-2.5 py-1.5 text-xs font-bold text-[#140f0a] hover:bg-[#d8a756]"
                          >
                            <Film className="h-3 w-3" />
                            <span>ハイライト</span>
                          </button>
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
                    <div
                      key={preset.id}
                      className="flex flex-col justify-between rounded-lg border border-[#d4af6c]/15 bg-[#1d1712] p-3.5"
                    >
                      <div>
                        <div className="text-sm font-semibold text-[#f4ede2]">
                          {preset.title}
                        </div>
                        <div className="mt-1 text-xs text-[#a89a88]">
                          {preset.subtitle}
                        </div>
                      </div>
                      <div className="mt-3 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onLoadPresetHighlight(preset.id);
                            onClose();
                          }}
                          className="flex items-center gap-1 rounded-md bg-[#c89646] px-2.5 py-1.5 text-xs font-bold text-[#140f0a] hover:bg-[#d8a756]"
                        >
                          <Film className="h-3 w-3" />
                          <span>1分ハイライト</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onLoadPresetReview(preset.id);
                            onClose();
                          }}
                          className="rounded-md border border-[#d4af6c]/25 bg-[#261e16] px-2.5 py-1.5 text-xs font-medium text-[#f3cb83] hover:bg-[#33281d]"
                        >
                          棋譜再生
                        </button>
                      </div>
                    </div>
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
