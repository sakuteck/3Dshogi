import {
  AiDifficulty,
  AnalysisResult,
  GameState,
  HandPieceType,
  PieceType,
  ShogiMove,
  Side,
} from './types';
import {
  formatJapaneseMove,
  gameStateToSfen,
  getLegalMoves,
  isMoveLegal,
} from './rules';

// Internal piece encoding:
// 0 = empty
// 1..8 = Sente: FU, KY, KE, GI, KI, KA, HI, OU
// 9..15 = Sente Promoted: +FU(9), +KY(10), +KE(11), +GI(12), +KA(14), +HI(15)
// Negative = Gote

const P_FU = 1;
const P_KY = 2;
const P_KE = 3;
const P_GI = 4;
const P_KI = 5;
const P_KA = 6;
const P_HI = 7;
const P_OU = 8;
const P_TO = 9;
const P_NY = 10;
const P_NK = 11;
const P_NG = 12;
const P_UM = 14;
const P_RY = 15;

const TYPE_TO_CODE: Record<PieceType, number> = {
  FU: P_FU,
  KY: P_KY,
  KE: P_KE,
  GI: P_GI,
  KI: P_KI,
  KA: P_KA,
  HI: P_HI,
  OU: P_OU,
};

const CODE_TO_TYPE: Record<number, PieceType> = {
  1: 'FU',
  2: 'KY',
  3: 'KE',
  4: 'GI',
  5: 'KI',
  6: 'KA',
  7: 'HI',
  8: 'OU',
  9: 'FU',
  10: 'KY',
  11: 'KE',
  12: 'GI',
  14: 'KA',
  15: 'HI',
};

const BOARD_VAL = new Int32Array([
  0,
  100, // FU
  340, // KY
  410, // KE
  560, // GI
  630, // KI
  960, // KA
  1120, // HI
  15000, // OU
  540, // +FU
  520, // +KY
  530, // +KE
  580, // +GI
  0,
  1280, // +KA
  1480, // +HI
]);

const HAND_VAL = new Int32Array([
  0,
  118, // FU
  385, // KY
  460, // KE
  620, // GI
  690, // KI
  1060, // KA
  1230, // HI
]);

// Zobrist hashing with 2x32-bit unsigned ints (fast, zero BigInt GC)
const ZOBRIST_SEED_1 = new Uint32Array(81 * 32);
const ZOBRIST_SEED_2 = new Uint32Array(81 * 32);
const ZOBRIST_HAND_1 = new Uint32Array(2 * 8 * 20);
const ZOBRIST_HAND_2 = new Uint32Array(2 * 8 * 20);
const ZOBRIST_TURN_1 = 0x9e3779b9;
const ZOBRIST_TURN_2 = 0x85ebca6b;

(() => {
  let x = 0x12345678;
  let y = 0x9abcdef0;
  const nextRand = () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    y = (y * 1664525 + 1013904223) >>> 0;
    return (x ^ y) >>> 0;
  };
  for (let i = 0; i < ZOBRIST_SEED_1.length; i++) {
    ZOBRIST_SEED_1[i] = nextRand();
    ZOBRIST_SEED_2[i] = nextRand();
  }
  for (let i = 0; i < ZOBRIST_HAND_1.length; i++) {
    ZOBRIST_HAND_1[i] = nextRand();
    ZOBRIST_HAND_2[i] = nextRand();
  }
})();

function pieceZobristIndex(p: number): number {
  return p > 0 ? p : 16 + -p;
}

// Transposition Table (2^19 = 524,288 entries)
const TT_SIZE = 1 << 19;
const TT_MASK = TT_SIZE - 1;
const TT_EXACT = 1;
const TT_LOWER = 2;
const TT_UPPER = 3;

const ttHash1 = new Uint32Array(TT_SIZE);
const ttHash2 = new Uint32Array(TT_SIZE);
const ttDepth = new Int8Array(TT_SIZE);
const ttFlag = new Uint8Array(TT_SIZE);
const ttScore = new Int32Array(TT_SIZE);
const ttMove = new Int32Array(TT_SIZE);

function clearTT() {
  ttFlag.fill(0);
}

// Fast Internal Board Representation
class FastBoard {
  sq = new Int8Array(81);
  handS = new Int8Array(8); // indices 1..7
  handG = new Int8Array(8);
  turn: 1 | -1 = 1; // 1 = sente, -1 = gote
  h1 = 0;
  h2 = 0;
  kingS = -1;
  kingG = -1;

  loadFromGameState(state: GameState) {
    this.sq.fill(0);
    this.handS.fill(0);
    this.handG.fill(0);
    this.turn = state.turn === 'sente' ? 1 : -1;
    this.kingS = -1;
    this.kingG = -1;

    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const p = state.board[r][c];
        if (!p) continue;
        let code = TYPE_TO_CODE[p.type];
        if (p.promoted) code += 8;
        const signed = p.side === 'sente' ? code : -code;
        const idx = r * 9 + c;
        this.sq[idx] = signed;
        if (code === P_OU) {
          if (p.side === 'sente') this.kingS = idx;
          else this.kingG = idx;
        }
      }
    }

    const types: HandPieceType[] = ['FU', 'KY', 'KE', 'GI', 'KI', 'KA', 'HI'];
    for (const t of types) {
      const code = TYPE_TO_CODE[t];
      this.handS[code] = state.hands.sente[t];
      this.handG[code] = state.hands.gote[t];
    }
    this.recomputeHash();
  }

  recomputeHash() {
    let h1 = 0;
    let h2 = 0;
    for (let i = 0; i < 81; i++) {
      const p = this.sq[i];
      if (p !== 0) {
        const z = i * 32 + pieceZobristIndex(p);
        h1 ^= ZOBRIST_SEED_1[z];
        h2 ^= ZOBRIST_SEED_2[z];
      }
    }
    for (let t = 1; t <= 7; t++) {
      const cs = Math.min(19, this.handS[t]);
      if (cs > 0) {
        const z = t * 20 + cs;
        h1 ^= ZOBRIST_HAND_1[z];
        h2 ^= ZOBRIST_HAND_2[z];
      }
      const cg = Math.min(19, this.handG[t]);
      if (cg > 0) {
        const z = 160 + t * 20 + cg;
        h1 ^= ZOBRIST_HAND_1[z];
        h2 ^= ZOBRIST_HAND_2[z];
      }
    }
    if (this.turn === -1) {
      h1 ^= ZOBRIST_TURN_1;
      h2 ^= ZOBRIST_TURN_2;
    }
    this.h1 = h1 >>> 0;
    this.h2 = h2 >>> 0;
  }
}

// Move bit-packing:
// bits 0..6: fromIdx (0..80, or 127 for drop)
// bits 7..13: toIdx (0..80)
// bit 14: promote (1)
// bits 15..18: dropType (1..7)
// bits 19..23: capturedAbs (0..15)
// bits 24..28: movedAbs (1..15)
function packBoardMove(
  from: number,
  to: number,
  promote: boolean,
  capturedAbs: number,
  movedAbs: number,
): number {
  return (
    from |
    (to << 7) |
    (promote ? 1 << 14 : 0) |
    (capturedAbs << 19) |
    (movedAbs << 24)
  );
}

function packDropMove(to: number, dropType: number): number {
  return 127 | (to << 7) | (dropType << 15);
}

function unpackMove(m: number): ShogiMove {
  const from = m & 0x7f;
  const to = (m >>> 7) & 0x7f;
  const toR = (to / 9) | 0;
  const toC = to % 9;
  if (from === 127) {
    const dropType = (m >>> 15) & 0xf;
    return {
      to: { r: toR, c: toC },
      dropType: CODE_TO_TYPE[dropType] as HandPieceType,
    };
  }
  const promote = ((m >>> 14) & 1) === 1;
  return {
    from: { r: (from / 9) | 0, c: from % 9 },
    to: { r: toR, c: toC },
    promote,
  };
}

// Undo record
interface UndoInfo {
  move: number;
  prevPiece: number;
  prevKingS: number;
  prevKingG: number;
  h1: number;
  h2: number;
}

function makeFastMove(b: FastBoard, m: number): UndoInfo {
  const from = m & 0x7f;
  const to = (m >>> 7) & 0x7f;
  const undo: UndoInfo = {
    move: m,
    prevPiece: b.sq[to],
    prevKingS: b.kingS,
    prevKingG: b.kingG,
    h1: b.h1,
    h2: b.h2,
  };

  let h1 = b.h1 ^ ZOBRIST_TURN_1;
  let h2 = b.h2 ^ ZOBRIST_TURN_2;
  const side = b.turn;

  if (from === 127) {
    const dropType = (m >>> 15) & 0xf;
    const hand = side === 1 ? b.handS : b.handG;
    const baseOff = side === 1 ? 0 : 160;
    const oldCnt = Math.min(19, hand[dropType]);
    if (oldCnt > 0) {
      h1 ^= ZOBRIST_HAND_1[baseOff + dropType * 20 + oldCnt];
      h2 ^= ZOBRIST_HAND_2[baseOff + dropType * 20 + oldCnt];
    }
    hand[dropType] -= 1;
    const newCnt = Math.min(19, hand[dropType]);
    if (newCnt > 0) {
      h1 ^= ZOBRIST_HAND_1[baseOff + dropType * 20 + newCnt];
      h2 ^= ZOBRIST_HAND_2[baseOff + dropType * 20 + newCnt];
    }
    const placed = side * dropType;
    b.sq[to] = placed;
    const z = to * 32 + pieceZobristIndex(placed);
    h1 ^= ZOBRIST_SEED_1[z];
    h2 ^= ZOBRIST_SEED_2[z];
  } else {
    const moving = b.sq[from];
    const target = b.sq[to];
    const promote = ((m >>> 14) & 1) === 1;

    // Remove moving from `from`
    const zFrom = from * 32 + pieceZobristIndex(moving);
    h1 ^= ZOBRIST_SEED_1[zFrom];
    h2 ^= ZOBRIST_SEED_2[zFrom];
    b.sq[from] = 0;

    // If capture
    if (target !== 0) {
      const zCap = to * 32 + pieceZobristIndex(target);
      h1 ^= ZOBRIST_SEED_1[zCap];
      h2 ^= ZOBRIST_SEED_2[zCap];

      let capBase = Math.abs(target);
      if (capBase > 8) capBase -= 8;
      if (capBase !== P_OU) {
        const hand = side === 1 ? b.handS : b.handG;
        const baseOff = side === 1 ? 0 : 160;
        const oldCnt = Math.min(19, hand[capBase]);
        if (oldCnt > 0) {
          h1 ^= ZOBRIST_HAND_1[baseOff + capBase * 20 + oldCnt];
          h2 ^= ZOBRIST_HAND_2[baseOff + capBase * 20 + oldCnt];
        }
        hand[capBase] += 1;
        const newCnt = Math.min(19, hand[capBase]);
        if (newCnt > 0) {
          h1 ^= ZOBRIST_HAND_1[baseOff + capBase * 20 + newCnt];
          h2 ^= ZOBRIST_HAND_2[baseOff + capBase * 20 + newCnt];
        }
      } else {
        if (target > 0) b.kingS = -1;
        else b.kingG = -1;
      }
    }

    const placed = promote ? moving + side * 8 : moving;
    b.sq[to] = placed;
    const zTo = to * 32 + pieceZobristIndex(placed);
    h1 ^= ZOBRIST_SEED_1[zTo];
    h2 ^= ZOBRIST_SEED_2[zTo];

    if (Math.abs(placed) === P_OU) {
      if (side === 1) b.kingS = to;
      else b.kingG = to;
    }
  }

  b.turn = side === 1 ? -1 : 1;
  b.h1 = h1 >>> 0;
  b.h2 = h2 >>> 0;
  return undo;
}

function unmakeFastMove(b: FastBoard, undo: UndoInfo) {
  const m = undo.move;
  const from = m & 0x7f;
  const to = (m >>> 7) & 0x7f;
  b.turn = b.turn === 1 ? -1 : 1;
  const side = b.turn;

  if (from === 127) {
    const dropType = (m >>> 15) & 0xf;
    b.sq[to] = 0;
    if (side === 1) b.handS[dropType] += 1;
    else b.handG[dropType] += 1;
  } else {
    const placed = b.sq[to];
    const promote = ((m >>> 14) & 1) === 1;
    b.sq[from] = promote ? placed - side * 8 : placed;
    b.sq[to] = undo.prevPiece;

    if (undo.prevPiece !== 0) {
      let capBase = Math.abs(undo.prevPiece);
      if (capBase > 8) capBase -= 8;
      if (capBase !== P_OU) {
        if (side === 1) b.handS[capBase] -= 1;
        else b.handG[capBase] -= 1;
      }
    }
  }

  b.kingS = undo.prevKingS;
  b.kingG = undo.prevKingG;
  b.h1 = undo.h1;
  b.h2 = undo.h2;
}

const KING_DR = [-1, -1, -1, 0, 0, 1, 1, 1];
const KING_DC = [-1, 0, 1, -1, 1, -1, 0, 1];
const ORTHO_DR = [-1, 1, 0, 0];
const ORTHO_DC = [0, 0, -1, 1];
const DIAG_DR = [-1, -1, 1, 1];
const DIAG_DC = [-1, 1, -1, 1];

function isAttacked(b: FastBoard, sqIdx: number, attackerSide: 1 | -1): boolean {
  const r = (sqIdx / 9) | 0;
  const c = sqIdx % 9;
  const sq = b.sq;
  const defDir = attackerSide === 1 ? -1 : 1; // direction attacker moves

  // Pawn
  const pr = r - defDir;
  if (pr >= 0 && pr < 9) {
    if (sq[pr * 9 + c] === attackerSide * P_FU) return true;
  }

  // Knight
  const kr = r - 2 * defDir;
  if (kr >= 0 && kr < 9) {
    if (c - 1 >= 0 && sq[kr * 9 + c - 1] === attackerSide * P_KE) return true;
    if (c + 1 < 9 && sq[kr * 9 + c + 1] === attackerSide * P_KE) return true;
  }

  // Adjacent steps: OU, +HI, +KA, KI/+FU/+KY/+KE/+GI, GI
  for (let i = 0; i < 8; i++) {
    const dr = KING_DR[i];
    const dc = KING_DC[i];
    const sr = r + dr;
    const sc = c + dc;
    if (sr < 0 || sr >= 9 || sc < 0 || sc >= 9) continue;
    const p = sq[sr * 9 + sc];
    if (p === 0 || (p > 0 ? 1 : -1) !== attackerSide) continue;
    const ap = Math.abs(p);
    if (ap === P_OU || ap === P_UM || ap === P_RY) return true;
    const attDr = attackerSide === 1 ? -dr : dr;
    if (ap === P_KI || (ap >= P_TO && ap <= P_NG)) {
      if (attDr === -1 || attDr === 0 || (attDr === 1 && dc === 0)) return true;
    } else if (ap === P_GI) {
      if (attDr === -1 || (attDr === 1 && dc !== 0)) return true;
    }
  }

  // Orthogonal rays (HI, +HI, KY)
  for (let d = 0; d < 4; d++) {
    const dr = ORTHO_DR[d];
    const dc = ORTHO_DC[d];
    let nr = r + dr;
    let nc = c + dc;
    while (nr >= 0 && nr < 9 && nc >= 0 && nc < 9) {
      const p = sq[nr * 9 + nc];
      if (p !== 0) {
        if ((p > 0 ? 1 : -1) === attackerSide) {
          const ap = Math.abs(p);
          if (ap === P_HI || ap === P_RY) return true;
          if (ap === P_KY && dc === 0) {
            if (attackerSide === 1 && dr === 1) return true;
            if (attackerSide === -1 && dr === -1) return true;
          }
        }
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  // Diagonal rays (KA, +KA)
  for (let d = 0; d < 4; d++) {
    const dr = DIAG_DR[d];
    const dc = DIAG_DC[d];
    let nr = r + dr;
    let nc = c + dc;
    while (nr >= 0 && nr < 9 && nc >= 0 && nc < 9) {
      const p = sq[nr * 9 + nc];
      if (p !== 0) {
        if ((p > 0 ? 1 : -1) === attackerSide) {
          const ap = Math.abs(p);
          if (ap === P_KA || ap === P_UM) return true;
        }
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  return false;
}

function inCheckSide(b: FastBoard, side: 1 | -1): boolean {
  const k = side === 1 ? b.kingS : b.kingG;
  if (k < 0) return false;
  return isAttacked(b, k, side === 1 ? -1 : 1);
}

// Generate pseudo-legal moves into buffer; returns count
function generatePseudoMoves(
  b: FastBoard,
  out: Int32Array,
  capturesOnly = false,
): number {
  let count = 0;
  const side = b.turn;
  const sq = b.sq;
  const dir = side; // 1 for sente (forward is -1 row), -1 for gote (forward is +1 row)

  const addMove = (from: number, to: number, ap: number, fromR: number, toR: number) => {
    const cap = sq[to];
    if (cap !== 0 && (cap > 0 ? 1 : -1) === side) return;
    const capAbs = cap === 0 ? 0 : Math.abs(cap);

    const canPromo =
      ap <= 7 &&
      ap !== P_KI &&
      (side === 1 ? fromR <= 2 || toR <= 2 : fromR >= 6 || toR >= 6);

    if (canPromo) {
      const must =
        (ap === P_FU || ap === P_KY)
          ? (side === 1 ? toR === 0 : toR === 8)
          : ap === P_KE
          ? (side === 1 ? toR <= 1 : toR >= 7)
          : false;

      if (must) {
        out[count++] = packBoardMove(from, to, true, capAbs, ap);
      } else {
        out[count++] = packBoardMove(from, to, true, capAbs, ap);
        if (!capturesOnly || capAbs > 0) {
          out[count++] = packBoardMove(from, to, false, capAbs, ap);
        }
      }
    } else {
      if (!capturesOnly || capAbs > 0) {
        out[count++] = packBoardMove(from, to, false, capAbs, ap);
      }
    }
  };

  for (let idx = 0; idx < 81; idx++) {
    const p = sq[idx];
    if (p === 0 || (p > 0 ? 1 : -1) !== side) continue;
    const ap = Math.abs(p);
    const r = (idx / 9) | 0;
    const c = idx % 9;

    if (ap === P_FU) {
      const nr = r - dir;
      if (nr >= 0 && nr < 9) addMove(idx, nr * 9 + c, ap, r, nr);
    } else if (ap === P_KY) {
      let nr = r - dir;
      while (nr >= 0 && nr < 9) {
        const to = nr * 9 + c;
        const occ = sq[to];
        if (occ === 0) {
          addMove(idx, to, ap, r, nr);
        } else {
          if ((occ > 0 ? 1 : -1) !== side) addMove(idx, to, ap, r, nr);
          break;
        }
        nr -= dir;
      }
    } else if (ap === P_KE) {
      const nr = r - 2 * dir;
      if (nr >= 0 && nr < 9) {
        if (c - 1 >= 0) addMove(idx, nr * 9 + c - 1, ap, r, nr);
        if (c + 1 < 9) addMove(idx, nr * 9 + c + 1, ap, r, nr);
      }
    } else if (ap === P_GI) {
      const sdr = [-1, -1, -1, 1, 1];
      const sdc = [-1, 0, 1, -1, 1];
      for (let i = 0; i < 5; i++) {
        const nr = r + sdr[i] * dir;
        const nc = c + sdc[i];
        if (nr >= 0 && nr < 9 && nc >= 0 && nc < 9) {
          addMove(idx, nr * 9 + nc, ap, r, nr);
        }
      }
    } else if (ap === P_KI || (ap >= P_TO && ap <= P_NG)) {
      const gdr = [-1, -1, -1, 0, 0, 1];
      const gdc = [-1, 0, 1, -1, 1, 0];
      for (let i = 0; i < 6; i++) {
        const nr = r + gdr[i] * dir;
        const nc = c + gdc[i];
        if (nr >= 0 && nr < 9 && nc >= 0 && nc < 9) {
          addMove(idx, nr * 9 + nc, ap, r, nr);
        }
      }
    } else if (ap === P_KA || ap === P_UM) {
      for (let d = 0; d < 4; d++) {
        let nr = r + DIAG_DR[d];
        let nc = c + DIAG_DC[d];
        while (nr >= 0 && nr < 9 && nc >= 0 && nc < 9) {
          const to = nr * 9 + nc;
          const occ = sq[to];
          if (occ === 0) {
            addMove(idx, to, ap, r, nr);
          } else {
            if ((occ > 0 ? 1 : -1) !== side) addMove(idx, to, ap, r, nr);
            break;
          }
          nr += DIAG_DR[d];
          nc += DIAG_DC[d];
        }
      }
      if (ap === P_UM) {
        for (let d = 0; d < 4; d++) {
          const nr = r + ORTHO_DR[d];
          const nc = c + ORTHO_DC[d];
          if (nr >= 0 && nr < 9 && nc >= 0 && nc < 9) {
            addMove(idx, nr * 9 + nc, ap, r, nr);
          }
        }
      }
    } else if (ap === P_HI || ap === P_RY) {
      for (let d = 0; d < 4; d++) {
        let nr = r + ORTHO_DR[d];
        let nc = c + ORTHO_DC[d];
        while (nr >= 0 && nr < 9 && nc >= 0 && nc < 9) {
          const to = nr * 9 + nc;
          const occ = sq[to];
          if (occ === 0) {
            addMove(idx, to, ap, r, nr);
          } else {
            if ((occ > 0 ? 1 : -1) !== side) addMove(idx, to, ap, r, nr);
            break;
          }
          nr += ORTHO_DR[d];
          nc += ORTHO_DC[d];
        }
      }
      if (ap === P_RY) {
        for (let d = 0; d < 4; d++) {
          const nr = r + DIAG_DR[d];
          const nc = c + DIAG_DC[d];
          if (nr >= 0 && nr < 9 && nc >= 0 && nc < 9) {
            addMove(idx, nr * 9 + nc, ap, r, nr);
          }
        }
      }
    } else if (ap === P_OU) {
      for (let i = 0; i < 8; i++) {
        const nr = r + KING_DR[i];
        const nc = c + KING_DC[i];
        if (nr >= 0 && nr < 9 && nc >= 0 && nc < 9) {
          addMove(idx, nr * 9 + nc, ap, r, nr);
        }
      }
    }
  }

  if (capturesOnly) return count;

  // Drops
  const hand = side === 1 ? b.handS : b.handG;
  const pawnFlag = side * P_FU;
  for (let dt = 7; dt >= 1; dt--) {
    if (hand[dt] <= 0) continue;
    for (let c = 0; c < 9; c++) {
      if (dt === P_FU) {
        let hasP = false;
        for (let r = 0; r < 9; r++) {
          if (sq[r * 9 + c] === pawnFlag) {
            hasP = true;
            break;
          }
        }
        if (hasP) continue;
      }
      const rStart = dt === P_KE ? (side === 1 ? 2 : 0) : dt === P_FU || dt === P_KY ? (side === 1 ? 1 : 0) : 0;
      const rEnd = dt === P_KE ? (side === 1 ? 8 : 6) : dt === P_FU || dt === P_KY ? (side === 1 ? 8 : 7) : 8;
      for (let r = rStart; r <= rEnd; r++) {
        const to = r * 9 + c;
        if (sq[to] === 0) {
          out[count++] = packDropMove(to, dt);
        }
      }
    }
  }

  return count;
}

// Check if pawn drop causes Uchifuzume
function isFastUchifuzume(b: FastBoard, dropTo: number): boolean {
  const side = b.turn;
  const opp: 1 | -1 = side === 1 ? -1 : 1;
  const oppKing = opp === 1 ? b.kingS : b.kingG;
  if (oppKing < 0) return false;
  const kr = (oppKing / 9) | 0;
  const kc = oppKing % 9;
  const dr = (dropTo / 9) | 0;
  const dc = dropTo % 9;
  const expectedR = opp === 1 ? kr - 1 : kr + 1;
  if (dr !== expectedR || dc !== kc) return false;

  // Temporarily drop pawn
  const m = packDropMove(dropTo, P_FU);
  const undo = makeFastMove(b, m);
  const buf = new Int32Array(600);
  const cnt = generatePseudoMoves(b, buf, false);
  let hasEscape = false;
  for (let i = 0; i < cnt; i++) {
    const rm = buf[i];
    if ((rm & 0x7f) === 127 && ((rm >>> 15) & 0xf) === P_FU) continue;
    const u2 = makeFastMove(b, rm);
    if (!inCheckSide(b, opp)) {
      hasEscape = true;
    }
    unmakeFastMove(b, u2);
    if (hasEscape) break;
  }
  unmakeFastMove(b, undo);
  return !hasEscape;
}

// Evaluation Function (from `b.turn` perspective!)
function evaluate(b: FastBoard): number {
  let score = 0; // Sente minus Gote
  const sq = b.sq;

  // King locations for proximity & safety
  const ksR = b.kingS >= 0 ? (b.kingS / 9) | 0 : 8;
  const ksC = b.kingS >= 0 ? b.kingS % 9 : 4;
  const kgR = b.kingG >= 0 ? (b.kingG / 9) | 0 : 0;
  const kgC = b.kingG >= 0 ? b.kingG % 9 : 4;

  // Track pawn/major presence per file for open-file Rook & central control
  let filePawnMaskS = 0;
  let filePawnMaskG = 0;
  for (let idx = 0; idx < 81; idx++) {
    const p = sq[idx];
    if (p === P_FU) filePawnMaskS |= 1 << (idx % 9);
    else if (p === -P_FU) filePawnMaskG |= 1 << (idx % 9);
  }

  // Material + Positional + King-attack proximity
  for (let idx = 0; idx < 81; idx++) {
    const p = sq[idx];
    if (p === 0) continue;
    const ap = Math.abs(p);
    const r = (idx / 9) | 0;
    const c = idx % 9;
    const isS = p > 0;
    let val = BOARD_VAL[ap];

    const advR = isS ? 8 - r : r; // 0 (own back) .. 8 (enemy back)

    if (ap === P_FU) {
      val += advR * 8;
      if (c >= 2 && c <= 6 && advR >= 3) val += 14;
    } else if (ap === P_GI) {
      val += advR * 7;
      const dOwn = Math.abs(r - (isS ? ksR : kgR)) + Math.abs(c - (isS ? ksC : kgC));
      const dOpp = Math.abs(r - (isS ? kgR : ksR)) + Math.abs(c - (isS ? kgC : ksC));
      if (dOwn <= 2) val += 34;
      if (dOpp <= 3) val += (4 - dOpp) * 26;
    } else if (ap === P_KI) {
      const dOwn = Math.abs(r - (isS ? ksR : kgR)) + Math.abs(c - (isS ? ksC : kgC));
      const dOpp = Math.abs(r - (isS ? kgR : ksR)) + Math.abs(c - (isS ? kgC : ksC));
      if (dOwn <= 2) val += 42;
      if (dOpp <= 3) val += (4 - dOpp) * 28;
    } else if (ap >= P_TO && ap <= P_NG) {
      const dOpp = Math.abs(r - (isS ? kgR : ksR)) + Math.abs(c - (isS ? kgC : ksC));
      val += Math.max(0, 7 - dOpp) * 25;
    } else if (ap === P_KE) {
      if (advR >= 3 && advR <= 5) val += 24;
      const dOpp = Math.abs(r - (isS ? kgR : ksR)) + Math.abs(c - (isS ? kgC : ksC));
      if (dOpp <= 4) val += (5 - dOpp) * 14;
    } else if (ap === P_KA || ap === P_UM) {
      if (ap === P_UM) val += 52;
      if (c >= 2 && c <= 6 && r >= 2 && r <= 6) val += 22;
      const dOpp = Math.abs(r - (isS ? kgR : ksR)) + Math.abs(c - (isS ? kgC : ksC));
      if (dOpp <= 4) val += (5 - dOpp) * 22;
    } else if (ap === P_HI || ap === P_RY) {
      if (advR >= 6) val += 65; // Promoted/invading rook
      const bit = 1 << c;
      const ownP = isS ? filePawnMaskS & bit : filePawnMaskG & bit;
      const oppP = isS ? filePawnMaskG & bit : filePawnMaskS & bit;
      if (!ownP && !oppP) val += 42; // Open file
      else if (!ownP) val += 18; // Half-open file
      const dOpp = Math.abs(r - (isS ? kgR : ksR)) + Math.abs(c - (isS ? kgC : ksC));
      if (dOpp <= 4) val += (5 - dOpp) * 24;
    } else if (ap === P_OU) {
      // King safety: prefer back 2 ranks & castled flanks (c <= 2 or c >= 6)
      if (advR <= 1) val += 52;
      else if (advR >= 3) val -= advR * 32;
      if (c <= 2 || c >= 6) val += 42;
      if (c === 4 && advR === 0) val -= 28;
    }

    score += isS ? val : -val;
  }

  // Hand pieces
  for (let t = 1; t <= 7; t++) {
    if (b.handS[t] > 0) score += b.handS[t] * HAND_VAL[t];
    if (b.handG[t] > 0) score -= b.handG[t] * HAND_VAL[t];
  }

  // King safety shield & attacker pressure in 3x3 zone around each King
  let defS = 0;
  if (b.kingS >= 0) {
    let shield = 0;
    let attackers = 0;
    for (let i = 0; i < 8; i++) {
      const nr = ksR + KING_DR[i];
      const nc = ksC + KING_DC[i];
      if (nr < 0 || nr >= 9 || nc < 0 || nc >= 9) continue;
      const p = sq[nr * 9 + nc];
      if (p > 0) {
        if (p === P_KI || p === P_GI) {
          shield += 32;
          defS++;
        } else {
          shield += 14;
        }
      } else if (p < 0) {
        shield -= 44;
        attackers++;
      }
    }
    const gAttackReserve =
      (b.handG[P_KI] + b.handG[P_GI]) * 18 + (b.handG[P_HI] + b.handG[P_KA]) * 24;
    if (defS <= 1) shield -= gAttackReserve;
    else if (attackers > 0) shield -= attackers * 22;
    score += shield;
  }
  let defG = 0;
  if (b.kingG >= 0) {
    let shield = 0;
    let attackers = 0;
    for (let i = 0; i < 8; i++) {
      const nr = kgR + KING_DR[i];
      const nc = kgC + KING_DC[i];
      if (nr < 0 || nr >= 9 || nc < 0 || nc >= 9) continue;
      const p = sq[nr * 9 + nc];
      if (p < 0) {
        const ap = -p;
        if (ap === P_KI || ap === P_GI) {
          shield += 32;
          defG++;
        } else {
          shield += 14;
        }
      } else if (p > 0) {
        shield -= 44;
        attackers++;
      }
    }
    const sAttackReserve =
      (b.handS[P_KI] + b.handS[P_GI]) * 18 + (b.handS[P_HI] + b.handS[P_KA]) * 24;
    if (defG <= 1) shield -= sAttackReserve;
    else if (attackers > 0) shield -= attackers * 22;
    score -= shield;
  }

  return b.turn === 1 ? score : -score;
}

// Search Engine State
const MAX_PLY = 64;
const moveBuffers: Int32Array[] = Array.from({ length: MAX_PLY }, () => new Int32Array(600));
const scoreBuffers: Int32Array[] = Array.from({ length: MAX_PLY }, () => new Int32Array(600));
const killers = new Int32Array(MAX_PLY * 2);
const historyTable = new Int32Array(2 * 81 * 81);

let searchNodes = 0;
let searchStop = false;
let searchDeadline = 0;

function scoreMoves(
  b: FastBoard,
  moves: Int32Array,
  scores: Int32Array,
  count: number,
  ply: number,
  ttBest: number,
) {
  const k1 = killers[ply * 2];
  const k2 = killers[ply * 2 + 1];
  const oppKing = b.turn === 1 ? b.kingG : b.kingS;
  const okR = oppKing >= 0 ? (oppKing / 9) | 0 : 4;
  const okC = oppKing >= 0 ? oppKing % 9 : 4;
  const sideIdx = b.turn === 1 ? 0 : 1;

  for (let i = 0; i < count; i++) {
    const m = moves[i];
    if (m === ttBest) {
      scores[i] = 10_000_000;
      continue;
    }
    const from = m & 0x7f;
    const to = (m >>> 7) & 0x7f;
    if (from === 127) {
      const dt = (m >>> 15) & 0xf;
      const toR = (to / 9) | 0;
      const toC = to % 9;
      const dist = Math.abs(toR - okR) + Math.abs(toC - okC);
      scores[i] = 5000 + dt * 40 + Math.max(0, 6 - dist) * 80;
      continue;
    }
    const capAbs = (m >>> 19) & 0x1f;
    const movedAbs = (m >>> 24) & 0x1f;
    const promo = ((m >>> 14) & 1) === 1;

    if (capAbs > 0) {
      // MVV-LVA
      scores[i] = 1_000_000 + BOARD_VAL[capAbs] * 16 - BOARD_VAL[movedAbs] + (promo ? 2000 : 0);
    } else if (promo) {
      scores[i] = 400_000 + BOARD_VAL[movedAbs];
    } else if (m === k1) {
      scores[i] = 200_000;
    } else if (m === k2) {
      scores[i] = 150_000;
    } else {
      scores[i] = historyTable[sideIdx * 6561 + from * 81 + to];
    }
  }
}

function pickNextMove(moves: Int32Array, scores: Int32Array, start: number, count: number): number {
  let bestIdx = start;
  let bestScore = scores[start];
  for (let i = start + 1; i < count; i++) {
    if (scores[i] > bestScore) {
      bestScore = scores[i];
      bestIdx = i;
    }
  }
  if (bestIdx !== start) {
    const tm = moves[start];
    moves[start] = moves[bestIdx];
    moves[bestIdx] = tm;
    const ts = scores[start];
    scores[start] = scores[bestIdx];
    scores[bestIdx] = ts;
  }
  return moves[start];
}

let activeQMaxDepth = 4;
let activeQChecks = false;

function quiescence(b: FastBoard, alpha: number, beta: number, ply: number, qDepth: number): number {
  if ((searchNodes & 2047) === 0 && performance.now() > searchDeadline) {
    searchStop = true;
    return 0;
  }
  searchNodes++;

  const standPat = evaluate(b);
  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;
  if (qDepth >= activeQMaxDepth || ply >= MAX_PLY - 1) return alpha;

  const moves = moveBuffers[ply];
  const scores = scoreBuffers[ply];
  const includeQuietChecks = activeQChecks && qDepth === 0;
  const count = generatePseudoMoves(b, moves, !includeQuietChecks);
  scoreMoves(b, moves, scores, count, ply, 0);

  const side = b.turn;
  for (let i = 0; i < count; i++) {
    const m = pickNextMove(moves, scores, i, count);
    const isCapOrPromo = ((m >>> 19) & 0x1f) > 0 || ((m >>> 14) & 1) === 1;
    const undo = makeFastMove(b, m);
    if (inCheckSide(b, side)) {
      unmakeFastMove(b, undo);
      continue;
    }
    if (includeQuietChecks && !isCapOrPromo && !inCheckSide(b, b.turn)) {
      unmakeFastMove(b, undo);
      continue;
    }
    const sc = -quiescence(b, -beta, -alpha, ply + 1, qDepth + 1);
    unmakeFastMove(b, undo);
    if (searchStop) return 0;
    if (sc >= beta) return beta;
    if (sc > alpha) alpha = sc;
  }

  return alpha;
}

const MATE_SCORE = 30000;

function alphaBeta(
  b: FastBoard,
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
  allowNull: boolean,
): number {
  if ((searchNodes & 2047) === 0 && performance.now() > searchDeadline) {
    searchStop = true;
    return 0;
  }
  if (ply >= MAX_PLY - 1) return evaluate(b);

  const side = b.turn;
  const inCheck = inCheckSide(b, side);

  // Check extension
  if (inCheck && depth < 14) depth += 1;

  if (depth <= 0) {
    return quiescence(b, alpha, beta, ply, 0);
  }

  searchNodes++;

  // TT probe
  const ttIdx = b.h1 & TT_MASK;
  let ttBest = 0;
  if (ttFlag[ttIdx] !== 0 && ttHash1[ttIdx] === b.h1 && ttHash2[ttIdx] === b.h2) {
    ttBest = ttMove[ttIdx];
    if (ttDepth[ttIdx] >= depth && ply > 0) {
      const flag = ttFlag[ttIdx];
      let val = ttScore[ttIdx];
      if (val > 25000) val -= ply;
      else if (val < -25000) val += ply;
      if (flag === TT_EXACT) return val;
      if (flag === TT_LOWER && val >= beta) return val;
      if (flag === TT_UPPER && val <= alpha) return val;
    }
  }

  // Null-move pruning
  if (allowNull && !inCheck && depth >= 3 && ply > 0) {
    const prevTurn = b.turn;
    b.turn = prevTurn === 1 ? -1 : 1;
    b.h1 = (b.h1 ^ ZOBRIST_TURN_1) >>> 0;
    b.h2 = (b.h2 ^ ZOBRIST_TURN_2) >>> 0;
    const R = depth >= 6 ? 3 : 2;
    const nullScore = -alphaBeta(b, depth - 1 - R, -beta, -beta + 1, ply + 1, false);
    b.turn = prevTurn;
    b.h1 = (b.h1 ^ ZOBRIST_TURN_1) >>> 0;
    b.h2 = (b.h2 ^ ZOBRIST_TURN_2) >>> 0;
    if (searchStop) return 0;
    if (nullScore >= beta) return beta;
  }

  const moves = moveBuffers[ply];
  const scores = scoreBuffers[ply];
  const count = generatePseudoMoves(b, moves, false);
  scoreMoves(b, moves, scores, count, ply, ttBest);

  let legalCount = 0;
  let bestScore = -MATE_SCORE - 100;
  let bestMove = 0;
  const origAlpha = alpha;

  for (let i = 0; i < count; i++) {
    const m = pickNextMove(moves, scores, i, count);
    const isDrop = (m & 0x7f) === 127;
    const dt = isDrop ? (m >>> 15) & 0xf : 0;

    const undo = makeFastMove(b, m);
    if (inCheckSide(b, side)) {
      unmakeFastMove(b, undo);
      continue;
    }

    // Check Uchifuzume only when pawn drop is right in front of enemy King
    if (isDrop && dt === P_FU) {
      unmakeFastMove(b, undo);
      if (isFastUchifuzume(b, (m >>> 7) & 0x7f)) {
        continue;
      }
      makeFastMove(b, m);
    }

    legalCount++;
    const givesCheck = inCheckSide(b, b.turn);
    const isTactical = ((m >>> 19) & 0x1f) > 0 || ((m >>> 14) & 1) === 1 || givesCheck;

    let sc: number;
    if (legalCount === 1) {
      sc = -alphaBeta(b, depth - 1, -beta, -alpha, ply + 1, true);
    } else {
      // LMR for late quiet moves
      let reduction = 0;
      if (depth >= 3 && legalCount >= 4 && !inCheck && !isTactical) {
        reduction = legalCount >= 10 && depth >= 5 ? 2 : 1;
      }
      sc = -alphaBeta(b, depth - 1 - reduction, -alpha - 1, -alpha, ply + 1, true);
      if (!searchStop && sc > alpha && (reduction > 0 || sc < beta)) {
        sc = -alphaBeta(b, depth - 1, -beta, -alpha, ply + 1, true);
      }
    }

    unmakeFastMove(b, undo);
    if (searchStop) return 0;

    if (sc > bestScore) {
      bestScore = sc;
      bestMove = m;
    }
    if (sc > alpha) {
      alpha = sc;
      if (alpha >= beta) {
        if (!isTactical && !isDrop) {
          killers[ply * 2 + 1] = killers[ply * 2];
          killers[ply * 2] = m;
          const sideIdx = side === 1 ? 0 : 1;
          const from = m & 0x7f;
          const to = (m >>> 7) & 0x7f;
          historyTable[sideIdx * 6561 + from * 81 + to] += depth * depth;
        }
        break;
      }
    }
  }

  if (legalCount === 0) {
    return -MATE_SCORE + ply;
  }

  // Store TT
  const flag =
    bestScore <= origAlpha ? TT_UPPER : bestScore >= beta ? TT_LOWER : TT_EXACT;
  let storedScore = bestScore;
  if (storedScore > 25000) storedScore += ply;
  else if (storedScore < -25000) storedScore -= ply;

  ttHash1[ttIdx] = b.h1;
  ttHash2[ttIdx] = b.h2;
  ttDepth[ttIdx] = depth;
  ttFlag[ttIdx] = flag;
  ttScore[ttIdx] = storedScore;
  ttMove[ttIdx] = bestMove;

  return bestScore;
}

// Curated Pro Joseki Opening Book (board+turn+hand SFEN prefix -> best moves)
const OPENING_BOOK: Record<string, ShogiMove[]> = {
  // Initial position: ▲7六歩 or ▲2六歩
  'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -': [
    { from: { r: 6, c: 2 }, to: { r: 5, c: 2 } },
    { from: { r: 6, c: 7 }, to: { r: 5, c: 7 } },
  ],
  // After ▲7六歩: △3四歩 or △8四歩
  'lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w -': [
    { from: { r: 2, c: 6 }, to: { r: 3, c: 6 } },
    { from: { r: 2, c: 1 }, to: { r: 3, c: 1 } },
  ],
  // After ▲2六歩: △8四歩 or △3四歩
  'lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w -': [
    { from: { r: 2, c: 1 }, to: { r: 3, c: 1 } },
    { from: { r: 2, c: 6 }, to: { r: 3, c: 6 } },
  ],
  // After ▲7六歩 △3四歩: ▲2六歩 or ▲6六歩
  'lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b -': [
    { from: { r: 6, c: 7 }, to: { r: 5, c: 7 } },
    { from: { r: 6, c: 3 }, to: { r: 5, c: 3 } },
  ],
  // After ▲7六歩 △8四歩: ▲2六歩 or ▲6八銀
  'lnsgkgsnl/1r5b1/p1ppppppp/1p7/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b -': [
    { from: { r: 6, c: 7 }, to: { r: 5, c: 7 } },
    { from: { r: 8, c: 2 }, to: { r: 7, c: 3 } },
  ],
  // After ▲7六歩 △3四歩 ▲2六歩: △8四歩 or △4四歩 or △8八角成
  'lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P4P1/PP1PPPP1P/1B5R1/LNSGKGSNL w -': [
    { from: { r: 2, c: 1 }, to: { r: 3, c: 1 } },
    { from: { r: 2, c: 5 }, to: { r: 3, c: 5 } },
  ],
  // After ▲7六歩 △3四歩 ▲2六歩 △8四歩: ▲2五歩 or ▲7八金
  'lnsgkgsnl/1r5b1/p1pppp1pp/1p4p2/9/2P4P1/PP1PPPP1P/1B5R1/LNSGKGSNL b -': [
    { from: { r: 5, c: 7 }, to: { r: 4, c: 7 } },
    { from: { r: 8, c: 5 }, to: { r: 7, c: 6 } },
  ],
  // After ▲7六歩 △3四歩 ▲2六歩 △8四歩 ▲2五歩: △8五歩 or △3三角
  'lnsgkgsnl/1r5b1/p1pppp1pp/1p4p2/7P1/2P6/PP1PPPP1P/1B5R1/LNSGKGSNL w -': [
    { from: { r: 3, c: 1 }, to: { r: 4, c: 1 } },
    { from: { r: 1, c: 7 }, to: { r: 2, c: 6 } },
  ],
  // After ... ▲2五歩 △8五歩: ▲7八金
  'lnsgkgsnl/1r5b1/p1pppp1pp/6p2/1p5P1/2P6/PP1PPPP1P/1B5R1/LNSGKGSNL b -': [
    { from: { r: 8, c: 3 }, to: { r: 7, c: 2 } }, // ▲7八金 (r8,c3 is 7九? wait: c0=9, c1=8, c2=7, c3=6! 7九金 is r8,c2? Let's check!)
  ],
};

// Fix c index for 7九金: c0=9, c1=8, c2=7(銀), c3=6(金), c4=5(玉), c5=4(金)? Wait:
// backOrder = ['KY'(0/9), 'KE'(1/8), 'GI'(2/7), 'KI'(3/6), 'OU'(4/5), 'KI'(5/4), 'GI'(6/3), 'KE'(7/2), 'KY'(8/1)]
// So 7九銀 is (8,2), 6九金 is (8,3), 5九玉 is (8,4), 4九金 is (8,5), 3九銀 is (8,6)
// And 7八 is (7,2)! So ▲7八金 is from (8,3) -> (7,2)!
OPENING_BOOK['lnsgkgsnl/1r5b1/p1pppp1pp/6p2/1p5P1/2P6/PP1PPPP1P/1B5R1/LNSGKGSNL b -'] = [
  { from: { r: 8, c: 3 }, to: { r: 7, c: 2 } },
];
// After ▲7八金: △3二金 (0,5) -> (1,6)
OPENING_BOOK['lnsgkgsnl/1r5b1/p1pppp1pp/6p2/1p5P1/2P6/PP1PPPP1P/1BG4R1/LNS1KGSNL w -'] = [
  { from: { r: 0, c: 5 }, to: { r: 1, c: 6 } },
];
// After △3二金: ▲2四歩 (4,7) -> (3,7)
OPENING_BOOK['lnsgk1snl/1r4gb1/p1pppp1pp/6p2/1p5P1/2P6/PP1PPPP1P/1BG4R1/LNS1KGSNL b -'] = [
  { from: { r: 4, c: 7 }, to: { r: 3, c: 7 } },
];
// After ▲7六歩 △3四歩 ▲6六歩: △8四歩 or △3二飛 (Sankenbisha / Furibisha)
OPENING_BOOK['lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2PP5/PP2PPPPP/1B5R1/LNSGKGSNL w -'] = [
  { from: { r: 2, c: 1 }, to: { r: 3, c: 1 } },
  { from: { r: 1, c: 1 }, to: { r: 1, c: 6 } },
];
// After ▲7六歩 △3四歩 ▲2六歩 △8八角成 (Bishop Exchange / Kakugawari): ▲同銀 (8,6 -> 7,7)
OPENING_BOOK['lnsgkgsnl/1r7/pppppp1pp/6p2/9/2P4P1/PP1PPPP1P/1+b5R1/LNSGKGSNL b B'] = [
  { from: { r: 8, c: 2 }, to: { r: 7, c: 1 } },
];
// After ▲2六歩 △8四歩 ▲2五歩: △8五歩 or △3四歩
OPENING_BOOK['lnsgkgsnl/1r5b1/p1ppppppp/1p7/7P1/9/PPPPPPP1P/1B5R1/LNSGKGSNL w -'] = [
  { from: { r: 3, c: 1 }, to: { r: 4, c: 1 } },
  { from: { r: 2, c: 6 }, to: { r: 3, c: 6 } },
];
// After ▲2六歩 △8四歩 ▲2五歩 △8五歩: ▲7八金 or ▲7六歩
OPENING_BOOK['lnsgkgsnl/1r5b1/p1ppppppp/9/1p5P1/9/PPPPPPP1P/1B5R1/LNSGKGSNL b -'] = [
  { from: { r: 8, c: 3 }, to: { r: 7, c: 2 } },
  { from: { r: 6, c: 2 }, to: { r: 5, c: 2 } },
];

function packShogiMove(m: ShogiMove): number {
  if (m.dropType) {
    return packDropMove(m.to.r * 9 + m.to.c, TYPE_TO_CODE[m.dropType]);
  }
  return packBoardMove(
    m.from!.r * 9 + m.from!.c,
    m.to.r * 9 + m.to.c,
    Boolean(m.promote),
    0,
    0,
  );
}

export function extractPV(b: FastBoard, maxLen = 5): number[] {
  const pv: number[] = [];
  const undos: UndoInfo[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < maxLen; i++) {
    const key = `${b.h1}_${b.h2}`;
    if (seen.has(key)) break;
    seen.add(key);

    const ttIdx = b.h1 & TT_MASK;
    if (ttFlag[ttIdx] === 0 || ttHash1[ttIdx] !== b.h1 || ttHash2[ttIdx] !== b.h2) break;
    const m = ttMove[ttIdx];
    if (m === 0) break;

    // Verify pseudo-legal + legal
    const buf = new Int32Array(600);
    const cnt = generatePseudoMoves(b, buf, false);
    let ok = false;
    for (let j = 0; j < cnt; j++) {
      if (buf[j] === m) {
        const u = makeFastMove(b, m);
        if (!inCheckSide(b, b.turn === 1 ? -1 : 1)) {
          ok = true;
          undos.push(u);
          pv.push(m);
        } else {
          unmakeFastMove(b, u);
        }
        break;
      }
    }
    if (!ok) break;
  }

  for (let i = undos.length - 1; i >= 0; i--) {
    unmakeFastMove(b, undos[i]);
  }
  return pv;
}

export function searchBestMove(
  state: GameState,
  difficulty: AiDifficulty,
): { move: ShogiMove; analysis: AnalysisResult } {
  const legal = getLegalMoves(state);
  if (legal.length === 0) {
    return {
      move: { to: { r: 0, c: 0 } },
      analysis: {
        score: state.turn === 'sente' ? -MATE_SCORE : MATE_SCORE,
        bestMove: null,
        bestMoveNotation: 'なし',
        pvNotations: [],
        depth: 0,
        nodes: 0,
      },
    };
  }

  // Opening book check for advanced & unbeatable
  if (difficulty === 'advanced' || difficulty === 'unbeatable') {
    const sfenKey = gameStateToSfen(state, false);
    const bookMoves = OPENING_BOOK[sfenKey];
    if (bookMoves && bookMoves.length > 0) {
      const validBook = bookMoves.filter((m) => isMoveLegal(state, m));
      if (validBook.length > 0) {
        const chosen =
          difficulty === 'unbeatable'
            ? validBook[0]
            : validBook[Math.floor(Math.random() * validBook.length)];
        return {
          move: chosen,
          analysis: {
            score: 25,
            bestMove: chosen,
            bestMoveNotation: formatJapaneseMove(state, chosen, legal),
            pvNotations: [formatJapaneseMove(state, chosen, legal)],
            depth: 12,
            nodes: 1,
          },
        };
      }
    }
  }

  const config: Record<
    AiDifficulty,
    { maxDepth: number; timeMs: number; qMaxDepth: number; checkQ: boolean; rootTolerance: number }
  > = {
    novice: { maxDepth: 1, timeMs: 120, qMaxDepth: 0, checkQ: false, rootTolerance: 78 },
    intermediate: { maxDepth: 2, timeMs: 240, qMaxDepth: 1, checkQ: false, rootTolerance: 45 },
    advanced: { maxDepth: 3, timeMs: 650, qMaxDepth: 2, checkQ: false, rootTolerance: 14 },
    unbeatable: { maxDepth: 12, timeMs: 3600, qMaxDepth: 6, checkQ: true, rootTolerance: 0 },
  };

  const { maxDepth, timeMs, qMaxDepth, checkQ, rootTolerance } = config[difficulty];
  activeQMaxDepth = qMaxDepth;
  activeQChecks = checkQ;

  const b = new FastBoard();
  b.loadFromGameState(state);

  if (difficulty === 'novice') {
    // Natural beginner behavior: basic opening instincts for first 2 plies,
    // depth-1 evaluation with guarded king-walks & moderate noise (not robotic, slightly stronger)
    let bestMove = legal[0];
    let bestScore = -Infinity;
    const isSente = state.turn === 'sente';
    const kingOriginR = isSente ? 8 : 0;
    const kingOriginC = 4;

    for (const m of legal) {
      const fb = new FastBoard();
      fb.loadFromGameState(state);
      const packed = packShogiMove(m);
      makeFastMove(fb, packed);
      let sc = -evaluate(fb);

      // Gentle opening preference so novice opens with standard pawn/bishop/rook files rather than edge pawns
      if (state.ply <= 2 && !m.dropType && m.from) {
        const piece = state.board[m.from.r][m.from.c];
        if (piece?.type === 'FU' && (m.from.c === 2 || m.from.c === 7 || m.from.c === 6 || m.from.c === 1)) {
          sc += 42;
        }
        if (piece?.type === 'FU' && (m.from.c === 0 || m.from.c === 8)) {
          sc -= 36;
        }
        if (piece?.type === 'OU' && m.from.r === kingOriginR && m.from.c === kingOriginC) {
          sc -= 55;
        }
      }
      // Mild aversion to aimless early king wanders unless in check
      if (!state.inCheck && m.from && state.board[m.from.r][m.from.c]?.type === 'OU' && state.ply < 16) {
        sc -= 35;
      }

      sc += (Math.random() - 0.5) * rootTolerance * 2;
      if (sc > bestScore) {
        bestScore = sc;
        bestMove = m;
      }
    }
    const senteScore = state.turn === 'sente' ? Math.round(bestScore) : -Math.round(bestScore);
    return {
      move: bestMove,
      analysis: {
        score: senteScore,
        bestMove,
        bestMoveNotation: formatJapaneseMove(state, bestMove, legal),
        pvNotations: [formatJapaneseMove(state, bestMove, legal)],
        depth: 1,
        nodes: legal.length,
      },
    };
  }

  clearTT();
  killers.fill(0);
  historyTable.fill(0);
  searchNodes = 0;
  searchStop = false;
  searchDeadline = performance.now() + timeMs;

  let bestPacked = 0;
  let bestEval = 0;
  let completedDepth = 0;

  // Iterative deepening with Aspiration Windows at depth >= 3
  for (let d = 1; d <= maxDepth; d++) {
    let sc: number;
    if (d < 3 || Math.abs(bestEval) > 20000) {
      sc = alphaBeta(b, d, -MATE_SCORE - 100, MATE_SCORE + 100, 0, false);
    } else {
      let win = 55;
      let a = bestEval - win;
      let bt = bestEval + win;
      while (true) {
        sc = alphaBeta(b, d, a, bt, 0, false);
        if (searchStop) break;
        if (sc <= a) {
          win *= 3;
          a = Math.max(-MATE_SCORE - 100, sc - win);
        } else if (sc >= bt) {
          win *= 3;
          bt = Math.min(MATE_SCORE + 100, sc + win);
        } else {
          break;
        }
        if (win > 8000) {
          sc = alphaBeta(b, d, -MATE_SCORE - 100, MATE_SCORE + 100, 0, false);
          break;
        }
      }
    }

    if (searchStop && d > 1) break;
    const ttIdx = b.h1 & TT_MASK;
    if (ttFlag[ttIdx] !== 0 && ttHash1[ttIdx] === b.h1 && ttHash2[ttIdx] === b.h2 && ttMove[ttIdx] !== 0) {
      bestPacked = ttMove[ttIdx];
      bestEval = sc;
      completedDepth = d;
    }
    if (Math.abs(bestEval) > 25000) break; // Forced mate found
  }

  let chosenMove = bestPacked ? unpackMove(bestPacked) : legal[0];
  if (!isMoveLegal(state, chosenMove)) {
    chosenMove = legal[0];
  }

  // Root tolerance softening for intermediate & advanced (never drops forced mate)
  if (rootTolerance > 0 && Math.abs(bestEval) < 20000 && legal.length > 1) {
    const candidates: { move: ShogiMove; sc: number }[] = [];
    const evalDepth = Math.max(0, (completedDepth || maxDepth) - 1);
    searchDeadline = Math.max(searchDeadline, performance.now() + 90);
    searchStop = false;
    for (const m of legal) {
      if (performance.now() > searchDeadline) break;
      const packed = packShogiMove(m);
      const u = makeFastMove(b, packed);
      const sc = -alphaBeta(b, evalDepth, -MATE_SCORE - 100, MATE_SCORE + 100, 1, false);
      unmakeFastMove(b, u);
      if (!searchStop) {
        candidates.push({ move: m, sc });
      }
    }
    if (candidates.length > 0) {
      candidates.sort((a, z) => z.sc - a.sc);
      const topScore = candidates[0].sc;
      const pool = candidates.filter((c) => c.sc >= topScore - rootTolerance && topScore < 20000);
      if (pool.length > 1) {
        // Prefer slightly stronger options within tolerance band
        const rIdx = Math.floor(Math.pow(Math.random(), 1.35) * Math.min(pool.length, 4));
        chosenMove = pool[rIdx].move;
      } else {
        chosenMove = candidates[0].move;
      }
    }
  }

  // Extract PV notations
  const pvMoves = extractPV(b, 4).map(unpackMove);
  const pvNotations: string[] = [];
  let pvState = state;
  for (const pm of pvMoves) {
    if (!isMoveLegal(pvState, pm)) break;
    pvNotations.push(formatJapaneseMove(pvState, pm));
    // lightweight step
    try {
      const { applyShogiMove } = requireRulesForPv();
      pvState = applyShogiMove(pvState, pm);
    } catch {
      break;
    }
  }
  if (pvNotations.length === 0) {
    pvNotations.push(formatJapaneseMove(state, chosenMove, legal));
  }

  const senteEval = state.turn === 'sente' ? bestEval : -bestEval;
  let mateIn: number | undefined;
  if (Math.abs(senteEval) > 25000) {
    const plies = MATE_SCORE - Math.abs(senteEval);
    mateIn = senteEval > 0 ? Math.max(1, plies) : -Math.max(1, plies);
  }

  return {
    move: chosenMove,
    analysis: {
      score: senteEval,
      mateIn,
      bestMove: chosenMove,
      bestMoveNotation: formatJapaneseMove(state, chosenMove, legal),
      pvNotations,
      depth: completedDepth || 1,
      nodes: searchNodes,
    },
  };
}

// Helper avoiding circular import issues at module init
import { applyShogiMove as _applyShogiMove } from './rules';
function requireRulesForPv() {
  return { applyShogiMove: _applyShogiMove };
}

export function analyzePosition(state: GameState, timeMs = 950, maxDepth = 6): AnalysisResult {
  const legal = getLegalMoves(state);
  if (legal.length === 0) {
    return {
      score: state.turn === 'sente' ? -MATE_SCORE : MATE_SCORE,
      mateIn: state.turn === 'sente' ? -1 : 1,
      bestMove: null,
      bestMoveNotation: '詰み',
      pvNotations: [],
      depth: 0,
      nodes: 0,
    };
  }

  const b = new FastBoard();
  b.loadFromGameState(state);
  activeQMaxDepth = 5;
  activeQChecks = true;
  clearTT();
  killers.fill(0);
  historyTable.fill(0);
  searchNodes = 0;
  searchStop = false;
  searchDeadline = performance.now() + timeMs;

  let bestPacked = 0;
  let bestEval = 0;
  let completedDepth = 0;

  for (let d = 1; d <= maxDepth; d++) {
    const sc = alphaBeta(b, d, -MATE_SCORE - 100, MATE_SCORE + 100, 0, false);
    if (searchStop && d > 1) break;
    const ttIdx = b.h1 & TT_MASK;
    if (ttFlag[ttIdx] !== 0 && ttHash1[ttIdx] === b.h1 && ttHash2[ttIdx] === b.h2 && ttMove[ttIdx] !== 0) {
      bestPacked = ttMove[ttIdx];
      bestEval = sc;
      completedDepth = d;
    }
    if (Math.abs(bestEval) > 25000) break;
  }

  let bestMove = bestPacked ? unpackMove(bestPacked) : legal[0];
  if (!isMoveLegal(state, bestMove)) bestMove = legal[0];

  const pvMoves = extractPV(b, 5).map(unpackMove);
  const pvNotations: string[] = [];
  let pvState = state;
  for (const pm of pvMoves) {
    if (!isMoveLegal(pvState, pm)) break;
    pvNotations.push(formatJapaneseMove(pvState, pm));
    pvState = _applyShogiMove(pvState, pm);
  }
  if (pvNotations.length === 0) {
    pvNotations.push(formatJapaneseMove(state, bestMove, legal));
  }

  const senteEval = state.turn === 'sente' ? bestEval : -bestEval;
  let mateIn: number | undefined;
  if (Math.abs(senteEval) > 25000) {
    const plies = MATE_SCORE - Math.abs(senteEval);
    mateIn = senteEval > 0 ? Math.max(1, plies) : -Math.max(1, plies);
  }

  return {
    score: senteEval,
    mateIn,
    bestMove,
    bestMoveNotation: formatJapaneseMove(state, bestMove, legal),
    pvNotations,
    depth: completedDepth || 1,
    nodes: searchNodes,
  };
}
