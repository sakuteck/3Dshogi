import { PIECE_KANJI, applyShogiMove, createInitialGameState } from './rules';
import { GameState, KifuEntry, PieceType } from './types';

export interface HighlightStep {
  sceneIndex: number;
  ply: number;
  notation: string;
  durationMs: number;
  cameraPos: [number, number, number];
  cameraLookAt: [number, number, number];
  camSpeed: number;
  isClimaxMove: boolean;
  evalScore: number;
}

export interface HighlightScene {
  index: number;
  title: string;
  subtitle: string;
  startPly: number;
  focusPly: number;
  endPly: number;
  stepStartIndex: number;
}

export interface HighlightReel {
  scenes: HighlightScene[];
  steps: HighlightStep[];
  totalDurationMs: number;
}

const PIECE_WORTH: Record<PieceType, number> = {
  FU: 100,
  KY: 340,
  KE: 410,
  GI: 560,
  KI: 630,
  KA: 960,
  HI: 1120,
  OU: 15000,
};

function quickStaticEval(state: GameState): number {
  let score = 0;
  let ksR = 8;
  let ksC = 4;
  let kgR = 0;
  let kgC = 4;

  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const p = state.board[r][c];
      if (!p) continue;
      if (p.type === 'OU') {
        if (p.side === 'sente') {
          ksR = r;
          ksC = c;
        } else {
          kgR = r;
          kgC = c;
        }
        continue;
      }
      let val = PIECE_WORTH[p.type];
      if (p.promoted) {
        if (p.type === 'HI') val += 360;
        else if (p.type === 'KA') val += 320;
        else if (p.type === 'FU') val += 440;
        else val += 140;
      }
      const adv = p.side === 'sente' ? 8 - r : r;
      if (p.type === 'FU') val += adv * 8;
      if (p.type === 'HI' && adv >= 6) val += 55;
      score += p.side === 'sente' ? val : -val;
    }
  }

  for (const t of ['FU', 'KY', 'KE', 'GI', 'KI', 'KA', 'HI'] as const) {
    score += state.hands.sente[t] * Math.round(PIECE_WORTH[t] * 1.12);
    score -= state.hands.gote[t] * Math.round(PIECE_WORTH[t] * 1.12);
  }

  // King pressure / shield term
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const sr = ksR + dr;
      const sc = ksC + dc;
      if (sr >= 0 && sr < 9 && sc >= 0 && sc < 9) {
        const p = state.board[sr][sc];
        if (p?.side === 'sente') score += 26;
        else if (p?.side === 'gote') score -= 42;
      }
      const gr = kgR + dr;
      const gc = kgC + dc;
      if (gr >= 0 && gr < 9 && gc >= 0 && gc < 9) {
        const p = state.board[gr][gc];
        if (p?.side === 'gote') score -= 26;
        else if (p?.side === 'sente') score += 42;
      }
    }
  }

  return score;
}

function findKingCoord(state: GameState, side: 'sente' | 'gote'): { r: number; c: number } {
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const p = state.board[r][c];
      if (p && p.type === 'OU' && p.side === side) return { r, c };
    }
  }
  return side === 'sente' ? { r: 8, c: 4 } : { r: 0, c: 4 };
}

function buildCameraForScene(
  sceneRole: number,
  focusCoord: { r: number; c: number },
  side: 'sente' | 'gote',
  isFinalClimax: boolean,
): { pos: [number, number, number]; lookAt: [number, number, number]; speed: number } {
  // World coordinate of action square on board top (y = 2.60)
  const fx = (focusCoord.c - 4) * 0.34;
  const fz = (focusCoord.r - 4) * 0.37;
  const tx = fx * 0.45;
  const tz = fz * 0.45;

  if (isFinalClimax) {
    const xSide = fx >= 0 ? -3.4 : 3.4;
    const zSide = side === 'sente' ? 3.55 : -3.55;
    return {
      pos: [xSide, 4.95, zSide],
      lookAt: [tx, 2.72, tz],
      speed: 2.0,
    };
  }

  switch (sceneRole % 5) {
    case 0:
      // Sweeping diagonal opening/skirmish shot
      return {
        pos: [3.95, 5.45, 4.25],
        lookAt: [tx, 2.68, tz],
        speed: 2.2,
      };
    case 1:
      // Dramatic low-angle side sweep looking across piece silhouettes
      return {
        pos: [fx >= 0 ? -4.55 : 4.55, 4.35, fz * 0.4 + 1.55],
        lookAt: [tx, 2.74, tz],
        speed: 2.1,
      };
    case 2:
      // Opponent-side intense perspective
      return {
        pos: [-2.65, 5.55, side === 'gote' ? -4.05 : 4.05],
        lookAt: [tx, 2.66, tz],
        speed: 2.3,
      };
    case 3:
      // Tactical overhead overview switching down into the center
      return {
        pos: [tx * 0.3, 6.75, 1.35],
        lookAt: [tx * 0.5, 2.6, tz * 0.5],
        speed: 2.4,
      };
    default:
      // Reverse diagonal hero angle
      return {
        pos: [-3.9, 5.15, -3.75],
        lookAt: [tx, 2.7, tz],
        speed: 2.1,
      };
  }
}

export function generateMatchHighlights(
  kifu: KifuEntry[],
  evalSeries?: (number | null)[],
): HighlightReel {
  if (kifu.length === 0) {
    return { scenes: [], steps: [], totalDurationMs: 0 };
  }

  // 1. Replay match and score every ply for dramatic turning-point value
  const states: GameState[] = [createInitialGameState()];
  const evals: number[] = [0];

  interface ScoredPly {
    ply: number;
    drama: number;
    tag: string;
    detail: string;
    to: { r: number; c: number };
    side: 'sente' | 'gote';
  }

  const scored: ScoredPly[] = [];

  for (let i = 0; i < kifu.length; i++) {
    const entry = kifu[i];
    const prev = states[i];
    const next = applyShogiMove(prev, entry.move);
    states.push(next);

    const extEval = evalSeries?.[i];
    const ev = typeof extEval === 'number' ? extEval : quickStaticEval(next);
    evals.push(ev);

    const prevEv = evals[i];
    const swing = Math.abs(ev - prevEv);
    const reversed =
      (prevEv > 120 && ev < -120) || (prevEv < -120 && ev > 120);

    let drama = 10;
    let tag = '好手';
    let detail = `${entry.ply}手目 ${entry.notation}`;

    if (next.status === 'checkmate') {
      drama += 2200;
      tag = '決着・詰み';
      detail = `${entry.ply}手目 ${entry.notation} — 鮮やかな詰み`;
    } else if (next.inCheck) {
      drama += 170;
      tag = '王手の攻防';
      detail = `${entry.ply}手目 ${entry.notation} — 玉に迫る王手`;
    }

    if (entry.capturedType) {
      const capBonus =
        entry.capturedType === 'HI' || entry.capturedType === 'KA'
          ? 290
          : entry.capturedType === 'KI' || entry.capturedType === 'GI'
          ? 165
          : entry.capturedType === 'KE' || entry.capturedType === 'KY'
          ? 95
          : 28;
      drama += capBonus;
      if (!next.inCheck && next.status !== 'checkmate' && capBonus >= 160) {
        tag = '駒得・激戦';
        detail = `${entry.ply}手目 ${entry.notation} — ${PIECE_KANJI[entry.capturedType].normal}を取り込む`;
      }
    }

    if (entry.move.promote) {
      const movedPiece = prev.board[entry.move.from!.r][entry.move.from!.c];
      const promoBonus =
        movedPiece?.type === 'HI' || movedPiece?.type === 'KA' ? 280 : 145;
      drama += promoBonus;
      if (next.status !== 'checkmate' && promoBonus >= 240) {
        tag = '大駒の成り';
        detail = `${entry.ply}手目 ${entry.notation} — 敵陣突破の成り込み`;
      }
    }

    if (entry.move.dropType) {
      const oppKing = findKingCoord(next, next.turn);
      const dist = Math.max(
        Math.abs(entry.move.to.r - oppKing.r),
        Math.abs(entry.move.to.c - oppKing.c),
      );
      if (dist <= 2) {
        drama += 165;
        if (next.status !== 'checkmate' && !next.inCheck) {
          tag = '急所の打ち込み';
          detail = `${entry.ply}手目 ${entry.notation} — 玉頭への鋭い投入`;
        }
      }
    }

    if (swing >= 180) {
      drama += Math.min(360, Math.round(swing * 0.58));
      if (reversed && next.status !== 'checkmate') {
        drama += 260;
        tag = '形勢逆転';
        detail = `${entry.ply}手目 ${entry.notation} — 流れを変える大転機`;
      } else if (swing >= 340 && next.status !== 'checkmate' && !next.inCheck) {
        tag = '形勢急変';
        detail = `${entry.ply}手目 ${entry.notation} — 勝負を大きく傾ける一手`;
      }
    }

    // Prefer opening clash slightly over dead early pawn pushes
    if (entry.ply <= 6) drama *= 0.55;

    scored.push({
      ply: entry.ply,
      drama,
      tag,
      detail,
      to: entry.move.to,
      side: entry.side,
    });
  }

  // 2. Choose 3-5 well-spaced iconic highlight moments + guaranteed finale climax
  const totalPlies = kifu.length;
  const targetSceneCount =
    totalPlies <= 10 ? 2 : totalPlies <= 28 ? 3 : totalPlies <= 65 ? 4 : 5;

  const chosen: ScoredPly[] = [];
  const lastScored = scored[scored.length - 1];
  chosen.push(lastScored);

  const minGap = Math.max(3, Math.floor(totalPlies / (targetSceneCount + 1)));
  const candidates = [...scored.slice(0, -1)].sort((a, b) => b.drama - a.drama);

  for (const cand of candidates) {
    if (chosen.length >= targetSceneCount) break;
    const tooClose = chosen.some((c) => Math.abs(c.ply - cand.ply) < minGap);
    if (!tooClose) {
      chosen.push(cand);
    }
  }

  // Fallback fill if spacing was strict
  if (chosen.length < targetSceneCount) {
    for (const cand of candidates) {
      if (chosen.length >= targetSceneCount) break;
      if (!chosen.some((c) => Math.abs(c.ply - cand.ply) <= 2)) {
        chosen.push(cand);
      }
    }
  }

  chosen.sort((a, b) => a.ply - b.ply);

  // 3. Build scenes with 2-3 buildup context moves before each focal move
  const scenes: HighlightScene[] = [];
  const rawSteps: Omit<HighlightStep, 'durationMs'>[] = [];
  let prevEndPly = 0;

  chosen.forEach((moment, idx) => {
    const isFinal = idx === chosen.length - 1;
    const leadIn = totalPlies <= 8 ? 1 : isFinal ? 3 : 2;
    const startPly = Math.max(prevEndPly + 1, moment.ply - leadIn, 1);
    const endPly = Math.min(totalPlies, moment.ply);
    prevEndPly = endPly;

    const cam = buildCameraForScene(idx, moment.to, moment.side, isFinal);
    const sceneIndex = scenes.length;
    const stepStartIndex = rawSteps.length;

    const phaseLabel =
      idx === 0 && totalPlies > 16 && !isFinal
        ? '【序盤〜中盤の要所】'
        : isFinal
        ? '【終局・クライマックス】'
        : `【名場面 ${idx + 1}】`;

    scenes.push({
      index: sceneIndex,
      title: `${phaseLabel}${moment.tag}`,
      subtitle: moment.detail,
      startPly,
      focusPly: moment.ply,
      endPly,
      stepStartIndex,
    });

    // Include jump-setup state before first ply of scene (shown briefly) + each move through climax
    const setupPly = Math.max(0, startPly - 1);
    rawSteps.push({
      sceneIndex,
      ply: setupPly,
      notation: setupPly === 0 ? '開始局面' : kifu[setupPly - 1].notation,
      cameraPos: cam.pos,
      cameraLookAt: cam.lookAt,
      camSpeed: cam.speed,
      isClimaxMove: false,
      evalScore: evals[setupPly] ?? 0,
    });

    for (let p = startPly; p <= endPly; p++) {
      const isClimax = p === moment.ply;
      // Gently drift camera closer or orbit slightly during climax move
      const climaxPos: [number, number, number] = isClimax
        ? [cam.pos[0] * 0.9, cam.pos[1] * 0.92, cam.pos[2] * 0.9]
        : cam.pos;
      rawSteps.push({
        sceneIndex,
        ply: p,
        notation: kifu[p - 1].notation,
        cameraPos: climaxPos,
        cameraLookAt: cam.lookAt,
        camSpeed: isClimax ? 1.7 : cam.speed,
        isClimaxMove: isClimax,
        evalScore: evals[p] ?? 0,
      });
    }
  });

  // 4. Scale durations so full match highlight runs ~60 seconds (1 minute)
  const targetMs = totalPlies <= 8 ? Math.max(14000, rawSteps.length * 2400) : 60000;
  const weights = rawSteps.map((st, idx) => {
    const isLast = idx === rawSteps.length - 1;
    if (isLast) return 2.8;
    if (st.isClimaxMove) return 2.2;
    if (st.ply === scenes[st.sceneIndex]?.startPly - 1) return 0.95;
    return 1.2;
  });
  const sumW = weights.reduce((a, b) => a + b, 0) || 1;

  let totalDurationMs = 0;
  const steps: HighlightStep[] = rawSteps.map((st, idx) => {
    const dur = Math.round(
      THREE_CLAMP((weights[idx] / sumW) * targetMs, 950, 4800),
    );
    totalDurationMs += dur;
    return {
      ...st,
      durationMs: dur,
    };
  });

  return { scenes, steps, totalDurationMs };
}

function THREE_CLAMP(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
