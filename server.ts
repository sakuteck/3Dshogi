import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server } from 'socket.io';
import { createServer as createViteServer } from 'vite';
import {
  applyShogiMove,
  createInitialGameState,
  isMoveLegal,
  resignGame,
} from './src/shogi/rules.ts';
import type { GameState, ShogiMove, Side } from './src/shogi/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface RoomData {
  code: string;
  state: GameState;
  players: {
    sente: { socketId: string | null; token: string | null };
    gote: { socketId: string | null; token: string | null };
  };
  rematchVotes: Set<Side>;
  updatedAt: number;
}

const rooms = new Map<string, RoomData>();

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function generateToken(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function serializeRoomPresence(room: RoomData) {
  return {
    senteConnected: Boolean(room.players.sente.socketId),
    goteConnected: Boolean(room.players.gote.socketId),
    senteClaimed: Boolean(room.players.sente.token),
    goteClaimed: Boolean(room.players.gote.token),
  };
}

// Cleanup stale rooms every 30 minutes
setInterval(() => {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [code, room] of rooms.entries()) {
    if (
      room.updatedAt < cutoff &&
      !room.players.sente.socketId &&
      !room.players.gote.socketId
    ) {
      rooms.delete(code);
    }
  }
}, 30 * 60 * 1000);

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: '*' },
    pingInterval: 15000,
    pingTimeout: 20000,
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  const getSocketRole = (room: RoomData, socketId: string): Side | 'spectator' => {
    if (room.players.sente.socketId === socketId) return 'sente';
    if (room.players.gote.socketId === socketId) return 'gote';
    return 'spectator';
  };

  io.on('connection', (socket) => {
    let currentRoomCode: string | null = null;

    socket.on(
      'room:create',
      (
        payload: { preferredSide?: Side | 'random' } | undefined,
        ack?: (res: Record<string, unknown>) => void,
      ) => {
        const code = generateRoomCode();
        const pref = payload?.preferredSide ?? 'sente';
        const creatorSide: Side =
          pref === 'random' ? (Math.random() < 0.5 ? 'sente' : 'gote') : pref;
        const token = generateToken();

        const room: RoomData = {
          code,
          state: createInitialGameState(),
          players: {
            sente: {
              socketId: creatorSide === 'sente' ? socket.id : null,
              token: creatorSide === 'sente' ? token : null,
            },
            gote: {
              socketId: creatorSide === 'gote' ? socket.id : null,
              token: creatorSide === 'gote' ? token : null,
            },
          },
          rematchVotes: new Set(),
          updatedAt: Date.now(),
        };

        rooms.set(code, room);
        currentRoomCode = code;
        socket.join(code);

        const res = {
          ok: true,
          code,
          role: creatorSide,
          token,
          state: room.state,
          presence: serializeRoomPresence(room),
        };
        if (ack) ack(res);
      },
    );

    socket.on(
      'room:join',
      (
        payload: { code: string; token?: string | null },
        ack?: (res: Record<string, unknown>) => void,
      ) => {
        const cleanCode = (payload?.code || '').trim().toUpperCase();
        const room = rooms.get(cleanCode);
        if (!room) {
          if (ack) ack({ ok: false, error: '対局コードが見つかりません' });
          return;
        }

        let assignedRole: Side | 'spectator' = 'spectator';
        let assignedToken = payload?.token || null;

        if (assignedToken && room.players.sente.token === assignedToken) {
          assignedRole = 'sente';
          room.players.sente.socketId = socket.id;
        } else if (assignedToken && room.players.gote.token === assignedToken) {
          assignedRole = 'gote';
          room.players.gote.socketId = socket.id;
        } else if (!room.players.sente.token) {
          assignedRole = 'sente';
          assignedToken = generateToken();
          room.players.sente = { socketId: socket.id, token: assignedToken };
        } else if (!room.players.gote.token) {
          assignedRole = 'gote';
          assignedToken = generateToken();
          room.players.gote = { socketId: socket.id, token: assignedToken };
        }

        currentRoomCode = cleanCode;
        room.updatedAt = Date.now();
        socket.join(cleanCode);

        const presence = serializeRoomPresence(room);
        io.to(cleanCode).emit('room:presence', { presence });

        if (ack) {
          ack({
            ok: true,
            code: cleanCode,
            role: assignedRole,
            token: assignedToken,
            state: room.state,
            presence,
          });
        }
      },
    );

    socket.on(
      'game:move',
      (
        payload: { code: string; move: ShogiMove; expectedPly?: number },
        ack?: (res: { ok: boolean; error?: string }) => void,
      ) => {
        const cleanCode = (payload?.code || currentRoomCode || '').trim().toUpperCase();
        const room = rooms.get(cleanCode);
        if (!room) {
          if (ack) ack({ ok: false, error: '対局室が存在しません' });
          return;
        }
        const role = getSocketRole(room, socket.id);
        if (role !== room.state.turn) {
          if (ack) ack({ ok: false, error: 'あなたの手番ではありません' });
          return;
        }
        if (
          typeof payload.expectedPly === 'number' &&
          payload.expectedPly !== room.state.ply
        ) {
          if (ack) ack({ ok: false, error: '盤面が更新されています' });
          return;
        }
        if (!isMoveLegal(room.state, payload.move)) {
          if (ack) ack({ ok: false, error: '反則手または非合法手です' });
          return;
        }

        room.state = applyShogiMove(room.state, payload.move);
        room.updatedAt = Date.now();
        room.rematchVotes.clear();

        io.to(cleanCode).emit('game:state', {
          state: room.state,
          presence: serializeRoomPresence(room),
        });
        if (ack) ack({ ok: true });
      },
    );

    socket.on('game:resign', (payload: { code?: string }) => {
      const cleanCode = (payload?.code || currentRoomCode || '').trim().toUpperCase();
      const room = rooms.get(cleanCode);
      if (!room) return;
      const role = getSocketRole(room, socket.id);
      if (role !== 'sente' && role !== 'gote') return;
      if (room.state.status !== 'playing') return;

      room.state = resignGame(room.state, role);
      room.updatedAt = Date.now();
      io.to(cleanCode).emit('game:state', {
        state: room.state,
        presence: serializeRoomPresence(room),
      });
    });

    socket.on('game:rematch', (payload: { code?: string }) => {
      const cleanCode = (payload?.code || currentRoomCode || '').trim().toUpperCase();
      const room = rooms.get(cleanCode);
      if (!room) return;
      const role = getSocketRole(room, socket.id);
      if (role !== 'sente' && role !== 'gote') return;

      room.rematchVotes.add(role);
      io.to(cleanCode).emit('room:rematchStatus', {
        votes: Array.from(room.rematchVotes),
      });

      if (room.rematchVotes.size >= 2) {
        const prevSente = room.players.sente;
        const prevGote = room.players.gote;
        room.players.sente = prevGote;
        room.players.gote = prevSente;
        room.state = createInitialGameState();
        room.rematchVotes.clear();
        room.updatedAt = Date.now();

        if (room.players.sente.socketId) {
          io.to(room.players.sente.socketId).emit('room:roleChanged', { role: 'sente' });
        }
        if (room.players.gote.socketId) {
          io.to(room.players.gote.socketId).emit('room:roleChanged', { role: 'gote' });
        }
        io.to(cleanCode).emit('game:state', {
          state: room.state,
          presence: serializeRoomPresence(room),
        });
      }
    });

    socket.on('disconnect', () => {
      if (!currentRoomCode) return;
      const room = rooms.get(currentRoomCode);
      if (!room) return;
      if (room.players.sente.socketId === socket.id) {
        room.players.sente.socketId = null;
      }
      if (room.players.gote.socketId === socket.id) {
        room.players.gote.socketId = null;
      }
      room.updatedAt = Date.now();
      io.to(currentRoomCode).emit('room:presence', {
        presence: serializeRoomPresence(room),
      });
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`KAYA 3D Shogi server running on http://0.0.0.0:${port}`);
  });
}

startServer();
