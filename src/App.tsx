import React, { useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import {
  BarChart3,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Film,
  Flag,
  History,
  Maximize2,
  Minimize2,
  Monitor,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Smartphone,
  Swords,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { HomeWelcomeModal, UiLayoutMode } from './components/HomeWelcomeModal';
import { MatchSetupModal, OnlineRoomInfo, P2PRoomUiInfo } from './components/MatchSetupModal';
import { ReviewDrawer } from './components/ReviewDrawer';
import { P2PShogiSession } from './net/p2pMatch';
import { generateMatchHighlights, HighlightReel } from './shogi/highlights';
import {
  CLASSIC_KIFU_PRESETS,
  PIECE_KANJI,
  PIECE_SHORT_KANJI,
  applyShogiMove,
  buildStateFromMoves,
  createInitialGameState,
  getLegalDropsForPiece,
  getLegalMovesForSquare,
  replayStateAtPly,
  resignGame,
} from './shogi/rules';
import {
  SavedGameRecord,
  deleteSavedGame,
  loadSavedGames,
  saveCompletedGame,
} from './shogi/kifuStorage';
import {
  AiDifficulty,
  AnalysisResult,
  GameState,
  HAND_PIECE_ORDER,
  HandPieceType,
  KifuEntry,
  PlayMode,
  ShogiMove,
  Side,
  SquareCoord,
} from './shogi/types';
import { useAiWorker } from './shogi/useAiWorker';
import { CameraPreset, ShogiSceneController } from './three/ShogiScene';
import { shogiAudio } from './three/audio';
import { QualityMode } from './three/textures';

const DIFFICULTY_LABELS: Record<AiDifficulty, string> = {
  novice: '入門',
  intermediate: '中級',
  advanced: '上級',
  unbeatable: '神域（不敗）',
};

const CAMERA_PRESETS: { id: CameraPreset; label: string }[] = [
  { id: 'standard', label: '先手標準' },
  { id: 'gote', label: '後手視点' },
  { id: 'overhead', label: '真上俯瞰' },
  { id: 'cinematic', label: '斜め対局' },
  { id: 'side', label: '駒横鑑賞' },
];

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<ShogiSceneController | null>(null);
  const socketRef = useRef<Socket | null>(null);

  const [mode, setMode] = useState<PlayMode>('ai');
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>('intermediate');
  const [humanSide, setHumanSide] = useState<Side>('sente');
  const [gameState, setGameState] = useState<GameState>(() => createInitialGameState());
  const [historyStack, setHistoryStack] = useState<GameState[]>([]);

  const [selectedCoord, setSelectedCoord] = useState<SquareCoord | null>(null);
  const [selectedHand, setSelectedHand] = useState<{ side: Side; type: HandPieceType } | null>(
    null,
  );
  const [pendingPromoMove, setPendingPromoMove] = useState<{
    from: SquareCoord;
    to: SquareCoord;
    pieceType: GameState['board'][number][number];
    forcedPromote?: boolean;
  } | null>(null);

  const [aiThinking, setAiThinking] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [qualityMode, setQualityMode] = useState<QualityMode>('standard');
  const initialQualityRef = useRef<QualityMode>('standard');
  const [qualitySwitching, setQualitySwitching] = useState(false);
  const [qualityTarget, setQualityTarget] = useState<QualityMode>('standard');
  const [qualityProgress, setQualityProgress] = useState(0);
  const [qualityStatusLabel, setQualityStatusLabel] = useState('');
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [zenFullscreen, setZenFullscreen] = useState(false);
  const [fullscreenHintVisible, setFullscreenHintVisible] = useState(false);
  const fullscreenHintTimerRef = useRef<number | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('standard');
  const [setupModalOpen, setSetupModalOpen] = useState(false);
  const [setupInitialTab, setSetupInitialTab] = useState<'ai' | 'online' | 'local' | 'review'>(
    'ai',
  );
  const [webglLost, setWebglLost] = useState(false);

  // Online Multiplayer State (Serverless WebRTC P2P + Optional Server Room)
  const [backendAvailable, setBackendAvailable] = useState(false);
  const [onlineRoom, setOnlineRoom] = useState<OnlineRoomInfo | null>(null);
  const [onlineToken, setOnlineToken] = useState<string | null>(null);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [p2pInfo, setP2pInfo] = useState<P2PRoomUiInfo | null>(null);
  const [p2pError, setP2pError] = useState<string | null>(null);
  const [p2pLoading, setP2pLoading] = useState(false);
  const [p2pInvitePrefill, setP2pInvitePrefill] = useState('');
  const p2pSessionRef = useRef<P2PShogiSession | null>(null);
  const [rematchVotes, setRematchVotes] = useState<Side[]>([]);
  const [copiedCode, setCopiedCode] = useState(false);

  // Review Mode State
  const [reviewKifu, setReviewKifu] = useState<KifuEntry[]>([]);
  const [reviewPly, setReviewPly] = useState(0);
  const [reviewTitle, setReviewTitle] = useState('戦局振り返り');
  const [reviewDrawerOpen, setReviewDrawerOpen] = useState(false);
  const [reviewAutoPlay, setReviewAutoPlay] = useState(false);
  const [reviewEvalSeries, setReviewEvalSeries] = useState<(number | null)[]>([]);
  const [currentAnalysis, setCurrentAnalysis] = useState<AnalysisResult | null>(null);
  const [analyzingPos, setAnalyzingPos] = useState(false);
  const [batchAnalyzing, setBatchAnalyzing] = useState(false);
  const [savedGames, setSavedGames] = useState<SavedGameRecord[]>(() => loadSavedGames());

  // Device Layout & Home Screen State
  const [detectedMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 768 || navigator.maxTouchPoints > 1;
  });
  const [uiLayout, setUiLayout] = useState<UiLayoutMode>(() => {
    if (typeof window === 'undefined') return 'pc';
    return window.innerWidth < 768 ? 'mobile' : 'pc';
  });
  const [homeOpen, setHomeOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const params = new URLSearchParams(window.location.search);
    return !params.get('room') && !params.get('p2p');
  });

  // Highlight Reel (~1 min) Playback State
  const [highlightReel, setHighlightReel] = useState<HighlightReel | null>(null);
  const [highlightStepIdx, setHighlightStepIdx] = useState(0);
  const [highlightPlaying, setHighlightPlaying] = useState(false);
  const [highlightElapsedMs, setHighlightElapsedMs] = useState(0);

  const { searchBestMove, analyzePosition } = useAiWorker();

  // Keep latest handlers in refs for Three.js raycasting
  const stateRef = useRef(gameState);
  stateRef.current = gameState;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const humanSideRef = useRef(humanSide);
  humanSideRef.current = humanSide;
  const onlineRoomRef = useRef(onlineRoom);
  onlineRoomRef.current = onlineRoom;
  const p2pInfoRef = useRef(p2pInfo);
  p2pInfoRef.current = p2pInfo;
  const selectedCoordRef = useRef(selectedCoord);
  selectedCoordRef.current = selectedCoord;
  const selectedHandRef = useRef(selectedHand);
  selectedHandRef.current = selectedHand;
  const aiThinkingRef = useRef(aiThinking);
  aiThinkingRef.current = aiThinking;

  const canHumanInteract = useCallback((): boolean => {
    const st = stateRef.current;
    if (st.status !== 'playing') return false;
    if (modeRef.current === 'review') return false;
    if (modeRef.current === 'ai') {
      return !aiThinkingRef.current && st.turn === humanSideRef.current;
    }
    if (modeRef.current === 'online') {
      if (p2pSessionRef.current) {
        return Boolean(p2pInfoRef.current?.peerConnected && p2pInfoRef.current.mySide === st.turn);
      }
      const role = onlineRoomRef.current?.role;
      return role === st.turn;
    }
    return true;
  }, []);

  const commitMove = useCallback((move: ShogiMove) => {
    const st = stateRef.current;
    setSelectedCoord(null);
    setSelectedHand(null);
    setPendingPromoMove(null);

    if (modeRef.current === 'online') {
      if (p2pSessionRef.current) {
        const res = p2pSessionRef.current.submitMove(move, st.ply);
        if (!res.ok && res.error) {
          setP2pError(res.error);
        }
        return;
      }
      const code = onlineRoomRef.current?.code;
      if (!code || !socketRef.current) return;
      socketRef.current.emit(
        'game:move',
        { code, move, expectedPly: st.ply },
        (res: { ok: boolean; error?: string }) => {
          if (!res?.ok && res?.error) {
            setOnlineError(res.error);
          }
        },
      );
      return;
    }

    const next = applyShogiMove(st, move);
    setHistoryStack((prev) => [...prev, st]);
    setGameState(next);
  }, []);

  const handleSquareClick = useCallback(
    (coord: SquareCoord) => {
      if (!canHumanInteract()) return;
      const st = stateRef.current;

      // 1. If a hand piece is selected, attempt drop
      if (selectedHandRef.current) {
        const drops = getLegalDropsForPiece(st, selectedHandRef.current.type);
        const match = drops.find((d) => d.to.r === coord.r && d.to.c === coord.c);
        if (match) {
          commitMove(match);
          return;
        }
      }

      // 2. If a board piece is selected, check if clicked square is a legal destination
      if (selectedCoordRef.current) {
        if (
          selectedCoordRef.current.r === coord.r &&
          selectedCoordRef.current.c === coord.c
        ) {
          setSelectedCoord(null);
          return;
        }
        const legal = getLegalMovesForSquare(
          st,
          selectedCoordRef.current.r,
          selectedCoordRef.current.c,
        );
        const matching = legal.filter((m) => m.to.r === coord.r && m.to.c === coord.c);
        if (matching.length === 2) {
          // Optional promotion: prompt player
          setPendingPromoMove({
            from: selectedCoordRef.current,
            to: coord,
            pieceType: st.board[selectedCoordRef.current.r][selectedCoordRef.current.c],
            forcedPromote: false,
          });
          return;
        }
        if (matching.length === 1) {
          if (matching[0].promote) {
            // Forced promotion (歩・香の1段目、桂の1〜2段目): still show confirmation with 成らず disabled
            setPendingPromoMove({
              from: selectedCoordRef.current,
              to: coord,
              pieceType: st.board[selectedCoordRef.current.r][selectedCoordRef.current.c],
              forcedPromote: true,
            });
          } else {
            commitMove(matching[0]);
          }
          return;
        }
      }

      // 3. Otherwise select own piece on that square
      const clickedPiece = st.board[coord.r][coord.c];
      if (clickedPiece && clickedPiece.side === st.turn) {
        shogiAudio.playSelectTap();
        setSelectedHand(null);
        setSelectedCoord(coord);
      } else {
        setSelectedCoord(null);
        setSelectedHand(null);
      }
    },
    [canHumanInteract, commitMove],
  );

  const handleHandPieceClick = useCallback(
    (side: Side, type: HandPieceType) => {
      if (!canHumanInteract()) return;
      const st = stateRef.current;
      if (side !== st.turn || st.hands[side][type] <= 0) return;

      if (
        selectedHandRef.current &&
        selectedHandRef.current.side === side &&
        selectedHandRef.current.type === type
      ) {
        setSelectedHand(null);
        return;
      }
      shogiAudio.playSelectTap();
      setSelectedCoord(null);
      setSelectedHand({ side, type });
    },
    [canHumanInteract],
  );

  const squareClickRef = useRef(handleSquareClick);
  squareClickRef.current = handleSquareClick;
  const handClickRef = useRef(handleHandPieceClick);
  handClickRef.current = handleHandPieceClick;

  // Mount Three.js Scene Once
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;
    const ctrl = new ShogiSceneController(
      mount,
      {
        onSquareClick: (coord) => squareClickRef.current(coord),
        onHandPieceClick: (side, type) => handClickRef.current(side, type),
        onWebGLContextLost: () => setWebglLost(true),
      },
      initialQualityRef.current,
    );
    sceneRef.current = ctrl;
    ctrl.syncGameState(stateRef.current, false);

    return () => {
      ctrl.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Sync GameState into 3D Scene
  useEffect(() => {
    sceneRef.current?.syncGameState(gameState, true);
  }, [gameState]);

  // Sync selection & legal move highlights into 3D Scene
  useEffect(() => {
    let legalTargets: SquareCoord[] = [];
    if (selectedCoord) {
      const moves = getLegalMovesForSquare(gameState, selectedCoord.r, selectedCoord.c);
      const dedup = new Set<string>();
      for (const m of moves) {
        const k = `${m.to.r},${m.to.c}`;
        if (!dedup.has(k)) {
          dedup.add(k);
          legalTargets.push(m.to);
        }
      }
    } else if (selectedHand) {
      legalTargets = getLegalDropsForPiece(gameState, selectedHand.type).map((m) => m.to);
    }
    sceneRef.current?.setSelection(selectedCoord, selectedHand, legalTargets);
  }, [gameState, selectedCoord, selectedHand]);

  // Sync Best Move 3D arrow in Review Mode
  useEffect(() => {
    if (mode === 'review' && currentAnalysis?.bestMove) {
      sceneRef.current?.setBestMoveHint(currentAnalysis.bestMove);
    } else {
      sceneRef.current?.setBestMoveHint(null);
    }
  }, [mode, currentAnalysis]);

  // Sync seated kimono opponent side & thinking posture
  useEffect(() => {
    const myOnlineSide = p2pInfo?.mySide ?? onlineRoom?.role;
    const oppSide: Side =
      mode === 'ai'
        ? humanSide === 'sente'
          ? 'gote'
          : 'sente'
        : mode === 'online' && myOnlineSide === 'gote'
        ? 'sente'
        : 'gote';
    sceneRef.current?.setOpponentSide(oppSide);
    sceneRef.current?.setOpponentThinking(aiThinking);
  }, [mode, humanSide, onlineRoom?.role, p2pInfo?.mySide, aiThinking]);

  const handleChangeQuality = useCallback(
    async (next: QualityMode) => {
      const ctrl = sceneRef.current;
      if (!ctrl || next === qualityMode || qualitySwitching) return;
      setQualitySwitching(true);
      setQualityTarget(next);
      setQualityProgress(4);
      setQualityStatusLabel(
        next === 'ultra'
          ? '本榧・御蔵島柘植の超高精細テクスチャを生成中…'
          : '通常画質へ切り替え中…',
      );
      try {
        const applied = await ctrl.setQualityModeAsync(next, (pct, label) => {
          setQualityProgress(pct);
          if (label) setQualityStatusLabel(label);
        });
        if (applied) {
          setQualityMode(next);
        }
      } finally {
        setQualitySwitching(false);
      }
    },
    [qualityMode, qualitySwitching],
  );

  const handleChooseDevice = useCallback(
    (layout: UiLayoutMode, openModeMenu = false) => {
      setUiLayout(layout);
      setHomeOpen(false);
      if (openModeMenu) {
        setSetupInitialTab('ai');
        setSetupModalOpen(true);
      }
    },
    [],
  );

  const isFullscreen = isNativeFullscreen || zenFullscreen;

  const showFullscreenHint = useCallback(() => {
    if (fullscreenHintTimerRef.current !== null) {
      clearTimeout(fullscreenHintTimerRef.current);
    }
    setFullscreenHintVisible(true);
    fullscreenHintTimerRef.current = window.setTimeout(() => {
      setFullscreenHintVisible(false);
      fullscreenHintTimerRef.current = null;
    }, 2400);
  }, []);

  const exitAllFullscreen = useCallback(async () => {
    if (fullscreenHintTimerRef.current !== null) {
      clearTimeout(fullscreenHintTimerRef.current);
      fullscreenHintTimerRef.current = null;
    }
    setFullscreenHintVisible(false);
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {}
    }
    setIsNativeFullscreen(false);
    setZenFullscreen(false);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (document.fullscreenElement || zenFullscreen) {
      await exitAllFullscreen();
      return;
    }
    setDockCollapsed(false);
    try {
      await document.documentElement.requestFullscreen();
      setIsNativeFullscreen(true);
      showFullscreenHint();
    } catch {
      // Sandboxed iframe fallback: full-viewport zero-HUD immersion mode
      setZenFullscreen(true);
      showFullscreenHint();
    }
  }, [zenFullscreen, exitAllFullscreen, showFullscreenHint]);

  // Track browser fullscreen state
  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsNativeFullscreen(active);
      if (!active) {
        setZenFullscreen(false);
        setFullscreenHintVisible(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      if (fullscreenHintTimerRef.current !== null) {
        clearTimeout(fullscreenHintTimerRef.current);
      }
    };
  }, []);

  // Keyboard shortcuts: 'H' toggles control dock, 'F' toggles fullscreen, 'Escape' exits zen fullscreen
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        if (!isFullscreen) setDockCollapsed((v) => !v);
      } else if (e.key === 'f' || e.key === 'F') {
        void toggleFullscreen();
      } else if (e.key === 'Escape' && zenFullscreen && !document.fullscreenElement) {
        void exitAllFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleFullscreen, exitAllFullscreen, zenFullscreen, isFullscreen]);

  // Trigger Local AI Move when it's AI's turn
  useEffect(() => {
    if (mode !== 'ai' || gameState.status !== 'playing') return;
    if (gameState.turn === humanSide) return;

    let cancelled = false;
    setAiThinking(true);

    const timer = window.setTimeout(() => {
      searchBestMove(gameState, aiDifficulty)
        .then(({ move }) => {
          if (cancelled) return;
          setGameState((prev) => {
            if (prev.status !== 'playing' || prev.turn === humanSide) return prev;
            const next = applyShogiMove(prev, move);
            setHistoryStack((h) => [...h, prev]);
            return next;
          });
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setAiThinking(false);
        });
    }, 260);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, gameState, humanSide, aiDifficulty, searchBestMove]);

  // Auto-save game when it finishes
  const lastSavedPlyRef = useRef<string>('');
  useEffect(() => {
    if (mode === 'review' || gameState.status === 'playing' || gameState.kifu.length === 0) {
      return;
    }
    const sig = `${mode}-${gameState.ply}-${gameState.status}`;
    if (lastSavedPlyRef.current === sig) return;
    lastSavedPlyRef.current = sig;

    const modeLabel =
      mode === 'ai'
        ? `AI (${DIFFICULTY_LABELS[aiDifficulty]})`
        : mode === 'online'
        ? 'オンライン対局'
        : '交互対局';

    const winnerText =
      gameState.winner === 'sente'
        ? '先手勝'
        : gameState.winner === 'gote'
        ? '後手勝'
        : '千日手';

    const updated = saveCompletedGame({
      title: `${modeLabel} · ${winnerText}`,
      modeLabel,
      winner: gameState.winner,
      totalPlies: gameState.kifu.length,
      kifu: gameState.kifu,
    });
    setSavedGames(updated);
  }, [gameState, mode, aiDifficulty]);

  const disposeP2PSession = useCallback(() => {
    if (p2pSessionRef.current) {
      p2pSessionRef.current.dispose();
      p2pSessionRef.current = null;
    }
    setP2pInfo(null);
    setP2pError(null);
    setP2pLoading(false);
    setRematchVotes([]);
  }, []);

  const createP2PSession = useCallback((isHost: boolean): P2PShogiSession => {
    const session = new P2PShogiSession(isHost, {
      onStatusChange: (status, detail) => {
        setP2pInfo((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            status,
            detail: detail || prev.detail,
            peerConnected:
              status === 'connected'
                ? true
                : status === 'disconnected' || status === 'error'
                ? false
                : prev.peerConnected,
          };
        });
        if (status === 'connected') {
          setP2pLoading(false);
          setP2pError(null);
          setSetupModalOpen(false);
          setHomeOpen(false);
        } else if (status === 'error') {
          setP2pLoading(false);
        }
      },
      onStateSync: (nextState, mySide, peerConnected) => {
        setGameState(nextState);
        setSelectedCoord(null);
        setSelectedHand(null);
        setPendingPromoMove(null);
        setP2pInfo((prev) => (prev ? { ...prev, mySide, peerConnected } : prev));
        if (peerConnected) {
          setP2pLoading(false);
          setSetupModalOpen(false);
        }
      },
      onRematchVotes: (votes) => {
        setRematchVotes(votes);
      },
      onRoleSwap: (mySide, nextState) => {
        setGameState(nextState);
        setRematchVotes([]);
        setSelectedCoord(null);
        setSelectedHand(null);
        setPendingPromoMove(null);
        setP2pInfo((prev) => (prev ? { ...prev, mySide } : prev));
        const cam: CameraPreset = mySide === 'gote' ? 'gote' : 'standard';
        setCameraPreset(cam);
        sceneRef.current?.setCameraPreset(cam);
      },
      onError: (msg) => {
        setP2pError(msg);
        setP2pLoading(false);
      },
    });
    return session;
  }, []);

  const handleCreateP2PInvite = async (preferredSide: Side | 'random') => {
    disposeP2PSession();
    setOnlineRoom(null);
    setOnlineError(null);
    setP2pLoading(true);
    setP2pError(null);

    const session = createP2PSession(true);
    p2pSessionRef.current = session;
    setP2pInfo({
      role: 'host',
      mySide: preferredSide === 'gote' ? 'gote' : 'sente',
      status: 'gathering',
      detail: '通信経路（STUN）を収集中...',
      inviteToken: '',
      answerToken: '',
      peerConnected: false,
    });

    try {
      const res = await session.createInvite(preferredSide);
      if (p2pSessionRef.current !== session) return;
      setP2pInfo({
        role: 'host',
        mySide: res.mySide,
        status: 'waiting_answer',
        detail: '相手の参加返答コードの入力待ちです',
        inviteToken: res.inviteToken,
        answerToken: '',
        peerConnected: false,
      });
      setHighlightReel(null);
      setHighlightPlaying(false);
      setMode('online');
      setGameState(res.initialState);
      setHistoryStack([]);
      setSelectedCoord(null);
      setSelectedHand(null);
      setPendingPromoMove(null);
      const cam: CameraPreset = res.mySide === 'gote' ? 'gote' : 'standard';
      setCameraPreset(cam);
      sceneRef.current?.setCameraPreset(cam);
    } catch (err) {
      setP2pError(err instanceof Error ? err.message : '招待コードの発行に失敗しました');
      setP2pInfo(null);
      session.dispose();
      if (p2pSessionRef.current === session) p2pSessionRef.current = null;
    } finally {
      setP2pLoading(false);
    }
  };

  const handleAcceptP2PInvite = async (rawInvite: string) => {
    disposeP2PSession();
    setOnlineRoom(null);
    setOnlineError(null);
    setP2pLoading(true);
    setP2pError(null);

    const session = createP2PSession(false);
    p2pSessionRef.current = session;
    setP2pInfo({
      role: 'guest',
      mySide: 'gote',
      status: 'gathering',
      detail: '返信コードを生成中...',
      inviteToken: '',
      answerToken: '',
      peerConnected: false,
    });

    try {
      const res = await session.acceptInvite(rawInvite);
      if (p2pSessionRef.current !== session) return;
      setP2pInfo({
        role: 'guest',
        mySide: res.mySide,
        status: 'waiting_host',
        detail: '生成された返答コードをホストに送ってください。承認され次第すぐに対局が始まります。',
        inviteToken: '',
        answerToken: res.answerToken,
        peerConnected: false,
      });
      setHighlightReel(null);
      setHighlightPlaying(false);
      setMode('online');
      setGameState(createInitialGameState());
      setHistoryStack([]);
      setSelectedCoord(null);
      setSelectedHand(null);
      setPendingPromoMove(null);
      const cam: CameraPreset = res.mySide === 'gote' ? 'gote' : 'standard';
      setCameraPreset(cam);
      sceneRef.current?.setCameraPreset(cam);
    } catch (err) {
      setP2pError(err instanceof Error ? err.message : '招待コードの読み込みに失敗しました');
      setP2pInfo(null);
      session.dispose();
      if (p2pSessionRef.current === session) p2pSessionRef.current = null;
    } finally {
      setP2pLoading(false);
    }
  };

  const handleApplyP2PAnswer = async (rawAnswer: string) => {
    const session = p2pSessionRef.current;
    if (!session) return;
    setP2pLoading(true);
    setP2pError(null);
    try {
      await session.applyAnswer(rawAnswer);
    } catch (err) {
      setP2pError(err instanceof Error ? err.message : '参加返答コードの適用に失敗しました');
      setP2pLoading(false);
    }
  };

  const handleResetP2P = () => {
    disposeP2PSession();
    setP2pInvitePrefill('');
    if (window.location.search.includes('p2p=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  // Socket.IO connection helper (guarded with timeout & connect_error for static hosting)
  const ensureSocket = useCallback((): Socket => {
    if (socketRef.current) return socketRef.current;
    const socket = io({
      transports: ['websocket', 'polling'],
      timeout: 5000,
      reconnectionAttempts: 2,
    });

    socket.on('connect_error', () => {
      setOnlineLoading(false);
      setOnlineError(
        '対局サーバーに接続できません。中継サーバー不要のP2P直接対戦をご利用ください。',
      );
      socket.disconnect();
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
    });

    socket.on('game:state', (payload: { state: GameState; presence: OnlineRoomInfo['presence'] }) => {
      setGameState(payload.state);
      setSelectedCoord(null);
      setSelectedHand(null);
      setPendingPromoMove(null);
      setRematchVotes([]);
      setOnlineRoom((prev) => (prev ? { ...prev, presence: payload.presence } : prev));
    });

    socket.on('room:presence', (payload: { presence: OnlineRoomInfo['presence'] }) => {
      setOnlineRoom((prev) => (prev ? { ...prev, presence: payload.presence } : prev));
    });

    socket.on('room:rematchStatus', (payload: { votes: Side[] }) => {
      setRematchVotes(payload.votes);
    });

    socket.on('room:roleChanged', (payload: { role: Side }) => {
      setOnlineRoom((prev) => (prev ? { ...prev, role: payload.role } : prev));
      const cam: CameraPreset = payload.role === 'gote' ? 'gote' : 'standard';
      setCameraPreset(cam);
      sceneRef.current?.setCameraPreset(cam);
    });

    socketRef.current = socket;
    return socket;
  }, []);

  // Probe backend /api/health (JSON check defeats static SPA index.html fallback) & handle ?p2p= / ?room= URLs
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const urlP2P = params.get('p2p');
    const urlRoom = params.get('room');

    if (urlP2P && urlP2P.trim().length >= 12) {
      setP2pInvitePrefill(urlP2P.trim());
      setSetupInitialTab('online');
      setSetupModalOpen(true);
      setHomeOpen(false);
    }

    const probeBackendAndJoin = async () => {
      let hasBackend = false;
      try {
        const res = await fetch('/api/health', {
          signal: AbortSignal.timeout(2500),
        });
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const data = (await res.json()) as { ok?: boolean };
          hasBackend = Boolean(data?.ok);
        }
      } catch {
        hasBackend = false;
      }

      if (!active) return;
      setBackendAvailable(hasBackend);

      if (!urlP2P && urlRoom && urlRoom.trim().length >= 4) {
        if (!hasBackend) {
          setOnlineError(
            'この環境には専用サーバーが存在しないため、部屋コード機能は利用できません。サーバー不要のP2P直接対戦をご利用ください。',
          );
          setSetupInitialTab('online');
          setSetupModalOpen(true);
          setHomeOpen(false);
          return;
        }

        const code = urlRoom.trim().toUpperCase();
        const storedToken = sessionStorage.getItem(`shogi_token_${code}`);
        const socket = ensureSocket();
        setOnlineLoading(true);

        const joinTimeout = window.setTimeout(() => {
          if (!active) return;
          setOnlineLoading(false);
          setOnlineError('サーバー応答がタイムアウトしました。P2P直接対戦をご利用ください。');
          setSetupInitialTab('online');
          setSetupModalOpen(true);
        }, 5500);

        socket.emit(
          'room:join',
          { code, token: storedToken },
          (res: {
            ok: boolean;
            error?: string;
            code?: string;
            role?: Side | 'spectator';
            token?: string;
            state?: GameState;
            presence?: OnlineRoomInfo['presence'];
          }) => {
            clearTimeout(joinTimeout);
            if (!active) return;
            setOnlineLoading(false);
            if (res?.ok && res.code && res.role && res.state && res.presence) {
              if (res.token) {
                sessionStorage.setItem(`shogi_token_${res.code}`, res.token);
                setOnlineToken(res.token);
              }
              setOnlineRoom({ code: res.code, role: res.role, presence: res.presence });
              setMode('online');
              setGameState(res.state);
              const cam: CameraPreset = res.role === 'gote' ? 'gote' : 'standard';
              setCameraPreset(cam);
              sceneRef.current?.setCameraPreset(cam);
            } else {
              setOnlineError(res?.error || '参加に失敗しました');
              setSetupInitialTab('online');
              setSetupModalOpen(true);
            }
          },
        );
      }
    };

    void probeBackendAndJoin();

    return () => {
      active = false;
      socketRef.current?.disconnect();
      socketRef.current = null;
      p2pSessionRef.current?.dispose();
      p2pSessionRef.current = null;
    };
  }, [ensureSocket]);

  const handleCreateOnlineRoom = (preferredSide: Side | 'random') => {
    if (!backendAvailable) {
      setOnlineError('専用サーバーに接続できない環境です。P2P直接対戦をご利用ください。');
      return;
    }
    disposeP2PSession();
    setOnlineError(null);
    setOnlineLoading(true);
    const socket = ensureSocket();
    const timer = window.setTimeout(() => {
      setOnlineLoading(false);
      setOnlineError('サーバーからの応答がタイムアウトしました。');
    }, 5500);

    socket.emit(
      'room:create',
      { preferredSide },
      (res: {
        ok: boolean;
        code: string;
        role: Side;
        token: string;
        state: GameState;
        presence: OnlineRoomInfo['presence'];
      }) => {
        clearTimeout(timer);
        setOnlineLoading(false);
        if (res?.ok) {
          sessionStorage.setItem(`shogi_token_${res.code}`, res.token);
          setOnlineToken(res.token);
          setOnlineRoom({ code: res.code, role: res.role, presence: res.presence });
          setHighlightReel(null);
          setHighlightPlaying(false);
          setMode('online');
          setGameState(res.state);
          setHistoryStack([]);
          setSelectedCoord(null);
          setSelectedHand(null);
          const cam: CameraPreset = res.role === 'gote' ? 'gote' : 'standard';
          setCameraPreset(cam);
          sceneRef.current?.setCameraPreset(cam);
          window.history.replaceState({}, '', `?room=${res.code}`);
        } else {
          setOnlineError('対局室の作成に失敗しました');
        }
      },
    );
  };

  const handleJoinOnlineRoom = (rawCode: string) => {
    if (!backendAvailable) {
      setOnlineError('専用サーバーに接続できない環境です。P2P直接対戦をご利用ください。');
      return;
    }
    const code = rawCode.trim().toUpperCase();
    if (!code) return;
    disposeP2PSession();
    setOnlineError(null);
    setOnlineLoading(true);
    const socket = ensureSocket();
    const storedToken = sessionStorage.getItem(`shogi_token_${code}`) || onlineToken;
    const timer = window.setTimeout(() => {
      setOnlineLoading(false);
      setOnlineError('サーバーからの応答がタイムアウトしました。');
    }, 5500);

    socket.emit(
      'room:join',
      { code, token: storedToken },
      (res: {
        ok: boolean;
        error?: string;
        code?: string;
        role?: Side | 'spectator';
        token?: string;
        state?: GameState;
        presence?: OnlineRoomInfo['presence'];
      }) => {
        clearTimeout(timer);
        setOnlineLoading(false);
        if (res?.ok && res.code && res.role && res.state && res.presence) {
          if (res.token) {
            sessionStorage.setItem(`shogi_token_${res.code}`, res.token);
            setOnlineToken(res.token);
          }
          setOnlineRoom({ code: res.code, role: res.role, presence: res.presence });
          setHighlightReel(null);
          setHighlightPlaying(false);
          setMode('online');
          setGameState(res.state);
          setHistoryStack([]);
          setSelectedCoord(null);
          setSelectedHand(null);
          const cam: CameraPreset = res.role === 'gote' ? 'gote' : 'standard';
          setCameraPreset(cam);
          sceneRef.current?.setCameraPreset(cam);
          window.history.replaceState({}, '', `?room=${res.code}`);
          setSetupModalOpen(false);
        } else {
          setOnlineError(res?.error || '対局室への参加に失敗しました');
        }
      },
    );
  };

  const handleStartAi = (difficulty: AiDifficulty, playerSidePref: Side | 'random') => {
    disposeP2PSession();
    setOnlineRoom(null);
    const side: Side =
      playerSidePref === 'random'
        ? Math.random() < 0.5
          ? 'sente'
          : 'gote'
        : playerSidePref;
    setHighlightReel(null);
    setHighlightPlaying(false);
    setMode('ai');
    setAiDifficulty(difficulty);
    setHumanSide(side);
    setAiThinking(false);
    setHistoryStack([]);
    setSelectedCoord(null);
    setSelectedHand(null);
    setPendingPromoMove(null);
    setGameState(createInitialGameState());
    const cam: CameraPreset = side === 'gote' ? 'gote' : 'standard';
    setCameraPreset(cam);
    sceneRef.current?.setCameraPreset(cam);
  };

  const handleStartLocal = () => {
    disposeP2PSession();
    setOnlineRoom(null);
    setHighlightReel(null);
    setHighlightPlaying(false);
    setMode('local');
    setAiThinking(false);
    setHistoryStack([]);
    setSelectedCoord(null);
    setSelectedHand(null);
    setPendingPromoMove(null);
    setGameState(createInitialGameState());
    setCameraPreset('standard');
    sceneRef.current?.setCameraPreset('standard');
  };

  // Review Mode Functions
  const enterReviewWithKifu = useCallback(
    (kifu: KifuEntry[], title: string, jumpToEnd = false) => {
      disposeP2PSession();
      setOnlineRoom(null);
      setHighlightReel(null);
      setHighlightPlaying(false);
      setMode('review');
      setReviewKifu(kifu);
      setReviewTitle(title);
      setReviewAutoPlay(false);
      setCurrentAnalysis(null);
      setReviewEvalSeries(new Array(kifu.length).fill(null));
      const startPly = jumpToEnd ? kifu.length : 0;
      setReviewPly(startPly);
      setGameState(replayStateAtPly(kifu, startPly));
      setSelectedCoord(null);
      setSelectedHand(null);
      setReviewDrawerOpen(true);
    },
    [disposeP2PSession],
  );

  const handleJumpReviewPly = useCallback(
    (ply: number) => {
      const clamped = Math.max(0, Math.min(reviewKifu.length, ply));
      setReviewPly(clamped);
      setCurrentAnalysis(null);
      setGameState(replayStateAtPly(reviewKifu, clamped));
    },
    [reviewKifu],
  );

  // Highlight Reel (~1 min) Playback Functions
  const jumpHighlightStep = useCallback(
    (reel: HighlightReel, kifu: KifuEntry[], idx: number) => {
      const clamped = Math.max(0, Math.min(reel.steps.length - 1, idx));
      const step = reel.steps[clamped];
      if (!step) return;
      setHighlightStepIdx(clamped);
      setReviewPly(step.ply);
      setGameState(replayStateAtPly(kifu, step.ply));
      sceneRef.current?.setCinematicShot(step.cameraPos, step.cameraLookAt, step.camSpeed);
      let acc = 0;
      for (let i = 0; i < clamped; i++) acc += reel.steps[i].durationMs;
      setHighlightElapsedMs(acc);
    },
    [],
  );

  const startHighlightPlayback = useCallback(
    (kifu: KifuEntry[], title: string, evals?: (number | null)[]) => {
      if (kifu.length === 0) return;
      const reel = generateMatchHighlights(kifu, evals);
      if (reel.steps.length === 0) return;

      setReviewAutoPlay(false);
      setReviewDrawerOpen(false);
      setSetupModalOpen(false);
      setCurrentAnalysis(null);
      setMode('review');
      setReviewKifu(kifu);
      setReviewTitle(title);
      if (evals && evals.length === kifu.length) {
        setReviewEvalSeries(evals);
      } else {
        setReviewEvalSeries(new Array(kifu.length).fill(null));
      }
      setHighlightReel(reel);
      setHighlightPlaying(true);
      jumpHighlightStep(reel, kifu, 0);
    },
    [jumpHighlightStep],
  );

  const exitHighlightPlayback = useCallback(
    (openReview = false) => {
      setHighlightPlaying(false);
      setHighlightReel(null);
      sceneRef.current?.setCameraPreset(cameraPreset);
      if (openReview) {
        setReviewDrawerOpen(true);
      }
    },
    [cameraPreset],
  );

  // Highlight Step Advance & Smooth Elapsed Timer
  useEffect(() => {
    if (mode !== 'review' || !highlightReel || !highlightPlaying) return;
    const step = highlightReel.steps[highlightStepIdx];
    if (!step) {
      setHighlightPlaying(false);
      return;
    }

    const tickInterval = window.setInterval(() => {
      setHighlightElapsedMs((prev) => Math.min(highlightReel.totalDurationMs, prev + 100));
    }, 100);

    const stepTimeout = window.setTimeout(() => {
      if (highlightStepIdx + 1 < highlightReel.steps.length) {
        jumpHighlightStep(highlightReel, reviewKifu, highlightStepIdx + 1);
      } else {
        setHighlightElapsedMs(highlightReel.totalDurationMs);
        setHighlightPlaying(false);
      }
    }, step.durationMs);

    return () => {
      clearInterval(tickInterval);
      clearTimeout(stepTimeout);
    };
  }, [mode, highlightReel, highlightPlaying, highlightStepIdx, reviewKifu, jumpHighlightStep]);

  // Auto-play timer in Review Mode
  useEffect(() => {
    if (mode !== 'review' || !reviewAutoPlay || highlightReel) return;
    if (reviewPly >= reviewKifu.length) {
      setReviewAutoPlay(false);
      return;
    }
    const id = window.setTimeout(() => {
      handleJumpReviewPly(reviewPly + 1);
    }, 1050);
    return () => clearTimeout(id);
  }, [mode, reviewAutoPlay, highlightReel, reviewPly, reviewKifu.length, handleJumpReviewPly]);

  const handleAnalyzeCurrent = async () => {
    setAnalyzingPos(true);
    try {
      const res = await analyzePosition(gameState, 900, 6);
      setCurrentAnalysis(res);
      if (reviewPly > 0) {
        setReviewEvalSeries((prev) => {
          const next = [...prev];
          next[reviewPly - 1] = res.score;
          return next;
        });
      }
    } finally {
      setAnalyzingPos(false);
    }
  };

  const handleAnalyzeAllKifu = async () => {
    if (reviewKifu.length === 0) return;
    setBatchAnalyzing(true);
    try {
      const scores: (number | null)[] = new Array(reviewKifu.length).fill(null);
      for (let i = 0; i < reviewKifu.length; i++) {
        const st = replayStateAtPly(reviewKifu, i + 1);
        const res = await analyzePosition(st, 220, 4);
        scores[i] = res.score;
        setReviewEvalSeries([...scores]);
      }
    } finally {
      setBatchAnalyzing(false);
    }
  };

  const handleBranchFromReview = () => {
    const branched = replayStateAtPly(reviewKifu, reviewPly);
    setReviewDrawerOpen(false);
    setReviewAutoPlay(false);
    setCurrentAnalysis(null);
    setMode('ai');
    setHumanSide(branched.turn);
    setHistoryStack([]);
    setGameState(branched);
    const cam: CameraPreset = branched.turn === 'gote' ? 'gote' : 'standard';
    setCameraPreset(cam);
    sceneRef.current?.setCameraPreset(cam);
  };

  const handleUndo = () => {
    if (mode === 'online' || mode === 'review' || aiThinking) return;
    if (historyStack.length === 0) return;
    const stepsBack = mode === 'ai' && gameState.turn === humanSide && historyStack.length >= 2 ? 2 : 1;
    const targetIdx = Math.max(0, historyStack.length - stepsBack);
    const restored = historyStack[targetIdx];
    setHistoryStack((prev) => prev.slice(0, targetIdx));
    setGameState(restored);
    setSelectedCoord(null);
    setSelectedHand(null);
    setPendingPromoMove(null);
  };

  const handleResign = () => {
    if (gameState.status !== 'playing') return;
    if (mode === 'online') {
      if (p2pSessionRef.current) {
        p2pSessionRef.current.resign();
        return;
      }
      if (onlineRoom?.role === 'sente' || onlineRoom?.role === 'gote') {
        socketRef.current?.emit('game:resign', { code: onlineRoom.code });
      }
      return;
    }
    const resigningSide = mode === 'ai' ? humanSide : gameState.turn;
    setGameState((prev) => resignGame(prev, resigningSide));
  };

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    shogiAudio.enabled = next;
  };

  const selectCamera = (preset: CameraPreset) => {
    setCameraPreset(preset);
    sceneRef.current?.setCameraPreset(preset);
  };

  // Current turn / status text
  const turnLabel = gameState.turn === 'sente' ? '▲ 先手番' : '△ 後手番';
  const modeStatusText =
    mode === 'ai'
      ? aiThinking
        ? `AI (${DIFFICULTY_LABELS[aiDifficulty]}) 思考中...`
        : `AI対局 · ${DIFFICULTY_LABELS[aiDifficulty]}`
      : mode === 'online' && p2pInfo
      ? p2pInfo.peerConnected
        ? `P2P直接対戦 · ${p2pInfo.mySide === 'sente' ? 'あなたは先手 ▲' : 'あなたは後手 △'}`
        : 'P2P対戦 · 接続待機中'
      : mode === 'online' && onlineRoom
      ? `コード対戦 ${onlineRoom.code} · ${
          onlineRoom.role === 'sente'
            ? 'あなたは先手 ▲'
            : onlineRoom.role === 'gote'
            ? 'あなたは後手 △'
            : '観戦中'
        }`
      : mode === 'review'
      ? `${reviewTitle} · ${reviewPly}/${reviewKifu.length}手`
      : '二人交互対局';

  const activeHandSide: Side =
    mode === 'ai'
      ? humanSide
      : mode === 'online' && p2pInfo
      ? p2pInfo.mySide
      : mode === 'online' && (onlineRoom?.role === 'sente' || onlineRoom?.role === 'gote')
      ? onlineRoom.role
      : gameState.turn;

  const activeHandCounts = gameState.hands[activeHandSide];
  const hasAnyHandPiece = HAND_PIECE_ORDER.some((t) => activeHandCounts[t] > 0);
  const isMobileUi = uiLayout === 'mobile';

  const formatMmSs = (ms: number) => {
    const sec = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const currentHighlightStep = highlightReel?.steps[highlightStepIdx] ?? null;
  const currentHighlightScene =
    highlightReel && currentHighlightStep
      ? highlightReel.scenes[currentHighlightStep.sceneIndex] ?? null
      : null;

  return (
    <div
      className="relative h-screen w-screen overflow-hidden bg-[#15100c] text-[#f5efe6] select-none"
      onDoubleClick={(e) => {
        if (isFullscreen && e.clientY <= 84) {
          void exitAllFullscreen();
        }
      }}
    >
      {/* Isolated Full-Bleed WebGL Canvas Mount */}
      <div ref={canvasMountRef} className="shogi-scene fixed inset-0 z-0" />

      {webglLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#15100c] p-6 text-center">
          <div className="max-w-md rounded-xl border border-[#d4af6c]/30 bg-[#1e1711] p-6">
            <h2 className="font-display text-lg font-bold text-[#f7efe4]">
              3D描画コンテキストが中断されました
            </h2>
            <p className="mt-2 text-xs text-[#b5a795]">
              ページを再読み込みして3D将棋盤を復元してください。
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-lg bg-[#c89646] px-4 py-2 text-xs font-semibold text-[#140f0a]"
            >
              再読み込み
            </button>
          </div>
        </div>
      )}

      {/* Non-blocking Animated Quality Switching Overlay */}
      {qualitySwitching && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#120d09]/88 p-4"
          role="status"
          aria-live="polite"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#d4a352]/40 bg-[#1a140e] p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#d4a352]/20 bg-[#231a12]">
              <div className="h-9 w-9 animate-spin rounded-full border-2 border-[#d4a352]/25 border-t-[#f0be69]" />
            </div>
            <h3 className="mt-4 font-display text-lg font-bold tracking-wider text-[#f7efe4]">
              {qualityTarget === 'ultra' ? '超高画質へ調律中' : '通常画質へ切替中'}
            </h3>
            <p className="mt-1.5 min-h-[18px] text-xs text-[#c6b6a0]">
              {qualityStatusLabel || '和室の光と本榧の木目を整えています…'}
            </p>
            <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[#2a2016]">
              <div
                className="h-full rounded-full bg-[#d4a352] transition-[width] duration-200"
                style={{ width: `${Math.max(5, Math.min(100, qualityProgress))}%` }}
              />
            </div>
            <div className="mt-2 font-mono-tabular text-xs font-semibold text-[#f3cb83]">
              {Math.round(qualityProgress)}%
            </div>
          </div>
        </div>
      )}

      {/* Brief auto-fading hint only at the moment fullscreen starts */}
      {isFullscreen && fullscreenHintVisible && (
        <div className="pointer-events-none fixed inset-x-0 top-4 z-30 flex justify-center px-4">
          <div className="rounded-lg border border-[#d4af6c]/30 bg-[#14100c]/90 px-4 py-2 text-xs text-[#e7dac7] shadow-xl">
            全画面集中モード · Esc / F キー（または画面上端ダブルクリック）で解除
          </div>
        </div>
      )}

      {/* Minimal Top Bar (completely hidden in Fullscreen mode) */}
      {!isFullscreen && (
        <header
          className={`pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-2 ${
            isMobileUi ? 'px-2.5 py-2' : 'px-4 py-3.5 sm:px-5'
          }`}
        >
          <div
            className={`pointer-events-auto flex items-center rounded-lg border border-[#d4af6c]/20 bg-[#16120e]/92 shadow-lg ${
              isMobileUi ? 'gap-2 px-2.5 py-1.5' : 'gap-3.5 px-3.5 py-2'
            }`}
          >
            <button
              type="button"
              onClick={() => setHomeOpen(true)}
              className={`font-display font-bold tracking-wider text-[#f5ebdc] whitespace-nowrap shrink-0 hover:text-[#f3cb83] ${
                isMobileUi ? 'text-sm' : 'text-base'
              }`}
              title="ホーム画面（PC/スマホ・画質設定）を開く"
            >
              本榧将棋
            </button>
            <span className="text-[#d4af6c]/40" aria-hidden="true">
              |
            </span>
            <div className="flex items-center gap-1.5 text-xs text-[#d6c9b8] whitespace-nowrap">
              <span className="font-semibold text-[#f3cb83]">{turnLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{gameState.ply}手目</span>
              {!isMobileUi && (
                <>
                  <span className="hidden md:inline" aria-hidden="true">
                    ·
                  </span>
                  <span className="hidden md:inline">{modeStatusText}</span>
                </>
              )}
              {gameState.inCheck && gameState.status === 'playing' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-bold text-[#ef6850]">王手</span>
                </>
              )}
            </div>
          </div>

          <div
            className={`pointer-events-auto flex flex-wrap items-center justify-end rounded-xl border border-[#d4af6c]/25 bg-[#14100c]/95 shadow-xl ${
              isMobileUi ? 'gap-1 px-1.5 py-1' : 'gap-1.5 px-2.5 py-1.5'
            }`}
          >
            {mode === 'online' && onlineRoom && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(onlineRoom.code);
                    setCopiedCode(true);
                    setTimeout(() => setCopiedCode(false), 1600);
                  } catch {}
                }}
                className="flex items-center gap-1.5 rounded-lg border border-[#d4af6c]/35 bg-[#261d14] px-2.5 py-1.5 text-xs font-semibold text-[#f3cb83] transition-colors hover:bg-[#33271b] whitespace-nowrap"
                title="対局コードをコピー"
              >
                {copiedCode ? <Check className="h-3.5 w-3.5 text-[#63c792]" /> : <Copy className="h-3.5 w-3.5" />}
                <span className="font-mono-tabular">{onlineRoom.code}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setSetupInitialTab('ai');
                setSetupModalOpen(true);
              }}
              className={`flex items-center gap-1.5 rounded-lg border border-[#d4a352]/55 bg-[#2a2015] font-semibold text-[#f8ead4] transition-colors hover:border-[#e6b968] hover:bg-[#382b1c] whitespace-nowrap shrink-0 ${
                isMobileUi ? 'min-h-[34px] px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
              }`}
              title="AI対局・コード対戦・二人交互対局を切り替え"
            >
              <Swords className="h-3.5 w-3.5 text-[#f0be69]" />
              <span>対局</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (mode === 'review') {
                  if (highlightReel) exitHighlightPlayback(true);
                  else setReviewDrawerOpen((v) => !v);
                } else if (gameState.kifu.length > 0) {
                  enterReviewWithKifu(gameState.kifu, '現在の対局振り返り', true);
                } else {
                  setSetupInitialTab('review');
                  setSetupModalOpen(true);
                }
              }}
              className={`flex items-center gap-1.5 rounded-lg border font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isMobileUi ? 'min-h-[34px] px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
              } ${
                mode === 'review'
                  ? 'border-[#d4a352] bg-[#c89646] text-[#140f0a]'
                  : 'border-[#d4af6c]/25 bg-[#211a14] text-[#efe5d7] hover:border-[#d4af6c]/50 hover:bg-[#2d241b]'
              }`}
              title="棋譜再生・ハイライト・AI形勢グラフで戦局を振り返る"
            >
              <History className={`h-3.5 w-3.5 ${mode === 'review' ? 'text-[#140f0a]' : 'text-[#e0b261]'}`} />
              <span>{isMobileUi ? '振り返り' : '戦局振り返り'}</span>
            </button>

            {gameState.kifu.length > 0 && !highlightReel && (
              <button
                type="button"
                onClick={() =>
                  startHighlightPlayback(
                    gameState.kifu,
                    mode === 'review' ? reviewTitle : '対局ハイライト',
                    mode === 'review' ? reviewEvalSeries : undefined,
                  )
                }
                className={`flex items-center gap-1 rounded-lg border border-[#d4a352]/45 bg-[#281e13] font-semibold text-[#f3cb83] transition-colors hover:bg-[#362819] whitespace-nowrap shrink-0 ${
                  isMobileUi ? 'min-h-[34px] px-2.5 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
                }`}
                title="AIが名場面を抽出して約1分のハイライトを再生"
              >
                <Film className="h-3.5 w-3.5 text-[#f0be69]" />
                <span>{isMobileUi ? '名場面' : '1分ハイライト'}</span>
              </button>
            )}

            {/* Quality Segmented Control */}
            <div
              className="flex items-center gap-0.5 rounded-lg border border-[#d4af6c]/25 bg-[#100c09] p-0.5"
              role="group"
              aria-label="画質モード"
              title="超高画質はスペックの良いPCなら絶対推奨"
            >
              <span className="hidden xl:inline px-1.5 text-[10px] font-medium text-[#9f9180]">
                画質
              </span>
              <button
                type="button"
                disabled={qualitySwitching}
                onClick={() => void handleChangeQuality('ultra')}
                title="スペックの良いPCなら絶対推奨"
                className={`rounded-md px-2 py-1 text-[11px] transition-colors whitespace-nowrap disabled:opacity-50 ${
                  qualityMode === 'ultra'
                    ? 'bg-[#c89646] text-[#140f0a] font-bold'
                    : 'text-[#b5a795] hover:text-[#f5efe6]'
                }`}
              >
                {isMobileUi ? '超高画質' : '超高画質 (PC推奨)'}
              </button>
              <button
                type="button"
                disabled={qualitySwitching}
                onClick={() => void handleChangeQuality('standard')}
                className={`rounded-md px-2 py-1 text-[11px] transition-colors whitespace-nowrap disabled:opacity-50 ${
                  qualityMode === 'standard'
                    ? 'bg-[#362a1e] text-[#f3cb83] font-bold'
                    : 'text-[#b5a795] hover:text-[#f5efe6]'
                }`}
              >
                通常
              </button>
            </div>

            {/* PC / Smartphone Layout Toggle */}
            <button
              type="button"
              onClick={() => setUiLayout((prev) => (prev === 'pc' ? 'mobile' : 'pc'))}
              title="PC表示とスマホ表示を切り替え"
              className={`flex items-center gap-1 rounded-lg border border-[#d4af6c]/25 bg-[#211a14] font-semibold text-[#efe5d7] transition-colors hover:border-[#d4af6c]/50 hover:bg-[#2d241b] whitespace-nowrap shrink-0 ${
                isMobileUi ? 'min-h-[34px] px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
              }`}
            >
              {isMobileUi ? (
                <Smartphone className="h-3.5 w-3.5 text-[#e0b261]" />
              ) : (
                <Monitor className="h-3.5 w-3.5 text-[#e0b261]" />
              )}
              <span>{isMobileUi ? 'スマホ' : 'PC'}</span>
            </button>

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              aria-label="全画面プレイ"
              title="全画面プレイ (F)"
              className={`flex items-center gap-1 rounded-lg border border-[#d4af6c]/25 bg-[#211a14] font-semibold text-[#efe5d7] transition-colors hover:border-[#d4af6c]/50 hover:bg-[#2d241b] whitespace-nowrap shrink-0 ${
                isMobileUi ? 'min-h-[34px] px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
              }`}
            >
              <Maximize2 className="h-3.5 w-3.5 text-[#e0b261]" />
              {!isMobileUi && <span>全画面</span>}
            </button>

            <button
              type="button"
              onClick={toggleSound}
              aria-label={soundEnabled ? '効果音をオフにする' : '効果音をオンにする'}
              title={soundEnabled ? '効果音: ON（クリックで消音）' : '効果音: OFF（クリックで有効）'}
              className={`flex items-center gap-1 rounded-lg border font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isMobileUi ? 'min-h-[34px] px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
              } ${
                soundEnabled
                  ? 'border-[#d4af6c]/30 bg-[#231b14] text-[#f3cb83] hover:bg-[#31261c]'
                  : 'border-[#d4af6c]/15 bg-[#191410] text-[#8f8273] hover:text-[#d6c9b8]'
              }`}
            >
              {soundEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-[#e0b261]" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-[#8f8273]" />
              )}
              {!isMobileUi && <span>{soundEnabled ? '音 ON' : '音 OFF'}</span>}
            </button>
          </div>
        </header>
      )}

      {/* Promotion Choice Prompt (成 / 不成) */}
      {pendingPromoMove && pendingPromoMove.pieceType && (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setPendingPromoMove(null)}
        >
          <div
            className="w-72 rounded-xl border border-[#d4af6c]/35 bg-[#19140f] p-5 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-base font-bold text-[#f7efe4]">
              駒を成りますか？
            </h3>
            {pendingPromoMove.forcedPromote && (
              <p className="mt-1 text-[11px] text-[#d4a352]">
                行き所のない駒のため必ず成ります
              </p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() =>
                  commitMove({
                    from: pendingPromoMove.from,
                    to: pendingPromoMove.to,
                    promote: true,
                  })
                }
                className="flex flex-col items-center justify-center rounded-lg border border-[#d4a352] bg-[#2a2016] py-3 transition-colors hover:bg-[#3a2c1e]"
              >
                <span className="font-display text-2xl font-bold text-[#df4b3a]">
                  {PIECE_SHORT_KANJI[pendingPromoMove.pieceType.type].promoted}
                </span>
                <span className="mt-1 text-xs font-semibold text-[#f7efe4]">成る</span>
              </button>
              <button
                type="button"
                disabled={Boolean(pendingPromoMove.forcedPromote)}
                onClick={() =>
                  commitMove({
                    from: pendingPromoMove.from,
                    to: pendingPromoMove.to,
                    promote: false,
                  })
                }
                className="flex flex-col items-center justify-center rounded-lg border border-[#d4af6c]/20 bg-[#1e1812] py-3 transition-colors hover:bg-[#2a2118] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-[#1e1812]"
              >
                <span className="font-display text-2xl font-bold text-[#f3e6d3]">
                  {PIECE_SHORT_KANJI[pendingPromoMove.pieceType.type].normal}
                </span>
                <span className="mt-1 text-xs font-medium text-[#cfc2b0]">
                  {pendingPromoMove.forcedPromote ? '不可' : '成らず'}
                </span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => setPendingPromoMove(null)}
              className="mt-3 text-[11px] text-[#a89a88] hover:text-[#f5efe6]"
            >
              キャンセル
            </button>
          </div>
        </div>
      )}

      {/* Game Over Floating Banner (also lets fullscreen players rematch or exit after match ends) */}
      {mode !== 'review' && gameState.status !== 'playing' && (
        <div className="pointer-events-none fixed inset-x-0 top-20 z-20 flex justify-center px-4">
          <div className="pointer-events-auto flex flex-wrap items-center gap-4 rounded-xl border border-[#d4af6c]/35 bg-[#19140f]/95 px-6 py-3.5 shadow-2xl">
            <div>
              <div className="font-display text-base font-bold text-[#f7efe4]">
                {gameState.status === 'repetition'
                  ? '千日手により引き分け'
                  : gameState.winner === 'sente'
                  ? '先手（▲）の勝利'
                  : '後手（△）の勝利'}
              </div>
              <div className="text-xs text-[#b5a795]">
                {gameState.status === 'checkmate'
                  ? `詰み · ${gameState.ply}手にて終局`
                  : gameState.status === 'resigned'
                  ? `投了 · ${gameState.ply}手にて終局`
                  : `${gameState.ply}手にて終局`}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {gameState.kifu.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (isFullscreen) void exitAllFullscreen();
                      startHighlightPlayback(gameState.kifu, '終局後の1分ハイライト');
                    }}
                    className="flex items-center gap-1.5 rounded-lg bg-[#c89646] px-3.5 py-2 text-xs font-bold text-[#140f0a] hover:bg-[#d8a756]"
                  >
                    <Film className="h-3.5 w-3.5" />
                    <span>1分ハイライトを見る</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isFullscreen) void exitAllFullscreen();
                      enterReviewWithKifu(gameState.kifu, '終局後の戦局振り返り', true);
                    }}
                    className="rounded-lg border border-[#d4a352]/45 bg-[#2a2015] px-3.5 py-2 text-xs font-semibold text-[#f3cb83] hover:bg-[#382b1c]"
                  >
                    棋譜を振り返る
                  </button>
                </>
              )}
              {mode === 'online' && (onlineRoom || p2pInfo?.peerConnected) ? (
                <button
                  type="button"
                  onClick={() => {
                    if (p2pSessionRef.current) {
                      p2pSessionRef.current.voteRematch();
                    } else if (onlineRoom) {
                      socketRef.current?.emit('game:rematch', { code: onlineRoom.code });
                    }
                  }}
                  className="rounded-lg border border-[#d4af6c]/30 bg-[#251d15] px-3.5 py-2 text-xs font-medium text-[#f5ebdc] hover:bg-[#33281d]"
                >
                  {rematchVotes.length > 0
                    ? `再戦待機中 (${rematchVotes.length}/2)`
                    : 'もう一局（先後入替）'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (mode === 'ai') handleStartAi(aiDifficulty, humanSide);
                    else handleStartLocal();
                  }}
                  className="rounded-lg border border-[#d4af6c]/30 bg-[#251d15] px-3.5 py-2 text-xs font-medium text-[#f5ebdc] hover:bg-[#33281d]"
                >
                  もう一局
                </button>
              )}
              {isFullscreen && (
                <button
                  type="button"
                  onClick={() => void exitAllFullscreen()}
                  className="rounded-lg border border-[#d4af6c]/30 bg-[#1a140f] px-3.5 py-2 text-xs font-medium text-[#cfc2b0] hover:text-white"
                >
                  全画面解除
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Highlight Cinema Top Caption Banner (hidden in Fullscreen mode) */}
      {!isFullscreen && mode === 'review' && highlightReel && currentHighlightScene && currentHighlightStep && (
        <div className="pointer-events-none fixed inset-x-0 top-16 z-20 flex justify-center px-3 sm:top-20">
          <div className="pointer-events-auto w-full max-w-xl rounded-xl border border-[#d4a352]/40 bg-[#15110c]/95 px-4 py-3 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded bg-[#c89646] px-1.5 py-0.5 text-[10px] font-bold text-[#140f0a]">
                    ハイライト {currentHighlightScene.index + 1}/{highlightReel.scenes.length}
                  </span>
                  <span className="font-display font-bold text-[#f7e7c8]">
                    {currentHighlightScene.title}
                  </span>
                </div>
                <p className="mt-1 truncate text-xs text-[#cfc2b0]">
                  {currentHighlightScene.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => exitHighlightPlayback(true)}
                aria-label="ハイライトを終了"
                className="shrink-0 rounded-md p-1 text-[#b5a795] hover:bg-[#2a2119] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Review Mode Side Drawer / Mobile Bottom Sheet (hidden in Fullscreen mode) */}
      <ReviewDrawer
        open={!isFullscreen && mode === 'review' && reviewDrawerOpen && !highlightReel}
        isMobile={isMobileUi}
        kifu={reviewKifu}
        currentPly={reviewPly}
        evalSeries={reviewEvalSeries}
        analysis={currentAnalysis}
        analyzing={analyzingPos}
        batchAnalyzing={batchAnalyzing}
        onClose={() => setReviewDrawerOpen(false)}
        onJumpToPly={handleJumpReviewPly}
        onAnalyzeCurrent={handleAnalyzeCurrent}
        onAnalyzeAll={handleAnalyzeAllKifu}
        onBranchFromHere={handleBranchFromReview}
        onStartHighlight={() =>
          startHighlightPlayback(reviewKifu, reviewTitle, reviewEvalSeries)
        }
      />

      {/* Unified Collapsible Bottom Control Dock (completely hidden in Fullscreen mode) */}
      {!isFullscreen && (
        <div
          className={`fixed bottom-4 left-1/2 z-20 w-[min(920px,95vw)] -translate-x-1/2 transition-transform duration-300 ${
            dockCollapsed ? 'translate-y-[calc(100%-26px)]' : 'translate-y-0'
          }`}
        >
        {/* Collapse Toggle Handle */}
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="flex items-center gap-1.5 rounded-t-lg border border-b-0 border-[#d4af6c]/20 bg-[#16120e]/92 px-3.5 py-1 text-[11px] font-medium text-[#cfc2b0] hover:text-white"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                <span>操作パネルを表示 (H)</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                <span>盤面鑑賞モード (H)</span>
              </>
            )}
          </button>
        </div>

        {/* Main Dock Panel */}
        <div
          className={`rounded-xl border border-[#d4af6c]/20 bg-[#16120e]/94 shadow-2xl ${
            isMobileUi ? 'px-3 py-2' : 'px-4 py-2.5'
          }`}
        >
          {mode === 'review' && highlightReel ? (
            <div className="space-y-2">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#2a2118]">
                <div
                  className="h-full bg-[#c89646] transition-[width] duration-150"
                  style={{
                    width: `${
                      highlightReel.totalDurationMs > 0
                        ? Math.min(
                            100,
                            Math.round((highlightElapsedMs / highlightReel.totalDurationMs) * 100),
                          )
                        : 0
                    }%`,
                  }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (!currentHighlightScene) return;
                      const prevScene =
                        highlightReel.scenes[Math.max(0, currentHighlightScene.index - 1)];
                      if (prevScene) jumpHighlightStep(highlightReel, reviewKifu, prevScene.stepStartIndex);
                    }}
                    className="rounded-md border border-[#d4af6c]/20 bg-[#201913] p-2 text-[#e6dac8] hover:bg-[#2d231a]"
                    title="前の名場面"
                  >
                    <SkipBack className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!highlightPlaying && highlightStepIdx >= highlightReel.steps.length - 1) {
                        jumpHighlightStep(highlightReel, reviewKifu, 0);
                      }
                      setHighlightPlaying((v) => !v);
                    }}
                    className="flex items-center gap-1.5 rounded-md bg-[#c89646] px-3.5 py-2 text-xs font-bold text-[#140f0a] hover:bg-[#d8a756]"
                  >
                    {highlightPlaying ? (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        <span>一時停止</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        <span>再生</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!currentHighlightScene) return;
                      const nextIdx = Math.min(
                        highlightReel.scenes.length - 1,
                        currentHighlightScene.index + 1,
                      );
                      const nextScene = highlightReel.scenes[nextIdx];
                      if (nextScene) jumpHighlightStep(highlightReel, reviewKifu, nextScene.stepStartIndex);
                    }}
                    className="rounded-md border border-[#d4af6c]/20 bg-[#201913] p-2 text-[#e6dac8] hover:bg-[#2d231a]"
                    title="次の名場面"
                  >
                    <SkipForward className="h-4 w-4" />
                  </button>
                </div>

                <div className="text-xs text-[#d6c9b8]">
                  <span className="font-mono-tabular text-[#f3cb83]">
                    {formatMmSs(highlightElapsedMs)} / {formatMmSs(highlightReel.totalDurationMs)}
                  </span>
                  <span className="mx-2 text-[#6e6255]">·</span>
                  <span>
                    {currentHighlightStep ? `${currentHighlightStep.ply}手目 ${currentHighlightStep.notation}` : ''}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => exitHighlightPlayback(true)}
                    className="rounded-md border border-[#d4a352]/40 bg-[#251d15] px-3 py-1.5 text-xs font-medium text-[#f3cb83] hover:bg-[#33281d]"
                  >
                    棋譜解析へ
                  </button>
                  <button
                    type="button"
                    onClick={() => exitHighlightPlayback(false)}
                    className="rounded-md border border-[#d4af6c]/20 px-3 py-1.5 text-xs font-medium text-[#cfc2b0] hover:bg-[#251d15]"
                  >
                    終了
                  </button>
                </div>
              </div>
            </div>
          ) : mode === 'review' ? (
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Review Scrubber */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setReviewAutoPlay(false);
                    handleJumpReviewPly(0);
                  }}
                  aria-label="初手へ"
                  className="rounded-md border border-[#d4af6c]/15 bg-[#201913] p-2 text-[#e6dac8] hover:bg-[#2d231a]"
                >
                  <ChevronsLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReviewAutoPlay(false);
                    handleJumpReviewPly(reviewPly - 1);
                  }}
                  aria-label="一手戻す"
                  className="rounded-md border border-[#d4af6c]/15 bg-[#201913] p-2 text-[#e6dac8] hover:bg-[#2d231a]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setReviewAutoPlay((v) => !v)}
                  className="flex items-center gap-1.5 rounded-md bg-[#c89646] px-3 py-2 text-xs font-semibold text-[#140f0a] hover:bg-[#d8a756]"
                >
                  {reviewAutoPlay ? (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      <span>停止</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      <span>再生</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReviewAutoPlay(false);
                    handleJumpReviewPly(reviewPly + 1);
                  }}
                  aria-label="一手進める"
                  className="rounded-md border border-[#d4af6c]/15 bg-[#201913] p-2 text-[#e6dac8] hover:bg-[#2d231a]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReviewAutoPlay(false);
                    handleJumpReviewPly(reviewKifu.length);
                  }}
                  aria-label="終局へ"
                  className="rounded-md border border-[#d4af6c]/15 bg-[#201913] p-2 text-[#e6dac8] hover:bg-[#2d231a]"
                >
                  <ChevronsRight className="h-4 w-4" />
                </button>
              </div>

              <div className="text-xs text-[#d6c9b8]">
                <span className="font-mono-tabular text-[#f3cb83]">
                  {reviewPly}/{reviewKifu.length}手
                </span>
                <span className="mx-2 text-[#6e6255]">·</span>
                <span>
                  {reviewPly > 0 ? reviewKifu[reviewPly - 1]?.notation : '開始局面（平手）'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {reviewKifu.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      startHighlightPlayback(reviewKifu, reviewTitle, reviewEvalSeries)
                    }
                    className="flex items-center gap-1 rounded-md bg-[#c89646] px-2.5 py-1.5 text-xs font-bold text-[#140f0a] hover:bg-[#d8a756]"
                  >
                    <Film className="h-3.5 w-3.5" />
                    <span>1分ハイライト</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setReviewDrawerOpen((v) => !v)}
                  className="flex items-center gap-1.5 rounded-md border border-[#d4a352]/40 bg-[#251d15] px-3 py-1.5 text-xs font-medium text-[#f3cb83] hover:bg-[#33281d]"
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  <span>{reviewDrawerOpen ? '解析を隠す' : '棋譜・形勢'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSetupInitialTab('ai');
                    setSetupModalOpen(true);
                  }}
                  className="rounded-md border border-[#d4af6c]/20 px-3 py-1.5 text-xs font-medium text-[#cfc2b0] hover:bg-[#251d15]"
                >
                  対局へ戻る
                </button>
              </div>
            </div>
          ) : (
            <div className={`flex flex-wrap items-center justify-between ${isMobileUi ? 'gap-2' : 'gap-3'}`}>
              {/* Camera Presets */}
              <div
                className={`flex items-center gap-1 rounded-lg bg-[#100d0a] p-1 ${
                  isMobileUi ? 'w-full overflow-x-auto kifu-scroll' : ''
                }`}
              >
                {CAMERA_PRESETS.map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => selectCamera(cam.id)}
                    className={`rounded-md font-medium whitespace-nowrap transition-colors ${
                      isMobileUi ? 'min-h-[34px] px-3 py-1.5 text-xs' : 'px-2.5 py-1.5 text-xs'
                    } ${
                      cameraPreset === cam.id
                        ? 'bg-[#2e241b] text-[#f3cb83]'
                        : 'text-[#a89a88] hover:text-white'
                    }`}
                  >
                    {cam.label}
                  </button>
                ))}
              </div>

              {/* Interactive Captured Hand Tray (Komadai shortcut) */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#9b8d7c] whitespace-nowrap">
                  {activeHandSide === 'sente' ? '▲持駒:' : '△持駒:'}
                </span>
                {!hasAnyHandPiece ? (
                  <span className="text-xs text-[#6e6255]">なし</span>
                ) : (
                  <div className="flex flex-wrap items-center gap-1">
                    {HAND_PIECE_ORDER.map((t) => {
                      const cnt = activeHandCounts[t];
                      if (cnt <= 0) return null;
                      const isSel =
                        selectedHand?.side === activeHandSide && selectedHand?.type === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => handleHandPieceClick(activeHandSide, t)}
                          className={`flex items-center gap-1 rounded-md border font-medium transition-colors ${
                            isMobileUi ? 'min-h-[38px] px-3 py-1.5 text-sm' : 'px-2 py-1 text-xs'
                          } ${
                            isSel
                              ? 'border-[#f0b85b] bg-[#3a2b18] text-[#ffe5b4]'
                              : 'border-[#d4af6c]/25 bg-[#231b13] text-[#efe5d7] hover:border-[#d4af6c]/55'
                          }`}
                          title={`${PIECE_KANJI[t].normal}を打つ`}
                        >
                          <span className="font-display font-bold">
                            {PIECE_SHORT_KANJI[t].normal}
                          </span>
                          {cnt > 1 && (
                            <span className="font-mono-tabular text-[11px] text-[#d4a352]">
                              ×{cnt}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Game Actions */}
              <div className="flex items-center gap-1.5">
                {mode !== 'online' && (
                  <button
                    type="button"
                    disabled={historyStack.length === 0 || aiThinking || gameState.status !== 'playing'}
                    onClick={handleUndo}
                    className={`flex items-center gap-1 rounded-md border border-[#d4af6c]/20 bg-[#201913] font-medium text-[#e6dac8] transition-colors hover:bg-[#2d231a] disabled:opacity-35 whitespace-nowrap ${
                      isMobileUi ? 'min-h-[36px] px-3 py-1.5 text-xs' : 'px-2.5 py-1.5 text-xs'
                    }`}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>待った</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={gameState.status !== 'playing'}
                  onClick={handleResign}
                  className={`flex items-center gap-1 rounded-md border border-[#d4af6c]/20 bg-[#201913] font-medium text-[#e6dac8] transition-colors hover:border-[#d9583b]/50 hover:text-[#f08b75] disabled:opacity-35 whitespace-nowrap ${
                    isMobileUi ? 'min-h-[36px] px-3 py-1.5 text-xs' : 'px-2.5 py-1.5 text-xs'
                  }`}
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span>投了</span>
                </button>
              </div>
            </div>
          )}
        </div>
        </div>
      )}

      {/* Home Screen PC / Smartphone Chooser */}
      <HomeWelcomeModal
        open={homeOpen}
        detectedMobile={detectedMobile}
        qualityMode={qualityMode}
        onSelectQuality={(q) => void handleChangeQuality(q)}
        onChooseDevice={handleChooseDevice}
      />

      {/* Match Setup & Mode Switch Modal */}
      <MatchSetupModal
        open={setupModalOpen}
        initialTab={setupInitialTab}
        currentMode={mode}
        hasCurrentKifu={gameState.kifu.length > 0}
        savedGames={savedGames}
        backendAvailable={backendAvailable}
        onlineRoom={onlineRoom}
        onlineError={onlineError}
        onlineLoading={onlineLoading}
        p2pInfo={p2pInfo}
        p2pInvitePrefill={p2pInvitePrefill}
        p2pError={p2pError}
        p2pLoading={p2pLoading}
        onClose={() => setSetupModalOpen(false)}
        onStartAi={handleStartAi}
        onStartLocal={handleStartLocal}
        onCreateOnlineRoom={handleCreateOnlineRoom}
        onJoinOnlineRoom={handleJoinOnlineRoom}
        onCreateP2PInvite={(side) => void handleCreateP2PInvite(side)}
        onAcceptP2PInvite={(inv) => void handleAcceptP2PInvite(inv)}
        onApplyP2PAnswer={(ans) => void handleApplyP2PAnswer(ans)}
        onResetP2P={handleResetP2P}
        onStartReviewCurrent={() =>
          enterReviewWithKifu(gameState.kifu, '現在の対局振り返り', true)
        }
        onStartHighlightCurrent={() =>
          startHighlightPlayback(gameState.kifu, '現在の対局ハイライト')
        }
        onLoadSavedReview={(rec) => enterReviewWithKifu(rec.kifu, rec.title, false)}
        onLoadSavedHighlight={(rec) =>
          startHighlightPlayback(rec.kifu, `${rec.title} ハイライト`)
        }
        onDeleteSaved={(id) => setSavedGames(deleteSavedGame(id))}
        onLoadPresetReview={(presetId) => {
          const preset = CLASSIC_KIFU_PRESETS.find((p) => p.id === presetId);
          if (!preset) return;
          const built = buildStateFromMoves(preset.moves);
          enterReviewWithKifu(built.kifu, preset.title, false);
        }}
        onLoadPresetHighlight={(presetId) => {
          const preset = CLASSIC_KIFU_PRESETS.find((p) => p.id === presetId);
          if (!preset) return;
          const built = buildStateFromMoves(preset.moves);
          startHighlightPlayback(built.kifu, preset.title);
        }}
      />
    </div>
  );
}
