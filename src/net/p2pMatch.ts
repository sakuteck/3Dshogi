import {
  applyShogiMove,
  createInitialGameState,
  isMoveLegal,
  resignGame,
} from '../shogi/rules';
import type { GameState, ShogiMove, Side } from '../shogi/types';

export type P2PConnectionStatus =
  | 'idle'
  | 'gathering'
  | 'waiting_answer'
  | 'waiting_host'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'error';

export type P2PMessage =
  | {
      type: 'init';
      state: GameState;
      hostSide: Side;
      guestSide: Side;
      rematchVotes: Side[];
    }
  | {
      type: 'state';
      state: GameState;
      rematchVotes: Side[];
    }
  | {
      type: 'move_req';
      move: ShogiMove;
      expectedPly: number;
    }
  | {
      type: 'resign_req';
    }
  | {
      type: 'rematch_vote';
    }
  | {
      type: 'rematch_status';
      votes: Side[];
    }
  | {
      type: 'role_swap';
      hostSide: Side;
      guestSide: Side;
      state: GameState;
    }
  | {
      type: 'error';
      message: string;
    };

export interface P2PSignalPayload {
  v: 1;
  sdp: RTCSessionDescriptionInit;
  hostSide?: Side;
}

export interface P2PSessionCallbacks {
  onStatusChange: (status: P2PConnectionStatus, detail?: string) => void;
  onStateSync: (state: GameState, mySide: Side, peerConnected: boolean) => void;
  onRematchVotes: (votes: Side[]) => void;
  onRoleSwap: (mySide: Side, state: GameState) => void;
  onError: (message: string) => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function encodeSignalToken(
  prefix: 'KAYA-I' | 'KAYA-A',
  payload: P2PSignalPayload,
): Promise<string> {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      writer.write(jsonBytes);
      writer.close();
      const compressed = await new Response(cs.readable).arrayBuffer();
      return `${prefix}1:${bytesToBase64Url(new Uint8Array(compressed))}`;
    } catch {
      // Fall back to uncompressed base64url if deflate fails
    }
  }
  return `${prefix}0:${bytesToBase64Url(jsonBytes)}`;
}

export async function decodeSignalToken(
  raw: string,
  expectedKind: 'invite' | 'answer',
): Promise<P2PSignalPayload> {
  let clean = raw.trim();
  // Also allow pasting full invite URL (?p2p=...)
  if (clean.includes('p2p=')) {
    try {
      const u = new URL(clean);
      const p = u.searchParams.get('p2p');
      if (p) clean = p.trim();
    } catch {
      const match = clean.match(/p2p=([^&\s]+)/);
      if (match) clean = decodeURIComponent(match[1]);
    }
  }

  const expectedPrefix = expectedKind === 'invite' ? 'KAYA-I' : 'KAYA-A';
  const wrongPrefix = expectedKind === 'invite' ? 'KAYA-A' : 'KAYA-I';

  if (clean.startsWith(wrongPrefix)) {
    throw new Error(
      expectedKind === 'invite'
        ? 'これは「参加返答コード」です。相手から届いた「招待コード」を入力してください。'
        : 'これは「招待コード」です。相手から返ってきた「参加返答コード」を入力してください。',
    );
  }

  const match = clean.match(/^(KAYA-[IA])([01]):([A-Za-z0-9\-_]+)$/);
  if (!match || match[1] !== expectedPrefix) {
    throw new Error(
      expectedKind === 'invite'
        ? '招待コードの形式が正しくありません（KAYA-I... で始まる文字列が必要です）。'
        : '参加返答コードの形式が正しくありません（KAYA-A... で始まる文字列が必要です）。',
    );
  }

  const compressed = match[2] === '1';
  const rawBytes = base64UrlToBytes(match[3]);

  let decodedStr: string;
  if (compressed) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('お使いのブラウザは圧縮信号の展開に対応していません。');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(rawBytes as BufferSource);
    writer.close();
    const outBuf = await new Response(ds.readable).arrayBuffer();
    decodedStr = new TextDecoder().decode(outBuf);
  } else {
    decodedStr = new TextDecoder().decode(rawBytes);
  }

  const parsed = JSON.parse(decodedStr) as P2PSignalPayload;
  if (!parsed || parsed.v !== 1 || !parsed.sdp?.sdp || !parsed.sdp?.type) {
    throw new Error('通信コードの内容が破損しています。再発行してください。');
  }
  return parsed;
}

function waitForIceGatheringComplete(
  pc: RTCPeerConnection,
  timeoutMs = 2600,
): Promise<void> {
  if (pc.iceGatheringState === 'complete') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    let hasSrflx = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', onState);
      pc.removeEventListener('icecandidate', onCand);
      resolve();
    };

    const timer = window.setTimeout(finish, timeoutMs);

    const onState = () => {
      if (pc.iceGatheringState === 'complete') {
        finish();
      }
    };

    const onCand = (e: RTCPeerConnectionIceEvent) => {
      if (!e.candidate) {
        finish();
        return;
      }
      if (e.candidate.candidate.includes('typ srflx')) {
        hasSrflx = true;
        // Wait briefly for any secondary STUN candidate then wrap up quickly
        window.setTimeout(() => {
          if (hasSrflx) finish();
        }, 280);
      }
    };

    pc.addEventListener('icegatheringstatechange', onState);
    pc.addEventListener('icecandidate', onCand);
  });
}

export class P2PShogiSession {
  private pc: RTCPeerConnection;
  private dc: RTCDataChannel | null = null;
  private callbacks: P2PSessionCallbacks;
  private isHost: boolean;
  private mySide: Side = 'sente';
  private hostSide: Side = 'sente';
  private guestSide: Side = 'gote';
  private state: GameState = createInitialGameState();
  private rematchVotes = new Set<Side>();
  private connectTimeoutId: number | null = null;
  private closed = false;

  constructor(isHost: boolean, callbacks: P2PSessionCallbacks) {
    this.isHost = isHost;
    this.callbacks = callbacks;
    this.pc = new RTCPeerConnection(RTC_CONFIG);

    this.pc.oniceconnectionstatechange = () => {
      if (this.closed) return;
      const st = this.pc.iceConnectionState;
      if (st === 'failed') {
        this.clearConnectTimeout();
        this.callbacks.onStatusChange(
          'error',
          'P2P接続に失敗しました（ルーターやファイアウォールで制限されている可能性があります）。',
        );
        this.callbacks.onError('P2P接続に失敗しました。もう一度コードを発行してお試しください。');
      } else if (st === 'disconnected' || st === 'closed') {
        if (this.dc?.readyState !== 'open') {
          this.callbacks.onStatusChange('disconnected', '相手の通信が切断されました');
          this.callbacks.onStateSync(this.state, this.mySide, false);
        }
      }
    };
  }

  private clearConnectTimeout() {
    if (this.connectTimeoutId !== null) {
      clearTimeout(this.connectTimeoutId);
      this.connectTimeoutId = null;
    }
  }

  private startConnectTimeout(ms = 18000) {
    this.clearConnectTimeout();
    this.connectTimeoutId = window.setTimeout(() => {
      if (this.closed) return;
      if (this.dc?.readyState !== 'open') {
        this.callbacks.onStatusChange(
          'error',
          '接続がタイムアウトしました。コードの有効期限切れか通信経路が遮断されています。',
        );
        this.callbacks.onError('P2P接続がタイムアウトしました。');
      }
    }, ms);
  }

  private attachDataChannel(channel: RTCDataChannel) {
    this.dc = channel;

    channel.onopen = () => {
      if (this.closed) return;
      this.clearConnectTimeout();
      this.callbacks.onStatusChange('connected', 'P2P直接接続が確立しました（サーバーレス）');
      if (this.isHost) {
        this.send({
          type: 'init',
          state: this.state,
          hostSide: this.hostSide,
          guestSide: this.guestSide,
          rematchVotes: Array.from(this.rematchVotes),
        });
        this.callbacks.onStateSync(this.state, this.mySide, true);
      }
    };

    channel.onclose = () => {
      if (this.closed) return;
      this.clearConnectTimeout();
      this.callbacks.onStatusChange('disconnected', '相手が対局室から退出しました');
      this.callbacks.onStateSync(this.state, this.mySide, false);
    };

    channel.onerror = () => {
      if (this.closed) return;
      this.callbacks.onError('P2Pデータ通信でエラーが発生しました');
    };

    channel.onmessage = (ev) => {
      if (this.closed) return;
      try {
        const msg = JSON.parse(String(ev.data)) as P2PMessage;
        this.handleMessage(msg);
      } catch {
        // Ignore malformed packets
      }
    };
  }

  private send(msg: P2PMessage) {
    if (this.dc && this.dc.readyState === 'open') {
      this.dc.send(JSON.stringify(msg));
    }
  }

  private handleMessage(msg: P2PMessage) {
    if (this.isHost) {
      switch (msg.type) {
        case 'move_req': {
          if (this.state.status !== 'playing') return;
          if (this.state.turn !== this.guestSide) {
            this.send({ type: 'error', message: '現在はあなたの手番ではありません' });
            return;
          }
          if (msg.expectedPly !== this.state.ply) {
            this.send({ type: 'error', message: '盤面状態が一致しません。再同期します' });
            this.send({
              type: 'state',
              state: this.state,
              rematchVotes: Array.from(this.rematchVotes),
            });
            return;
          }
          if (!isMoveLegal(this.state, msg.move)) {
            this.send({ type: 'error', message: '反則手または非合法手です' });
            return;
          }
          this.state = applyShogiMove(this.state, msg.move);
          this.rematchVotes.clear();
          this.send({
            type: 'state',
            state: this.state,
            rematchVotes: [],
          });
          this.callbacks.onStateSync(this.state, this.mySide, true);
          this.callbacks.onRematchVotes([]);
          break;
        }
        case 'resign_req': {
          if (this.state.status !== 'playing') return;
          this.state = resignGame(this.state, this.guestSide);
          this.send({
            type: 'state',
            state: this.state,
            rematchVotes: Array.from(this.rematchVotes),
          });
          this.callbacks.onStateSync(this.state, this.mySide, true);
          break;
        }
        case 'rematch_vote': {
          this.applyRematchVote(this.guestSide);
          break;
        }
      }
      return;
    }

    // Guest side receives authoritative updates from Host
    switch (msg.type) {
      case 'init': {
        this.hostSide = msg.hostSide;
        this.guestSide = msg.guestSide;
        this.mySide = msg.guestSide;
        this.state = msg.state;
        this.rematchVotes = new Set(msg.rematchVotes);
        this.callbacks.onStateSync(this.state, this.mySide, true);
        this.callbacks.onRematchVotes(msg.rematchVotes);
        break;
      }
      case 'state': {
        this.state = msg.state;
        this.rematchVotes = new Set(msg.rematchVotes);
        this.callbacks.onStateSync(this.state, this.mySide, true);
        this.callbacks.onRematchVotes(msg.rematchVotes);
        break;
      }
      case 'rematch_status': {
        this.rematchVotes = new Set(msg.votes);
        this.callbacks.onRematchVotes(msg.votes);
        break;
      }
      case 'role_swap': {
        this.hostSide = msg.hostSide;
        this.guestSide = msg.guestSide;
        this.mySide = msg.guestSide;
        this.state = msg.state;
        this.rematchVotes.clear();
        this.callbacks.onRoleSwap(this.mySide, this.state);
        this.callbacks.onStateSync(this.state, this.mySide, true);
        this.callbacks.onRematchVotes([]);
        break;
      }
      case 'error': {
        this.callbacks.onError(msg.message);
        break;
      }
    }
  }

  private applyRematchVote(side: Side) {
    this.rematchVotes.add(side);
    const votes = Array.from(this.rematchVotes);
    this.callbacks.onRematchVotes(votes);
    this.send({ type: 'rematch_status', votes });

    if (this.rematchVotes.size >= 2) {
      const prevHost = this.hostSide;
      this.hostSide = this.guestSide;
      this.guestSide = prevHost;
      this.mySide = this.hostSide;
      this.state = createInitialGameState();
      this.rematchVotes.clear();

      this.send({
        type: 'role_swap',
        hostSide: this.hostSide,
        guestSide: this.guestSide,
        state: this.state,
      });
      this.callbacks.onRoleSwap(this.mySide, this.state);
      this.callbacks.onStateSync(this.state, this.mySide, true);
      this.callbacks.onRematchVotes([]);
    }
  }

  /** Step 1 (Host): Create WebRTC Offer + gather STUN candidates -> return compact Invite Token */
  public async createInvite(preferredSide: Side | 'random'): Promise<{
    inviteToken: string;
    mySide: Side;
    initialState: GameState;
  }> {
    this.callbacks.onStatusChange('gathering', '通信経路（STUN）を収集中...');
    this.hostSide =
      preferredSide === 'random'
        ? Math.random() < 0.5
          ? 'sente'
          : 'gote'
        : preferredSide;
    this.guestSide = this.hostSide === 'sente' ? 'gote' : 'sente';
    this.mySide = this.hostSide;
    this.state = createInitialGameState();

    const dc = this.pc.createDataChannel('kaya-shogi', { ordered: true });
    this.attachDataChannel(dc);

    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    await waitForIceGatheringComplete(this.pc);

    if (!this.pc.localDescription) {
      throw new Error('招待コードの生成に失敗しました');
    }

    const inviteToken = await encodeSignalToken('KAYA-I', {
      v: 1,
      sdp: {
        type: this.pc.localDescription.type,
        sdp: this.pc.localDescription.sdp,
      },
      hostSide: this.hostSide,
    });

    this.callbacks.onStatusChange('waiting_answer', '相手の参加返答コードの入力待ちです');
    return { inviteToken, mySide: this.mySide, initialState: this.state };
  }

  /** Step 2 (Guest): Accept Invite Token -> generate Answer Token */
  public async acceptInvite(rawInvite: string): Promise<{
    answerToken: string;
    mySide: Side;
  }> {
    const payload = await decodeSignalToken(rawInvite, 'invite');
    this.callbacks.onStatusChange('gathering', '返信コードを生成中...');

    this.hostSide = payload.hostSide === 'gote' ? 'gote' : 'sente';
    this.guestSide = this.hostSide === 'sente' ? 'gote' : 'sente';
    this.mySide = this.guestSide;

    this.pc.ondatachannel = (ev) => {
      this.attachDataChannel(ev.channel);
    };

    await this.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await waitForIceGatheringComplete(this.pc);

    if (!this.pc.localDescription) {
      throw new Error('参加返答コードの生成に失敗しました');
    }

    const answerToken = await encodeSignalToken('KAYA-A', {
      v: 1,
      sdp: {
        type: this.pc.localDescription.type,
        sdp: this.pc.localDescription.sdp,
      },
    });

    this.callbacks.onStatusChange(
      'waiting_host',
      '生成された返答コードをホストに送ってください。承認され次第すぐに対局が始まります。',
    );
    return { answerToken, mySide: this.mySide };
  }

  /** Step 3 (Host): Apply Guest's Answer Token to open direct P2P channel */
  public async applyAnswer(rawAnswer: string): Promise<void> {
    const payload = await decodeSignalToken(rawAnswer, 'answer');
    this.callbacks.onStatusChange('connecting', 'P2P直接通信を確立中...');
    this.startConnectTimeout(18000);
    await this.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
  }

  public submitMove(move: ShogiMove, expectedPly: number): { ok: boolean; error?: string } {
    if (this.dc?.readyState !== 'open') {
      return { ok: false, error: '相手とのP2P接続が確立していません' };
    }
    if (this.isHost) {
      if (this.state.status !== 'playing') return { ok: false, error: '対局は終了しています' };
      if (this.state.turn !== this.mySide) return { ok: false, error: 'あなたの手番ではありません' };
      if (expectedPly !== this.state.ply) return { ok: false, error: '盤面が更新されています' };
      if (!isMoveLegal(this.state, move)) return { ok: false, error: '反則手または非合法手です' };

      this.state = applyShogiMove(this.state, move);
      this.rematchVotes.clear();
      this.send({ type: 'state', state: this.state, rematchVotes: [] });
      this.callbacks.onStateSync(this.state, this.mySide, true);
      this.callbacks.onRematchVotes([]);
      return { ok: true };
    }

    this.send({ type: 'move_req', move, expectedPly });
    return { ok: true };
  }

  public resign() {
    if (this.dc?.readyState !== 'open' || this.state.status !== 'playing') return;
    if (this.isHost) {
      this.state = resignGame(this.state, this.mySide);
      this.send({
        type: 'state',
        state: this.state,
        rematchVotes: Array.from(this.rematchVotes),
      });
      this.callbacks.onStateSync(this.state, this.mySide, true);
    } else {
      this.send({ type: 'resign_req' });
    }
  }

  public voteRematch() {
    if (this.dc?.readyState !== 'open') return;
    if (this.isHost) {
      this.applyRematchVote(this.mySide);
    } else {
      this.send({ type: 'rematch_vote' });
    }
  }

  public getMySide(): Side {
    return this.mySide;
  }

  public dispose() {
    this.closed = true;
    this.clearConnectTimeout();
    try {
      this.dc?.close();
    } catch {}
    try {
      this.pc.close();
    } catch {}
    this.dc = null;
  }
}
