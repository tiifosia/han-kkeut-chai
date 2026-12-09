import mqtt, { MqttClient } from 'mqtt';
import {
  advanceFromRoundResult,
  applyRoundResult,
  createInitialGameState,
  evaluateRound,
  GameConfig,
  GameState,
  PlayerRole,
  proceedFromSetEnd,
  RoundResult,
} from '../game/rules';
import { makeCommitHash, randomNonce } from './crypto';

export const MQTT_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
] as const;

const NTFY_BASE = 'https://ntfy.sh';

export type ClientMode = 'player' | 'board';

export interface LockStatus {
  set: number;
  round: number;
  lockedA: boolean;
  lockedB: boolean;
}

export interface PendingPick {
  set: number;
  round: number;
  num: number;
  nonce: string;
  hash: string;
}

type WireMessage =
  | { type: 'JOIN_REQ'; senderId: string; requestedRole?: PlayerRole; name?: string; mqttReady?: boolean }
  | {
      type: 'JOIN_ACK';
      targetId: string;
      assignedRole: PlayerRole;
      seq: number;
      state: GameState;
      locks: LockStatus;
      connected: { A: boolean; B: boolean };
      mqttReady?: boolean;
    }
  | { type: 'ROOM_FULL'; targetId: string }
  | { type: 'SYNC_REQ'; senderId: string; mqttReady?: boolean }
  | {
      type: 'STATE_SYNC';
      seq: number;
      state: GameState;
      locks: LockStatus;
      connected: { A: boolean; B: boolean };
      mqttReady?: boolean;
    }
  | { type: 'COMMIT'; senderId: string; role: PlayerRole; set: number; round: number; hash: string }
  | { type: 'REQUEST_REVEAL'; set: number; round: number }
  | { type: 'REVEAL'; senderId: string; role: PlayerRole; set: number; round: number; num: number; nonce: string }
  | { type: 'ROUND_RESOLVED'; seq: number; result: RoundResult; state: GameState; locks: LockStatus }
  | {
      type: 'ACTION';
      senderId: string;
      action: 'NEXT' | 'REMATCH' | 'UPDATE_CONFIG';
      expectedSet?: number;
      expectedRound?: number;
      config?: GameConfig;
    };

interface WireEnvelope {
  mid: string;
  msg: WireMessage;
}

export interface RoomCallbacks {
  onConnectionChange: (status: 'connecting' | 'connected' | 'reconnecting' | 'error', detail?: string) => void;
  onAssignedRole: (role: PlayerRole | 'BOARD') => void;
  onStateSync: (state: GameState, locks: LockStatus, connected: { A: boolean; B: boolean }) => void;
  onRoundResolved: (result: RoundResult, nextState: GameState) => void;
  onRoomFull: () => void;
}

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 5): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
  }
  return code;
}

export function getOrCreateSessionId(roomCode: string): string {
  const key = `hkc_sid_${roomCode}`;
  try {
    const existing = sessionStorage.getItem(key);
    if (existing) return existing;
    const sid = `u_${randomNonce().slice(0, 10)}`;
    sessionStorage.setItem(key, sid);
    return sid;
  } catch {
    return `u_${randomNonce().slice(0, 10)}`;
  }
}

export class RoomClient {
  readonly roomCode: string;
  readonly isCoordinator: boolean;
  readonly senderId: string;
  private callbacks: RoomCallbacks;
  private requestedRole?: PlayerRole;
  private playerName?: string;
  private assignedRole: PlayerRole | 'BOARD' | null = null;

  // Dual transport state: Port-443 ntfy SSE + optional MQTT WSS
  private eventSource: EventSource | null = null;
  private ntfyConnected = false;
  private mqttClient: MqttClient | null = null;
  private mqttConnected = false;
  private peerMqttReady = false;
  private seenMids = new Set<string>();
  private lastAppliedSeq = -1;

  // Coordinator-owned authoritative state
  private coordState: GameState;
  private coordSeq = 0;
  private seats: { A: string | null; B: string | null } = { A: null, B: null };
  private roundCommits: { key: string; A?: string; B?: string } = { key: '' };
  private roundReveals: { key: string; A?: { num: number; nonce: string }; B?: { num: number; nonce: string } } = {
    key: '',
  };

  // Local player pending secret pick
  private pendingPick: PendingPick | null = null;
  private joinTimers: number[] = [];
  private sseReconnectTimer: number | null = null;
  private destroyed = false;

  constructor(options: {
    roomCode: string;
    isCoordinator: boolean;
    mode: ClientMode;
    requestedRole?: PlayerRole;
    playerName?: string;
    initialConfig?: GameConfig;
    callbacks: RoomCallbacks;
  }) {
    this.roomCode = options.roomCode.toUpperCase();
    this.isCoordinator = options.isCoordinator;
    this.senderId = getOrCreateSessionId(this.roomCode);
    this.requestedRole = options.requestedRole;
    this.playerName = options.playerName;
    this.callbacks = options.callbacks;

    const restored = this.loadCoordState();
    if (restored) {
      this.coordState = restored.state;
      this.seats = restored.seats;
      this.coordSeq = restored.seq ?? 1;
    } else {
      this.coordState = createInitialGameState(options.initialConfig);
      if (this.isCoordinator && options.mode === 'player') {
        this.seats.A = this.senderId;
        if (options.playerName) {
          this.coordState.playerNames.A = options.playerName;
        }
      }
    }

    if (this.isCoordinator) {
      this.assignedRole = options.mode === 'board' ? 'BOARD' : 'A';
      this.restorePendingPickIfAny();
    }
  }

  getPendingPick(): PendingPick | null {
    return this.pendingPick;
  }

  async connect(): Promise<void> {
    this.callbacks.onConnectionChange('connecting');

    if (this.isCoordinator && this.assignedRole) {
      this.callbacks.onAssignedRole(this.assignedRole);
      this.callbacks.onStateSync(this.coordState, this.currentLocks(), this.connectedStatus());
    }

    // Start Port-443 HTTPS/SSE channel first (works on every mobile network & firewall)
    this.connectNtfy();

    // Also try MQTT WSS in parallel (unlimited throughput when port 8084/8884 is open)
    this.connectMqtt(0);

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
    }
  }

  retryConnect() {
    if (this.destroyed) return;
    this.callbacks.onConnectionChange('connecting');
    this.closeNtfy();
    this.connectNtfy();
    if (!this.mqttConnected) {
      this.closeMqtt();
      this.connectMqtt(0);
    }
    if (!this.isCoordinator && !this.assignedRole) {
      this.startJoinSchedule();
    } else if (!this.isCoordinator) {
      this.publish({ type: 'SYNC_REQ', senderId: this.senderId, mqttReady: this.mqttConnected }, true);
    }
  }

  private handleOnline = () => {
    if (!this.destroyed) {
      this.retryConnect();
    }
  };

  private handleVisibilityChange = () => {
    if (document.visibilityState === 'visible' && !this.destroyed) {
      if (!this.ntfyConnected || !this.eventSource || this.eventSource.readyState === EventSource.CLOSED) {
        this.closeNtfy();
        this.connectNtfy();
      }
      if (this.mqttClient && !this.mqttClient.connected) {
        this.mqttClient.reconnect();
      }
      if (!this.isCoordinator) {
        if (!this.assignedRole) {
          this.startJoinSchedule();
        } else {
          this.publish({ type: 'SYNC_REQ', senderId: this.senderId, mqttReady: this.mqttConnected }, true);
        }
      }
    }
  };

  private ntfyTopic(): string {
    return `hkc_v2_${this.roomCode.toLowerCase()}`;
  }

  private mqttTopic(): string {
    return `han-kkeut-chai/v2/${this.roomCode}`;
  }

  private emitConnectionStatus() {
    if (this.destroyed) return;
    if (this.ntfyConnected || this.mqttConnected) {
      const via = this.mqttConnected && this.ntfyConnected ? 'dual' : this.ntfyConnected ? 'https' : 'mqtt';
      this.callbacks.onConnectionChange('connected', via);
    } else {
      this.callbacks.onConnectionChange('reconnecting');
    }
  }

  private connectNtfy() {
    if (this.destroyed || typeof EventSource === 'undefined') return;
    this.closeNtfy();

    const url = `${NTFY_BASE}/${this.ntfyTopic()}/sse?since=60s`;
    const es = new EventSource(url);
    this.eventSource = es;

    es.onopen = () => {
      if (this.destroyed || this.eventSource !== es) return;
      this.ntfyConnected = true;
      this.emitConnectionStatus();
      if (!this.isCoordinator && !this.assignedRole) {
        this.startJoinSchedule();
      }
    };

    es.onmessage = (event) => {
      if (this.destroyed || this.eventSource !== es) return;
      try {
        const wrapper = JSON.parse(event.data) as { event?: string; message?: string };
        if (wrapper.event === 'message' && wrapper.message) {
          const env = JSON.parse(wrapper.message) as WireEnvelope;
          this.handleEnvelope(env);
        }
      } catch {
        // Ignore malformed SSE payload
      }
    };

    es.onerror = () => {
      if (this.destroyed || this.eventSource !== es) return;
      this.ntfyConnected = false;
      this.emitConnectionStatus();
      if (es.readyState === EventSource.CLOSED && this.sseReconnectTimer === null) {
        this.sseReconnectTimer = window.setTimeout(() => {
          this.sseReconnectTimer = null;
          if (!this.destroyed) this.connectNtfy();
        }, 2500);
      }
    };
  }

  private closeNtfy() {
    if (this.sseReconnectTimer !== null) {
      window.clearTimeout(this.sseReconnectTimer);
      this.sseReconnectTimer = null;
    }
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this.ntfyConnected = false;
  }

  private connectMqtt(idx: number) {
    if (this.destroyed || idx >= MQTT_BROKERS.length) return;
    this.closeMqtt();

    const url = MQTT_BROKERS[idx];
    // Keep clientId <= 18 chars to strictly satisfy MQTT 3.1.1 23-byte limit
    const clientId = `hk_${randomNonce().slice(0, 12)}`;
    let openedOnce = false;

    let client: MqttClient;
    try {
      client = mqtt.connect(url, {
        clientId,
        clean: true,
        connectTimeout: 4500,
        reconnectPeriod: 3500,
        keepalive: 30,
      });
    } catch {
      return;
    }

    this.mqttClient = client;

    const fallbackTimer = window.setTimeout(() => {
      if (!openedOnce && !this.destroyed && this.mqttClient === client && idx + 1 < MQTT_BROKERS.length) {
        this.connectMqtt(idx + 1);
      }
    }, 5000);

    client.on('connect', () => {
      if (this.destroyed || this.mqttClient !== client) return;
      window.clearTimeout(fallbackTimer);
      openedOnce = true;
      this.mqttConnected = true;
      this.emitConnectionStatus();
      client.subscribe(this.mqttTopic(), { qos: 1 }, () => {
        if (!this.isCoordinator && !this.assignedRole) {
          this.sendJoinRequest();
        }
      });
    });

    client.on('close', () => {
      if (this.mqttClient === client) {
        this.mqttConnected = false;
        this.emitConnectionStatus();
      }
    });

    client.on('error', () => {
      if (!openedOnce && !this.destroyed && this.mqttClient === client && idx + 1 < MQTT_BROKERS.length) {
        window.clearTimeout(fallbackTimer);
        this.connectMqtt(idx + 1);
      }
    });

    client.on('message', (_topic, payload) => {
      if (this.destroyed || this.mqttClient !== client) return;
      try {
        const env = JSON.parse(payload.toString()) as WireEnvelope;
        this.handleEnvelope(env);
      } catch {
        // Ignore malformed message
      }
    });
  }

  private closeMqtt() {
    if (this.mqttClient) {
      try {
        this.mqttClient.end(true);
      } catch {
        // Ignore
      }
      this.mqttClient = null;
    }
    this.mqttConnected = false;
  }

  private rememberMid(mid: string): boolean {
    if (this.seenMids.has(mid)) return false;
    this.seenMids.add(mid);
    if (this.seenMids.size > 400) {
      const first = this.seenMids.values().next().value;
      if (first) this.seenMids.delete(first);
    }
    return true;
  }

  private publish(msg: WireMessage, forceNtfy = false) {
    if (this.destroyed) return;
    const mid = `m_${randomNonce().slice(0, 10)}`;
    this.rememberMid(mid);
    const body = JSON.stringify({ mid, msg } satisfies WireEnvelope);

    const bothHaveMqtt = this.mqttConnected && this.peerMqttReady;

    if (this.mqttClient && this.mqttConnected) {
      try {
        this.mqttClient.publish(this.mqttTopic(), body, { qos: 1 });
      } catch {
        // Ignore and rely on port-443 ntfy
      }
    }

    // Always publish over standard port-443 HTTPS unless both peers have confirmed MQTT
    if (forceNtfy || !bothHaveMqtt) {
      this.postToNtfy(body);
    }
  }

  private postToNtfy(body: string, attempt = 0) {
    fetch(`${NTFY_BASE}/${this.ntfyTopic()}`, {
      method: 'POST',
      body,
    })
      .then((res) => {
        if (res.status === 429 && attempt < 2 && !this.destroyed) {
          window.setTimeout(() => this.postToNtfy(body, attempt + 1), 1600 * (attempt + 1));
        }
      })
      .catch(() => {
        if (attempt < 1 && !this.destroyed) {
          window.setTimeout(() => this.postToNtfy(body, attempt + 1), 1500);
        }
      });
  }

  private sendJoinRequest() {
    if (this.assignedRole || this.destroyed) return;
    this.publish(
      {
        type: 'JOIN_REQ',
        senderId: this.senderId,
        requestedRole: this.requestedRole,
        name: this.playerName,
        mqttReady: this.mqttConnected,
      },
      true
    );
  }

  private startJoinSchedule() {
    this.stopJoinSchedule();
    this.sendJoinRequest();
    const delays = [2500, 5500, 9500, 14500, 21000];
    for (const ms of delays) {
      const t = window.setTimeout(() => {
        if (!this.assignedRole && !this.destroyed) {
          this.sendJoinRequest();
        }
      }, ms);
      this.joinTimers.push(t);
    }
  }

  private stopJoinSchedule() {
    for (const t of this.joinTimers) {
      window.clearTimeout(t);
    }
    this.joinTimers = [];
  }

  private roundKey(set: number, round: number): string {
    return `${set}:${round}`;
  }

  private currentLocks(): LockStatus {
    const key = this.roundKey(this.coordState.currentSet, this.coordState.currentRound);
    if (this.roundCommits.key !== key) {
      return {
        set: this.coordState.currentSet,
        round: this.coordState.currentRound,
        lockedA: false,
        lockedB: false,
      };
    }
    return {
      set: this.coordState.currentSet,
      round: this.coordState.currentRound,
      lockedA: Boolean(this.roundCommits.A),
      lockedB: Boolean(this.roundCommits.B),
    };
  }

  private connectedStatus(): { A: boolean; B: boolean } {
    return {
      A: Boolean(this.seats.A),
      B: Boolean(this.seats.B),
    };
  }

  private saveCoordState() {
    if (!this.isCoordinator) return;
    try {
      sessionStorage.setItem(
        `hkc_coord_${this.roomCode}`,
        JSON.stringify({ state: this.coordState, seats: this.seats, seq: this.coordSeq })
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  private loadCoordState(): {
    state: GameState;
    seats: { A: string | null; B: string | null };
    seq?: number;
  } | null {
    if (!this.isCoordinator) return null;
    try {
      const raw = sessionStorage.getItem(`hkc_coord_${this.roomCode}`);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  private broadcastStateSync(forceNtfy = false) {
    if (!this.isCoordinator) return;
    this.coordSeq += 1;
    this.saveCoordState();
    const locks = this.currentLocks();
    const connected = this.connectedStatus();
    this.publish(
      {
        type: 'STATE_SYNC',
        seq: this.coordSeq,
        state: this.coordState,
        locks,
        connected,
        mqttReady: this.mqttConnected,
      },
      forceNtfy
    );
    this.callbacks.onStateSync(this.coordState, locks, connected);
  }

  private handleEnvelope(env: WireEnvelope) {
    if (this.destroyed || !env || !env.mid || !env.msg) return;
    if (!this.rememberMid(env.mid)) return;
    this.handleMessage(env.msg);
  }

  private handleMessage(msg: WireMessage) {
    if (this.destroyed) return;

    if ('mqttReady' in msg && msg.mqttReady !== undefined) {
      if (msg.type === 'JOIN_REQ' && this.isCoordinator) {
        this.peerMqttReady = Boolean(msg.mqttReady);
      } else if ((msg.type === 'JOIN_ACK' || msg.type === 'STATE_SYNC') && !this.isCoordinator) {
        this.peerMqttReady = Boolean(msg.mqttReady);
      }
    }

    if (this.isCoordinator) {
      this.handleCoordinatorMessage(msg);
      return;
    }

    switch (msg.type) {
      case 'JOIN_ACK': {
        if (msg.targetId === this.senderId) {
          this.assignedRole = msg.assignedRole;
          this.stopJoinSchedule();
          this.restorePendingPickIfAny();
          this.callbacks.onAssignedRole(msg.assignedRole);
          if (msg.seq >= this.lastAppliedSeq) {
            this.lastAppliedSeq = msg.seq;
            this.callbacks.onStateSync(msg.state, msg.locks, msg.connected);
            this.maybeSendRevealIfBothLocked(msg.locks);
          }
        }
        break;
      }
      case 'ROOM_FULL': {
        if (msg.targetId === this.senderId) {
          this.stopJoinSchedule();
          this.callbacks.onRoomFull();
        }
        break;
      }
      case 'STATE_SYNC': {
        if (this.assignedRole !== null && msg.seq >= this.lastAppliedSeq) {
          this.lastAppliedSeq = msg.seq;
          this.callbacks.onStateSync(msg.state, msg.locks, msg.connected);
          this.maybeSendRevealIfBothLocked(msg.locks);
        }
        break;
      }
      case 'REQUEST_REVEAL': {
        this.sendRevealFor(msg.set, msg.round);
        break;
      }
      case 'ROUND_RESOLVED': {
        if (this.assignedRole !== null && msg.seq > this.lastAppliedSeq) {
          this.lastAppliedSeq = msg.seq;
          this.pendingPick = null;
          this.clearPendingPickStorage();
          this.callbacks.onRoundResolved(msg.result, msg.state);
        }
        break;
      }
    }
  }

  private handleCoordinatorMessage(msg: WireMessage) {
    switch (msg.type) {
      case 'JOIN_REQ': {
        let assigned: PlayerRole | null = null;
        if (this.seats.A === msg.senderId) {
          assigned = 'A';
        } else if (this.seats.B === msg.senderId) {
          assigned = 'B';
        } else if (msg.requestedRole === 'A' && !this.seats.A) {
          assigned = 'A';
        } else if (msg.requestedRole === 'B' && !this.seats.B) {
          assigned = 'B';
        } else if (!msg.requestedRole) {
          if (!this.seats.B) assigned = 'B';
          else if (!this.seats.A) assigned = 'A';
        }

        if (!assigned) {
          this.publish({ type: 'ROOM_FULL', targetId: msg.senderId }, true);
          return;
        }

        this.seats[assigned] = msg.senderId;
        if (msg.name && msg.name.trim()) {
          this.coordState = {
            ...this.coordState,
            playerNames: {
              ...this.coordState.playerNames,
              [assigned]: msg.name.trim().slice(0, 12),
            },
          };
        }

        if (this.seats.A && this.seats.B && this.coordState.phase === 'waiting_join') {
          this.coordState = {
            ...this.coordState,
            phase: 'choosing',
          };
        }

        this.coordSeq += 1;
        this.saveCoordState();
        const locks = this.currentLocks();
        const connected = this.connectedStatus();

        // Bundle state inside JOIN_ACK so guest enters in 1 round-trip!
        this.publish(
          {
            type: 'JOIN_ACK',
            targetId: msg.senderId,
            assignedRole: assigned,
            seq: this.coordSeq,
            state: this.coordState,
            locks,
            connected,
            mqttReady: this.mqttConnected,
          },
          true
        );

        // Also update local UI and any other connected client (e.g. Board mode's other player)
        this.callbacks.onStateSync(this.coordState, locks, connected);
        if (this.assignedRole === 'BOARD' && this.seats.A && this.seats.B) {
          this.publish(
            {
              type: 'STATE_SYNC',
              seq: this.coordSeq,
              state: this.coordState,
              locks,
              connected,
              mqttReady: this.mqttConnected,
            },
            true
          );
        }
        break;
      }

      case 'SYNC_REQ': {
        this.broadcastStateSync(true);
        break;
      }

      case 'COMMIT': {
        this.processCommit(msg.role, msg.set, msg.round, msg.hash);
        break;
      }

      case 'REVEAL': {
        this.processReveal(msg.role, msg.set, msg.round, msg.num, msg.nonce);
        break;
      }

      case 'ACTION': {
        this.processAction(msg);
        break;
      }
    }
  }

  private processCommit(role: PlayerRole, set: number, round: number, hash: string) {
    if (this.coordState.phase !== 'choosing') return;
    if (set !== this.coordState.currentSet || round !== this.coordState.currentRound) return;
    const key = this.roundKey(set, round);
    if (this.roundCommits.key !== key) {
      this.roundCommits = { key };
      this.roundReveals = { key };
    }
    this.roundCommits[role] = hash;

    const locks = this.currentLocks();
    this.broadcastStateSync();

    if (locks.lockedA && locks.lockedB) {
      this.publish({ type: 'REQUEST_REVEAL', set, round });
      if (this.pendingPick && (this.assignedRole === 'A' || this.assignedRole === 'B')) {
        this.processReveal(
          this.assignedRole,
          this.pendingPick.set,
          this.pendingPick.round,
          this.pendingPick.num,
          this.pendingPick.nonce
        );
      }
    }
  }

  private processReveal(role: PlayerRole, set: number, round: number, num: number, nonce: string) {
    if (this.coordState.phase !== 'choosing') return;
    if (set !== this.coordState.currentSet || round !== this.coordState.currentRound) return;
    const key = this.roundKey(set, round);
    if (this.roundCommits.key !== key) return;

    const expectedHash = this.roundCommits[role];
    if (!expectedHash) return;

    makeCommitHash(set, round, num, nonce).then((computed) => {
      if (this.destroyed || this.coordState.phase !== 'choosing') return;
      if (this.roundCommits.key !== key) return;
      if (computed !== expectedHash) return;
      if (this.roundReveals.key !== key) {
        this.roundReveals = { key };
      }
      this.roundReveals[role] = { num, nonce };

      if (this.roundReveals.A && this.roundReveals.B) {
        const numA = this.roundReveals.A.num;
        const numB = this.roundReveals.B.num;
        this.roundCommits = { key: '' };
        this.roundReveals = { key: '' };

        const result = evaluateRound(numA, numB, set, round, this.coordState.isSuddenDeath);
        this.coordState = applyRoundResult(this.coordState, result);
        this.coordSeq += 1;
        this.pendingPick = null;
        this.clearPendingPickStorage();
        this.saveCoordState();

        const emptyLocks = this.currentLocks();
        this.publish({
          type: 'ROUND_RESOLVED',
          seq: this.coordSeq,
          result,
          state: this.coordState,
          locks: emptyLocks,
        });
        this.callbacks.onRoundResolved(result, this.coordState);
      }
    });
  }

  private processAction(msg: Extract<WireMessage, { type: 'ACTION' }>) {
    if (msg.action === 'UPDATE_CONFIG' && msg.config) {
      if (
        this.coordState.phase === 'waiting_join' ||
        (this.coordState.currentSet === 1 &&
          this.coordState.currentRound === 1 &&
          this.coordState.history.length === 0)
      ) {
        this.coordState = {
          ...this.coordState,
          config: msg.config,
        };
        this.broadcastStateSync();
      }
      return;
    }

    if (msg.action === 'NEXT') {
      if (
        msg.expectedSet !== undefined &&
        msg.expectedRound !== undefined &&
        (msg.expectedSet !== this.coordState.currentSet || msg.expectedRound !== this.coordState.currentRound)
      ) {
        return;
      }

      if (this.coordState.phase === 'round_result') {
        this.coordState = advanceFromRoundResult(this.coordState);
        this.broadcastStateSync();
      } else if (this.coordState.phase === 'set_end') {
        this.coordState = proceedFromSetEnd(this.coordState);
        this.broadcastStateSync();
      }
      return;
    }

    if (msg.action === 'REMATCH') {
      if (this.coordState.phase !== 'game_end') return;
      this.roundCommits = { key: '' };
      this.roundReveals = { key: '' };
      this.coordState = createInitialGameState(
        this.coordState.config,
        this.coordState.playerNames,
        this.seats.A && this.seats.B ? 'choosing' : 'waiting_join'
      );
      this.broadcastStateSync();
    }
  }

  async submitChoice(num: number, set: number, round: number): Promise<void> {
    if (this.assignedRole !== 'A' && this.assignedRole !== 'B') return;
    const nonce = randomNonce();
    const hash = await makeCommitHash(set, round, num, nonce);
    this.pendingPick = { set, round, num, nonce, hash };
    this.savePendingPickStorage();

    if (this.isCoordinator) {
      this.processCommit(this.assignedRole, set, round, hash);
      return;
    }

    this.publish({
      type: 'COMMIT',
      senderId: this.senderId,
      role: this.assignedRole,
      set,
      round,
      hash,
    });
  }

  private maybeSendRevealIfBothLocked(locks: LockStatus) {
    if (locks.lockedA && locks.lockedB) {
      this.sendRevealFor(locks.set, locks.round);
    }
  }

  private sendRevealFor(set: number, round: number) {
    if (
      !this.pendingPick ||
      (this.assignedRole !== 'A' && this.assignedRole !== 'B') ||
      this.pendingPick.set !== set ||
      this.pendingPick.round !== round
    ) {
      return;
    }

    if (this.isCoordinator) {
      this.processReveal(
        this.assignedRole,
        set,
        round,
        this.pendingPick.num,
        this.pendingPick.nonce
      );
      return;
    }

    this.publish({
      type: 'REVEAL',
      senderId: this.senderId,
      role: this.assignedRole,
      set,
      round,
      num: this.pendingPick.num,
      nonce: this.pendingPick.nonce,
    });
  }

  private savePendingPickStorage() {
    if (!this.pendingPick) return;
    try {
      sessionStorage.setItem(`hkc_pick_${this.roomCode}`, JSON.stringify(this.pendingPick));
    } catch {
      // Ignore
    }
  }

  private clearPendingPickStorage() {
    try {
      sessionStorage.removeItem(`hkc_pick_${this.roomCode}`);
    } catch {
      // Ignore
    }
  }

  private restorePendingPickIfAny() {
    try {
      const raw = sessionStorage.getItem(`hkc_pick_${this.roomCode}`);
      if (!raw) return;
      this.pendingPick = JSON.parse(raw) as PendingPick;
    } catch {
      // Ignore
    }
  }

  updateConfig(config: GameConfig) {
    const action: Extract<WireMessage, { type: 'ACTION' }> = {
      type: 'ACTION',
      senderId: this.senderId,
      action: 'UPDATE_CONFIG',
      config,
    };
    if (this.isCoordinator) {
      this.processAction(action);
    } else {
      this.publish(action);
    }
  }

  requestNext(expectedSet: number, expectedRound: number) {
    const action: Extract<WireMessage, { type: 'ACTION' }> = {
      type: 'ACTION',
      senderId: this.senderId,
      action: 'NEXT',
      expectedSet,
      expectedRound,
    };
    if (this.isCoordinator) {
      this.processAction(action);
    } else {
      this.publish(action);
    }
  }

  requestRematch() {
    const action: Extract<WireMessage, { type: 'ACTION' }> = {
      type: 'ACTION',
      senderId: this.senderId,
      action: 'REMATCH',
    };
    if (this.isCoordinator) {
      this.processAction(action);
    } else {
      this.publish(action);
    }
  }

  destroy() {
    this.destroyed = true;
    this.stopJoinSchedule();
    this.closeNtfy();
    this.closeMqtt();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
    }
  }
}
