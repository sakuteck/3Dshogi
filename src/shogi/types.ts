export type Side = 'sente' | 'gote';

export type PieceType = 'FU' | 'KY' | 'KE' | 'GI' | 'KI' | 'KA' | 'HI' | 'OU';

export type HandPieceType = 'HI' | 'KA' | 'KI' | 'GI' | 'KE' | 'KY' | 'FU';

export const HAND_PIECE_ORDER: HandPieceType[] = ['HI', 'KA', 'KI', 'GI', 'KE', 'KY', 'FU'];

export interface BoardPiece {
  id: string;
  side: Side;
  type: PieceType;
  promoted: boolean;
}

export interface SquareCoord {
  r: number; // 0 (1段目, Gote back) .. 8 (9段目, Sente back)
  c: number; // 0 (9筋) .. 8 (1筋)
}

export interface ShogiMove {
  from?: SquareCoord;
  to: SquareCoord;
  dropType?: HandPieceType;
  promote?: boolean;
}

export interface HandCounts {
  FU: number;
  KY: number;
  KE: number;
  GI: number;
  KI: number;
  KA: number;
  HI: number;
}

export interface KifuEntry {
  ply: number;
  side: Side;
  move: ShogiMove;
  notation: string;
  sfen: string;
  capturedType?: HandPieceType;
  evalScore?: number; // From Sente's perspective (centipawns)
  bestMove?: ShogiMove;
  bestMoveNotation?: string;
}

export type GameStatus = 'playing' | 'checkmate' | 'resigned' | 'repetition';

export interface GameState {
  board: (BoardPiece | null)[][];
  hands: {
    sente: HandCounts;
    gote: HandCounts;
  };
  /** IDs of captured pieces resting on each player's komadai for 3D visual tracking */
  handPieceIds: {
    sente: Record<HandPieceType, string[]>;
    gote: Record<HandPieceType, string[]>;
  };
  turn: Side;
  ply: number;
  status: GameStatus;
  winner: Side | null;
  inCheck: boolean;
  lastMove: {
    from?: SquareCoord;
    to: SquareCoord;
    dropType?: HandPieceType;
    promoted?: boolean;
  } | null;
  kifu: KifuEntry[];
  /** Repetition tracking: sfen without move number -> count */
  positionCounts: Record<string, number>;
}

export type AiDifficulty = 'novice' | 'intermediate' | 'advanced' | 'unbeatable';

export type PlayMode = 'ai' | 'online' | 'local' | 'review';

export interface AnalysisResult {
  score: number; // Centipawns from Sente's perspective (+ = Sente better, - = Gote better)
  mateIn?: number; // Positive if Sente mates, negative if Gote mates
  bestMove: ShogiMove | null;
  bestMoveNotation: string;
  pvNotations: string[];
  depth: number;
  nodes: number;
}
