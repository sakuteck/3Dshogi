import {
  BoardPiece,
  GameState,
  HAND_PIECE_ORDER,
  HandCounts,
  HandPieceType,
  PieceType,
  ShogiMove,
  Side,
  SquareCoord,
} from './types';

export const PIECE_KANJI: Record<PieceType, { normal: string; promoted?: string }> = {
  OU: { normal: '玉将' },
  HI: { normal: '飛車', promoted: '龍王' },
  KA: { normal: '角行', promoted: '龍馬' },
  KI: { normal: '金将' },
  GI: { normal: '銀将', promoted: '成銀' },
  KE: { normal: '桂馬', promoted: '成桂' },
  KY: { normal: '香車', promoted: '成香' },
  FU: { normal: '歩兵', promoted: 'と金' },
};

export const PIECE_SHORT_KANJI: Record<PieceType, { normal: string; promoted?: string }> = {
  OU: { normal: '玉' },
  HI: { normal: '飛', promoted: '龍' },
  KA: { normal: '角', promoted: '馬' },
  KI: { normal: '金' },
  GI: { normal: '銀', promoted: '全' },
  KE: { normal: '桂', promoted: '圭' },
  KY: { normal: '香', promoted: '杏' },
  FU: { normal: '歩', promoted: 'と' },
};

const ZENKAKU_DIGITS = ['１', '２', '３', '４', '５', '６', '７', '８', '９'];
const KANJI_RANKS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];

export function oppositeSide(side: Side): Side {
  return side === 'sente' ? 'gote' : 'sente';
}

export function canPieceTypePromote(type: PieceType): boolean {
  return type !== 'KI' && type !== 'OU';
}

export function isPromotionZone(side: Side, r: number): boolean {
  return side === 'sente' ? r <= 2 : r >= 6;
}

export function mustPromote(side: Side, type: PieceType, toR: number): boolean {
  if (type === 'FU' || type === 'KY') {
    return side === 'sente' ? toR === 0 : toR === 8;
  }
  if (type === 'KE') {
    return side === 'sente' ? toR <= 1 : toR >= 7;
  }
  return false;
}

function emptyHandCounts(): HandCounts {
  return { FU: 0, KY: 0, KE: 0, GI: 0, KI: 0, KA: 0, HI: 0 };
}

function emptyHandIds(): Record<HandPieceType, string[]> {
  return { FU: [], KY: [], KE: [], GI: [], KI: [], KA: [], HI: [] };
}

export function createInitialGameState(): GameState {
  const board: (BoardPiece | null)[][] = Array.from({ length: 9 }, () =>
    Array<BoardPiece | null>(9).fill(null),
  );

  let idSeq = 1;
  const place = (r: number, c: number, side: Side, type: PieceType) => {
    board[r][c] = {
      id: `${type}-${idSeq++}`,
      side,
      type,
      promoted: false,
    };
  };

  // Gote back rank (row 0)
  const backOrder: PieceType[] = ['KY', 'KE', 'GI', 'KI', 'OU', 'KI', 'GI', 'KE', 'KY'];
  for (let c = 0; c < 9; c++) {
    place(0, c, 'gote', backOrder[c]);
    place(8, c, 'sente', backOrder[c]);
  }

  // Rooks and Bishops
  place(1, 1, 'gote', 'HI'); // 8二飛
  place(1, 7, 'gote', 'KA'); // 2二角
  place(7, 1, 'sente', 'KA'); // 8八角
  place(7, 7, 'sente', 'HI'); // 2八飛

  // Pawns
  for (let c = 0; c < 9; c++) {
    place(2, c, 'gote', 'FU');
    place(6, c, 'sente', 'FU');
  }

  const state: GameState = {
    board,
    hands: {
      sente: emptyHandCounts(),
      gote: emptyHandCounts(),
    },
    handPieceIds: {
      sente: emptyHandIds(),
      gote: emptyHandIds(),
    },
    turn: 'sente',
    ply: 0,
    status: 'playing',
    winner: null,
    inCheck: false,
    lastMove: null,
    kifu: [],
    positionCounts: {},
  };

  const sfenKey = getRepetitionKey(state);
  state.positionCounts[sfenKey] = 1;
  return state;
}

export function cloneGameState(state: GameState): GameState {
  return {
    board: state.board.map((row) => row.map((p) => (p ? { ...p } : null))),
    hands: {
      sente: { ...state.hands.sente },
      gote: { ...state.hands.gote },
    },
    handPieceIds: {
      sente: {
        FU: [...state.handPieceIds.sente.FU],
        KY: [...state.handPieceIds.sente.KY],
        KE: [...state.handPieceIds.sente.KE],
        GI: [...state.handPieceIds.sente.GI],
        KI: [...state.handPieceIds.sente.KI],
        KA: [...state.handPieceIds.sente.KA],
        HI: [...state.handPieceIds.sente.HI],
      },
      gote: {
        FU: [...state.handPieceIds.gote.FU],
        KY: [...state.handPieceIds.gote.KY],
        KE: [...state.handPieceIds.gote.KE],
        GI: [...state.handPieceIds.gote.GI],
        KI: [...state.handPieceIds.gote.KI],
        KA: [...state.handPieceIds.gote.KA],
        HI: [...state.handPieceIds.gote.HI],
      },
    },
    turn: state.turn,
    ply: state.ply,
    status: state.status,
    winner: state.winner,
    inCheck: state.inCheck,
    lastMove: state.lastMove
      ? {
          from: state.lastMove.from ? { ...state.lastMove.from } : undefined,
          to: { ...state.lastMove.to },
          dropType: state.lastMove.dropType,
          promoted: state.lastMove.promoted,
        }
      : null,
    kifu: state.kifu.map((entry) => ({
      ...entry,
      move: {
        from: entry.move.from ? { ...entry.move.from } : undefined,
        to: { ...entry.move.to },
        dropType: entry.move.dropType,
        promote: entry.move.promote,
      },
    })),
    positionCounts: { ...state.positionCounts },
  };
}

const SFEN_PIECE_CHAR: Record<PieceType, string> = {
  FU: 'P',
  KY: 'L',
  KE: 'N',
  GI: 'S',
  KI: 'G',
  KA: 'B',
  HI: 'R',
  OU: 'K',
};

export function gameStateToSfen(state: GameState, includePly = true): string {
  const rows: string[] = [];
  for (let r = 0; r < 9; r++) {
    let rowStr = '';
    let empty = 0;
    for (let c = 0; c < 9; c++) {
      const p = state.board[r][c];
      if (!p) {
        empty++;
      } else {
        if (empty > 0) {
          rowStr += String(empty);
          empty = 0;
        }
        let ch = SFEN_PIECE_CHAR[p.type];
        if (p.side === 'gote') ch = ch.toLowerCase();
        rowStr += p.promoted ? `+${ch}` : ch;
      }
    }
    if (empty > 0) rowStr += String(empty);
    rows.push(rowStr);
  }

  const turnChar = state.turn === 'sente' ? 'b' : 'w';
  let handStr = '';
  for (const side of ['sente', 'gote'] as const) {
    for (const type of HAND_PIECE_ORDER) {
      const count = state.hands[side][type];
      if (count > 0) {
        const ch = side === 'sente' ? SFEN_PIECE_CHAR[type] : SFEN_PIECE_CHAR[type].toLowerCase();
        handStr += count > 1 ? `${count}${ch}` : ch;
      }
    }
  }
  if (!handStr) handStr = '-';
  return includePly
    ? `${rows.join('/')} ${turnChar} ${handStr} ${state.ply + 1}`
    : `${rows.join('/')} ${turnChar} ${handStr}`;
}

export function getRepetitionKey(state: GameState): string {
  return gameStateToSfen(state, false);
}

const CHAR_TO_PIECE_TYPE: Record<string, PieceType> = {
  P: 'FU',
  L: 'KY',
  N: 'KE',
  S: 'GI',
  G: 'KI',
  B: 'KA',
  R: 'HI',
  K: 'OU',
};

export function createStateFromSfen(sfen: string): GameState {
  const parts = sfen.trim().split(/\s+/);
  const boardPart = parts[0];
  const turnPart = parts[1] || 'b';
  const handPart = parts[2] || '-';
  const plyPart = parseInt(parts[3] || '1', 10);

  const board: (BoardPiece | null)[][] = Array.from({ length: 9 }, () =>
    Array<BoardPiece | null>(9).fill(null),
  );

  let idSeq = 1;
  const rows = boardPart.split('/');
  for (let r = 0; r < 9; r++) {
    const rowStr = rows[r] || '';
    let c = 0;
    let promoted = false;
    for (let i = 0; i < rowStr.length; i++) {
      const ch = rowStr[i];
      if (ch === '+') {
        promoted = true;
        continue;
      }
      if (ch >= '1' && ch <= '9') {
        c += parseInt(ch, 10);
        promoted = false;
      } else {
        const upper = ch.toUpperCase();
        const type = CHAR_TO_PIECE_TYPE[upper];
        if (type && c < 9) {
          const side: Side = ch === upper ? 'sente' : 'gote';
          board[r][c] = {
            id: `${type}-${idSeq++}`,
            side,
            type,
            promoted,
          };
          c++;
        }
        promoted = false;
      }
    }
  }

  const hands = { sente: emptyHandCounts(), gote: emptyHandCounts() };
  const handPieceIds = { sente: emptyHandIds(), gote: emptyHandIds() };

  if (handPart !== '-') {
    let numStr = '';
    for (let i = 0; i < handPart.length; i++) {
      const ch = handPart[i];
      if (ch >= '0' && ch <= '9') {
        numStr += ch;
      } else {
        const count = numStr ? parseInt(numStr, 10) : 1;
        numStr = '';
        const upper = ch.toUpperCase();
        const type = CHAR_TO_PIECE_TYPE[upper] as HandPieceType | undefined;
        if (type) {
          const side: Side = ch === upper ? 'sente' : 'gote';
          hands[side][type] += count;
          for (let k = 0; k < count; k++) {
            handPieceIds[side][type].push(`${type}-${idSeq++}`);
          }
        }
      }
    }
  }

  const turn: Side = turnPart === 'w' ? 'gote' : 'sente';
  const state: GameState = {
    board,
    hands,
    handPieceIds,
    turn,
    ply: isNaN(plyPart) ? 0 : Math.max(0, plyPart - 1),
    status: 'playing',
    winner: null,
    inCheck: false,
    lastMove: null,
    kifu: [],
    positionCounts: {},
  };
  state.inCheck = isSideInCheck(state.board, turn);
  state.positionCounts[getRepetitionKey(state)] = 1;
  return state;
}

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < 9 && c >= 0 && c < 9;
}

const GOLD_STEPS_SENTE: [number, number][] = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, 0],
];

const SILVER_STEPS_SENTE: [number, number][] = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [1, -1],
  [1, 1],
];

const KING_STEPS: [number, number][] = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

const DIAG_DIRS: [number, number][] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

const ORTHO_DIRS: [number, number][] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

/** Returns raw destination squares a piece on (r, c) attacks/can step to (ignoring self-check) */
export function getPseudoDestinations(
  board: (BoardPiece | null)[][],
  r: number,
  c: number,
): SquareCoord[] {
  const piece = board[r][c];
  if (!piece) return [];

  const dir = piece.side === 'sente' ? 1 : -1;
  const targets: SquareCoord[] = [];

  const pushStep = (dr: number, dc: number) => {
    const nr = r + dr;
    const nc = c + dc;
    if (!inBounds(nr, nc)) return;
    const occ = board[nr][nc];
    if (!occ || occ.side !== piece.side) {
      targets.push({ r: nr, c: nc });
    }
  };

  const pushRay = (dr: number, dc: number) => {
    let nr = r + dr;
    let nc = c + dc;
    while (inBounds(nr, nc)) {
      const occ = board[nr][nc];
      if (!occ) {
        targets.push({ r: nr, c: nc });
      } else {
        if (occ.side !== piece.side) {
          targets.push({ r: nr, c: nc });
        }
        break;
      }
      nr += dr;
      nc += dc;
    }
  };

  if (piece.promoted) {
    if (piece.type === 'HI') {
      for (const [dr, dc] of ORTHO_DIRS) pushRay(dr, dc);
      for (const [dr, dc] of DIAG_DIRS) pushStep(dr, dc);
      return targets;
    }
    if (piece.type === 'KA') {
      for (const [dr, dc] of DIAG_DIRS) pushRay(dr, dc);
      for (const [dr, dc] of ORTHO_DIRS) pushStep(dr, dc);
      return targets;
    }
    // Promoted FU, KY, KE, GI move like Gold
    for (const [dr, dc] of GOLD_STEPS_SENTE) pushStep(dr * dir, dc);
    return targets;
  }

  switch (piece.type) {
    case 'FU':
      pushStep(-1 * dir, 0);
      break;
    case 'KY':
      pushRay(-1 * dir, 0);
      break;
    case 'KE':
      pushStep(-2 * dir, -1);
      pushStep(-2 * dir, 1);
      break;
    case 'GI':
      for (const [dr, dc] of SILVER_STEPS_SENTE) pushStep(dr * dir, dc);
      break;
    case 'KI':
      for (const [dr, dc] of GOLD_STEPS_SENTE) pushStep(dr * dir, dc);
      break;
    case 'KA':
      for (const [dr, dc] of DIAG_DIRS) pushRay(dr, dc);
      break;
    case 'HI':
      for (const [dr, dc] of ORTHO_DIRS) pushRay(dr, dc);
      break;
    case 'OU':
      for (const [dr, dc] of KING_STEPS) pushStep(dr, dc);
      break;
  }

  return targets;
}

export function findKing(board: (BoardPiece | null)[][], side: Side): SquareCoord | null {
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const p = board[r][c];
      if (p && p.side === side && p.type === 'OU') {
        return { r, c };
      }
    }
  }
  return null;
}

export function isSquareAttackedBy(
  board: (BoardPiece | null)[][],
  targetR: number,
  targetC: number,
  attackerSide: Side,
): boolean {
  const defenderDir = attackerSide === 'sente' ? -1 : 1; // Looking backwards from target to attacker

  // Check Pawn, Knight, Silver, Gold, King by reverse offsets
  // If attacker is sente (moves -r), attacker sits at targetR + 1 for FU
  const pawnR = targetR - defenderDir;
  if (inBounds(pawnR, targetC)) {
    const p = board[pawnR][targetC];
    if (p && p.side === attackerSide && p.type === 'FU' && !p.promoted) return true;
  }

  // Knight
  const knightR = targetR - 2 * defenderDir;
  if (inBounds(knightR, targetC - 1)) {
    const p = board[knightR][targetC - 1];
    if (p && p.side === attackerSide && p.type === 'KE' && !p.promoted) return true;
  }
  if (inBounds(knightR, targetC + 1)) {
    const p = board[knightR][targetC + 1];
    if (p && p.side === attackerSide && p.type === 'KE' && !p.promoted) return true;
  }

  // King + promoted Bishop/Rook adjacent + Gold + Silver
  for (const [dr, dc] of KING_STEPS) {
    const sr = targetR + dr;
    const sc = targetC + dc;
    if (!inBounds(sr, sc)) continue;
    const p = board[sr][sc];
    if (!p || p.side !== attackerSide) continue;
    if (p.type === 'OU') return true;
    if (p.promoted && (p.type === 'HI' || p.type === 'KA')) return true;

    // Relative step from (sr, sc) to (targetR, targetC) in attacker's frame:
    const attDr = attackerSide === 'sente' ? -dr : dr; // because target - source = (-dr, -dc), and sente forward is -1
    if (p.type === 'KI' || (p.promoted && p.type !== 'HI' && p.type !== 'KA')) {
      // Gold attacks: (-1,-1),(-1,0),(-1,1),(0,-1),(0,1),(1,0) in attacker frame
      if (attDr === -1 || attDr === 0 || (attDr === 1 && dc === 0)) return true;
    } else if (p.type === 'GI') {
      if (attDr === -1 || (attDr === 1 && dc !== 0)) return true;
    }
  }

  // Orthogonal rays (HI, +HI, and Lance in attacker's forward direction)
  for (const [dr, dc] of ORTHO_DIRS) {
    let nr = targetR + dr;
    let nc = targetC + dc;
    while (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p) {
        if (p.side === attackerSide) {
          if (p.type === 'HI') return true;
          // Lance: if attacker is sente (moves -1 row), attacker must be below target (dr === 1, dc === 0)
          if (p.type === 'KY' && !p.promoted && dc === 0) {
            if (attackerSide === 'sente' && dr === 1) return true;
            if (attackerSide === 'gote' && dr === -1) return true;
          }
        }
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  // Diagonal rays (KA, +KA)
  for (const [dr, dc] of DIAG_DIRS) {
    let nr = targetR + dr;
    let nc = targetC + dc;
    while (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p) {
        if (p.side === attackerSide && p.type === 'KA') return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  return false;
}

export function isSideInCheck(board: (BoardPiece | null)[][], side: Side): boolean {
  const king = findKing(board, side);
  if (!king) return false;
  return isSquareAttackedBy(board, king.r, king.c, oppositeSide(side));
}

function testMoveLeavesKingSafe(
  board: (BoardPiece | null)[][],
  side: Side,
  move: ShogiMove,
): boolean {
  // Fast in-place mutate and restore
  if (move.dropType) {
    const prev = board[move.to.r][move.to.c];
    board[move.to.r][move.to.c] = {
      id: 'tmp',
      side,
      type: move.dropType,
      promoted: false,
    };
    const inCheck = isSideInCheck(board, side);
    board[move.to.r][move.to.c] = prev;
    return !inCheck;
  }

  if (!move.from) return false;
  const moving = board[move.from.r][move.from.c];
  const captured = board[move.to.r][move.to.c];
  board[move.to.r][move.to.c] = moving;
  board[move.from.r][move.from.c] = null;
  const inCheck = isSideInCheck(board, side);
  board[move.from.r][move.from.c] = moving;
  board[move.to.r][move.to.c] = captured;
  return !inCheck;
}

function hasPawnOnFile(board: (BoardPiece | null)[][], side: Side, c: number): boolean {
  for (let r = 0; r < 9; r++) {
    const p = board[r][c];
    if (p && p.side === side && p.type === 'FU' && !p.promoted) {
      return true;
    }
  }
  return false;
}

function generateLegalMovesForSideIgnoringUchifuzume(
  state: GameState,
  side: Side,
): ShogiMove[] {
  const moves: ShogiMove[] = [];
  const board = state.board;

  // Board piece moves
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const p = board[r][c];
      if (!p || p.side !== side) continue;
      const dests = getPseudoDestinations(board, r, c);
      for (const to of dests) {
        const baseMove: ShogiMove = { from: { r, c }, to };
        if (!testMoveLeavesKingSafe(board, side, baseMove)) continue;

        const canPromote =
          !p.promoted &&
          canPieceTypePromote(p.type) &&
          (isPromotionZone(side, r) || isPromotionZone(side, to.r));

        if (canPromote) {
          if (mustPromote(side, p.type, to.r)) {
            moves.push({ from: { r, c }, to, promote: true });
          } else {
            moves.push({ from: { r, c }, to, promote: true });
            moves.push({ from: { r, c }, to, promote: false });
          }
        } else {
          moves.push({ from: { r, c }, to, promote: false });
        }
      }
    }
  }

  // Drops
  const hand = state.hands[side];
  for (const dropType of HAND_PIECE_ORDER) {
    if (hand[dropType] <= 0) continue;
    for (let c = 0; c < 9; c++) {
      if (dropType === 'FU' && hasPawnOnFile(board, side, c)) continue; // 二歩 (Nifu)
      for (let r = 0; r < 9; r++) {
        if (board[r][c] !== null) continue;
        if (mustPromote(side, dropType, r)) continue; // Dead piece drop ban
        const dropMove: ShogiMove = { to: { r, c }, dropType };
        if (testMoveLeavesKingSafe(board, side, dropMove)) {
          moves.push(dropMove);
        }
      }
    }
  }

  return moves;
}

/** Checks if a pawn drop at `move.to` delivers immediate checkmate (打ち歩詰め) */
function isUchifuzume(state: GameState, side: Side, move: ShogiMove): boolean {
  if (move.dropType !== 'FU') return false;
  const opp = oppositeSide(side);
  const oppKing = findKing(state.board, opp);
  if (!oppKing) return false;

  // Pawn drop can only check if dropped directly in front of opponent's King
  const expectedPawnR = opp === 'sente' ? oppKing.r - 1 : oppKing.r + 1;
  if (move.to.r !== expectedPawnR || move.to.c !== oppKing.c) return false;

  // Temporarily place pawn and check if opponent has ANY legal response
  const nextBoard = state.board.map((row) => row.map((p) => (p ? { ...p } : null)));
  nextBoard[move.to.r][move.to.c] = {
    id: 'tmp-fu',
    side,
    type: 'FU',
    promoted: false,
  };

  const tempState: GameState = {
    ...state,
    board: nextBoard,
    turn: opp,
  };

  const oppMoves = generateLegalMovesForSideIgnoringUchifuzume(tempState, opp);
  return oppMoves.length === 0;
}

export function getLegalMoves(state: GameState): ShogiMove[] {
  if (state.status !== 'playing') return [];
  const rawMoves = generateLegalMovesForSideIgnoringUchifuzume(state, state.turn);
  return rawMoves.filter((m) => !isUchifuzume(state, state.turn, m));
}

export function getLegalMovesForSquare(state: GameState, r: number, c: number): ShogiMove[] {
  const p = state.board[r][c];
  if (!p || p.side !== state.turn || state.status !== 'playing') return [];
  return getLegalMoves(state).filter(
    (m) => m.from && m.from.r === r && m.from.c === c,
  );
}

export function getLegalDropsForPiece(state: GameState, dropType: HandPieceType): ShogiMove[] {
  if (state.status !== 'playing' || state.hands[state.turn][dropType] <= 0) return [];
  return getLegalMoves(state).filter((m) => m.dropType === dropType);
}

export function isMoveLegal(state: GameState, move: ShogiMove): boolean {
  return getLegalMoves(state).some(
    (m) =>
      m.to.r === move.to.r &&
      m.to.c === move.to.c &&
      Boolean(m.promote) === Boolean(move.promote) &&
      m.dropType === move.dropType &&
      m.from?.r === move.from?.r &&
      m.from?.c === move.from?.c,
  );
}

export function formatJapaneseMove(
  stateBefore: GameState,
  move: ShogiMove,
  allLegalMoves?: ShogiMove[],
): string {
  const sideMark = stateBefore.turn === 'sente' ? '▲' : '△';
  const isSameSquare =
    stateBefore.lastMove &&
    stateBefore.lastMove.to.r === move.to.r &&
    stateBefore.lastMove.to.c === move.to.c;

  const coordStr = isSameSquare
    ? '同　'
    : `${ZENKAKU_DIGITS[8 - move.to.c]}${KANJI_RANKS[move.to.r]}`;

  if (move.dropType) {
    const name = PIECE_SHORT_KANJI[move.dropType].normal;
    // Check if another piece of same unpromoted type can move to `to` on the board; if so, append 打
    const boardCanReach = (allLegalMoves || getLegalMoves(stateBefore)).some(
      (m) =>
        m.from &&
        m.to.r === move.to.r &&
        m.to.c === move.to.c &&
        stateBefore.board[m.from.r][m.from.c]?.type === move.dropType &&
        !stateBefore.board[m.from.r][m.from.c]?.promoted,
    );
    return `${sideMark}${coordStr}${name}${boardCanReach ? '打' : '打'}`;
  }

  if (!move.from) return `${sideMark}${coordStr}`;
  const piece = stateBefore.board[move.from.r][move.from.c]!;
  const baseKanji = piece.promoted
    ? PIECE_SHORT_KANJI[piece.type].promoted || PIECE_SHORT_KANJI[piece.type].normal
    : PIECE_SHORT_KANJI[piece.type].normal;

  // Disambiguation if multiple identical pieces can reach `to`
  const legal = allLegalMoves || getLegalMoves(stateBefore);
  const rivals = legal.filter(
    (m) =>
      m.from &&
      (m.from.r !== move.from!.r || m.from.c !== move.from!.c) &&
      m.to.r === move.to.r &&
      m.to.c === move.to.c &&
      Boolean(m.promote) === Boolean(move.promote) &&
      stateBefore.board[m.from.r][m.from.c]?.type === piece.type &&
      stateBefore.board[m.from.r][m.from.c]?.promoted === piece.promoted,
  );

  let disambig = '';
  if (rivals.length > 0) {
    const dir = stateBefore.turn === 'sente' ? 1 : -1;
    const dr = (move.to.r - move.from.r) * dir; // negative = moved forward
    const dc = (move.to.c - move.from.c) * dir; // positive = moved right from sente view? Wait: sente c increases rightward, so source on right has larger c -> dc < 0
    const vertTag = dr < 0 ? '上' : dr > 0 ? '引' : '寄';
    const horizTag = dc === 0 ? (piece.type === 'HI' || piece.type === 'KA' ? '' : '直') : dc < 0 ? '右' : '左';

    const sameHoriz = rivals.some((m) => {
      const rDc = (move.to.c - m.from!.c) * dir;
      return (rDc === 0 ? '直' : rDc < 0 ? '右' : '左') === horizTag;
    });
    const sameVert = rivals.some((m) => {
      const rDr = (move.to.r - m.from!.r) * dir;
      return (rDr < 0 ? '上' : rDr > 0 ? '引' : '寄') === vertTag;
    });

    if (!sameHoriz && horizTag) disambig = horizTag;
    else if (!sameVert) disambig = vertTag;
    else disambig = `${horizTag}${vertTag}`;
  }

  let promoStr = '';
  if (
    !piece.promoted &&
    canPieceTypePromote(piece.type) &&
    (isPromotionZone(stateBefore.turn, move.from.r) ||
      isPromotionZone(stateBefore.turn, move.to.r))
  ) {
    promoStr = move.promote ? '成' : '不成';
  }

  return `${sideMark}${coordStr}${baseKanji}${disambig}${promoStr}`;
}

export function applyShogiMove(state: GameState, move: ShogiMove): GameState {
  const legal = getLegalMoves(state);
  const matched = legal.find(
    (m) =>
      m.to.r === move.to.r &&
      m.to.c === move.to.c &&
      Boolean(m.promote) === Boolean(move.promote) &&
      m.dropType === move.dropType &&
      m.from?.r === move.from?.r &&
      m.from?.c === move.from?.c,
  );
  if (!matched) {
    throw new Error('Illegal Shogi move attempted');
  }

  const notation = formatJapaneseMove(state, matched, legal);
  const next = cloneGameState(state);
  const side = next.turn;
  const opp = oppositeSide(side);
  let capturedType: HandPieceType | undefined;

  if (matched.dropType) {
    next.hands[side][matched.dropType] -= 1;
    const droppedId =
      next.handPieceIds[side][matched.dropType].pop() ||
      `${matched.dropType}-drop-${next.ply}`;
    next.board[matched.to.r][matched.to.c] = {
      id: droppedId,
      side,
      type: matched.dropType,
      promoted: false,
    };
    next.lastMove = {
      to: { ...matched.to },
      dropType: matched.dropType,
    };
  } else if (matched.from) {
    const moving = next.board[matched.from.r][matched.from.c]!;
    const target = next.board[matched.to.r][matched.to.c];

    if (target && target.type !== 'OU') {
      const capType = target.type as HandPieceType;
      capturedType = capType;
      next.hands[side][capType] += 1;
      next.handPieceIds[side][capType].push(target.id);
    }

    next.board[matched.from.r][matched.from.c] = null;
    next.board[matched.to.r][matched.to.c] = {
      id: moving.id,
      side,
      type: moving.type,
      promoted: moving.promoted || Boolean(matched.promote),
    };
    next.lastMove = {
      from: { ...matched.from },
      to: { ...matched.to },
      promoted: Boolean(matched.promote),
    };
  }

  next.turn = opp;
  next.ply += 1;
  next.inCheck = isSideInCheck(next.board, opp);

  const sfenFull = gameStateToSfen(next, true);
  next.kifu.push({
    ply: next.ply,
    side,
    move: matched,
    notation,
    sfen: sfenFull,
    capturedType,
  });

  // Check repetition (千日手)
  const repKey = getRepetitionKey(next);
  next.positionCounts[repKey] = (next.positionCounts[repKey] || 0) + 1;
  if (next.positionCounts[repKey] >= 4) {
    next.status = 'repetition';
    next.winner = null;
    return next;
  }

  // Check checkmate / stalemate
  const oppMoves = getLegalMoves(next);
  if (oppMoves.length === 0) {
    next.status = 'checkmate';
    next.winner = side;
  }

  return next;
}

export function resignGame(state: GameState, resigningSide: Side): GameState {
  if (state.status !== 'playing') return state;
  const next = cloneGameState(state);
  next.status = 'resigned';
  next.winner = oppositeSide(resigningSide);
  return next;
}

export const INITIAL_SFEN = 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1';

export interface ClassicKifuPreset {
  id: string;
  title: string;
  subtitle: string;
  moves: ShogiMove[];
}

/** Curated famous opening & tactical presets so Review Mode can also inspect classic sequences immediately */
export const CLASSIC_KIFU_PRESETS: ClassicKifuPreset[] = [
  {
    id: 'kakugawari-kaku-uchi',
    title: '相掛かり〜横歩取り序盤 — 定跡入門',
    subtitle: '居飛車の飛車先交換から中盤戦への実戦進行',
    moves: [
      { from: { r: 6, c: 2 }, to: { r: 5, c: 2 } }, // ▲7六歩
      { from: { r: 2, c: 6 }, to: { r: 3, c: 6 } }, // △3四歩
      { from: { r: 6, c: 7 }, to: { r: 5, c: 7 } }, // ▲2六歩
      { from: { r: 2, c: 1 }, to: { r: 3, c: 1 } }, // △8四歩
      { from: { r: 5, c: 7 }, to: { r: 4, c: 7 } }, // ▲2五歩
      { from: { r: 3, c: 1 }, to: { r: 4, c: 1 } }, // △8五歩
      { from: { r: 8, c: 3 }, to: { r: 7, c: 2 } }, // ▲7八金
      { from: { r: 0, c: 5 }, to: { r: 1, c: 6 } }, // △3二金
      { from: { r: 4, c: 7 }, to: { r: 3, c: 7 } }, // ▲2四歩
      { from: { r: 2, c: 7 }, to: { r: 3, c: 7 } }, // △同歩
      { from: { r: 7, c: 7 }, to: { r: 3, c: 7 } }, // ▲同飛
    ],
  },
  {
    id: 'shikenbisha-minogakoi',
    title: '四間飛車 対 居飛車急戦',
    subtitle: '振り飛車の美濃囲い完成から中央の攻防へ',
    moves: [
      { from: { r: 6, c: 2 }, to: { r: 5, c: 2 } }, // ▲7六歩
      { from: { r: 2, c: 6 }, to: { r: 3, c: 6 } }, // △3四歩
      { from: { r: 6, c: 3 }, to: { r: 5, c: 3 } }, // ▲6六歩
      { from: { r: 2, c: 1 }, to: { r: 3, c: 1 } }, // △8四歩
      { from: { r: 7, c: 7 }, to: { r: 7, c: 3 } }, // ▲6八飛
      { from: { r: 3, c: 1 }, to: { r: 4, c: 1 } }, // △8五歩
      { from: { r: 7, c: 1 }, to: { r: 6, c: 2 } }, // ▲7七角
      { from: { r: 0, c: 4 }, to: { r: 1, c: 5 } }, // △6二玉
      { from: { r: 8, c: 4 }, to: { r: 7, c: 5 } }, // ▲4八玉
      { from: { r: 1, c: 5 }, to: { r: 1, c: 6 } }, // △7二玉
      { from: { r: 7, c: 5 }, to: { r: 7, c: 6 } }, // ▲3八玉
      { from: { r: 0, c: 2 }, to: { r: 1, c: 2 } }, // △3二玉? no wait 7二銀 is 0,2->1,2
      { from: { r: 7, c: 6 }, to: { r: 7, c: 7 } }, // ▲2八玉
      { from: { r: 2, c: 5 }, to: { r: 3, c: 5 } }, // △5四歩
    ].filter(Boolean),
  },
];

export function buildStateFromMoves(moves: ShogiMove[]): GameState {
  let state = createInitialGameState();
  for (const m of moves) {
    if (!isMoveLegal(state, m)) break;
    state = applyShogiMove(state, m);
  }
  return state;
}

export function replayStateAtPly(kifu: GameState['kifu'], targetPly: number): GameState {
  let state = createInitialGameState();
  const limit = Math.min(targetPly, kifu.length);
  for (let i = 0; i < limit; i++) {
    state = applyShogiMove(state, kifu[i].move);
  }
  return state;
}
