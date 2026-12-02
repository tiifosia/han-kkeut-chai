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
  'wss://test.mosquitto.org:8081/mqtt',
] as const;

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
  | { type: 'JOIN_REQ'; senderId: string; requestedRole?: PlayerRole; name?: string }
  | { type: 'JOIN_ACK'; targetId: string; assignedRole: PlayerRole }
  | { type: 'ROOM_FULL'; targetId: string }
  | { type: 'SYNC_REQ'; senderId: string }
  | { type: 'STATE_SYNC'; state: GameState; locks: LockStatus; connected: { A: boolean; B: boolean } }
  | { type: 'COMMIT'; senderId: string; role: PlayerRole; set: number; round: number; hash: string }
  | { type: 'LOCK_STATUS'; locks: LockStatus }
  | { type: 'REQUEST_REVEAL'; set: number; round: number }
  | { type: 'REVEAL'; senderId: string; role: PlayerRole; set: number; round: number; num: number; nonce: string }
  | { type: 'ROUND_RESOLVED'; result: RoundResult; state: GameState; locks: LockStatus }
  | { type: 'ACTION'; senderId: string; action: 'NEXT' | 'REMATCH' | 'UPDATE_CONFIG'; expectedSet?: number; expectedRound?: number; config?: GameConfig }
  | { type: 'PING'; senderId: string; role: PlayerRole | 'BOARD' };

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
    const sid = `u_${randomNonce()}`;
    sessionStorage.setItem(key, sid);
    return sid;
  } catch {
    return `u_${randomNonce()}`;
  }
}

export class RoomClient {
  readonly roomCode: string;
  readonly isCoordinator: boolean;
  readonly senderId: string;
  private brokerIdx: number;
  private client: MqttClient | null = null;
  private callbacks: RoomCallbacks;
  private requestedRole?: PlayerRole;
  private playerName?: string;
  private assignedRole: PlayerRole | 'BOARD' | null = null;

  // Coordinator-owned authoritative state
  private coordState: GameState;
  private seats: { A: string | null; B: string | null } = { A: null, B: null };
  private lastSeen: { A: number; B: number } = { A: 0, B: 0 };
  private roundCommits: { key: string; A?: string; B?: string } = { key: '' };
  private roundReveals: { key: string; A?: { num: number; nonce: string }; B?: { num: number; nonce: string } } = { key: '' };

  // Local player pending secret pick
  private pendingPick: PendingPick | null = null;
  private joinTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private destroyed = false;

  constructor(options: {
    roomCode: string;
    isCoordinator: boolean;
    mode: ClientMode;
    brokerIdx?: number;
    requestedRole?: PlayerRole;
    playerName?: string;
    initialConfig?: GameConfig;
    callbacks: RoomCallbacks;
  }) {
    this.roomCode = options.roomCode.toUpperCase();
    this.isCoordinator = options.isCoordinator;
    this.brokerIdx = options.brokerIdx ?? 0;
    this.senderId = getOrCreateSessionId(this.roomCode);
    this.requestedRole = options.requestedRole;
    this.playerName = options.playerName;
    this.callbacks = options.callbacks;

    const restored = this.loadCoordState();
    if (restored) {
      this.coordState = restored.state;
      this.seats = restored.seats;
    } else {
      this.coordState = createInitialGameState(options.initialConfig);
      if (this.isCoordinator && options.mode === 'player') {
        this.seats.A = this.senderId;
        this.lastSeen.A = Date.now();
        if (options.playerName) {
          this.coordState.playerNames.A = options.playerName;
        }
      }
    }

    if (this.isCoordinator) {
      this.assignedRole = options.mode === 'board' ? 'BOARD' : 'A';
    }
  }

  getBrokerIndex(): number {
    return this.brokerIdx;
  }

  getPendingPick(): PendingPick | null {
    return this.pendingPick;
  }

  async connect(): Promise<void> {
    this.callbacks.onConnectionChange('connecting');
    await this.connectToBroker(this.brokerIdx, true);

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private handleVisibilityChange = () => {
    if (document.visibilityState === 'visible' && !this.destroyed) {
      if (this.client && !this.client.connected) {
        this.client.reconnect();
      } else if (!this.isCoordinator) {
        this.publish({ type: 'SYNC_REQ', senderId: this.senderId });
      }
    }
  };

  private connectToBroker(idx: number, allowFallback: boolean): Promise<void> {
    return new Promise((resolve) => {
      if (this.destroyed) return resolve();

      const url = MQTT_BROKERS[idx] ?? MQTT_BROKERS[0];
      const clientId = `hkc_${this.roomCode}_${this.senderId}_${Math.random().toString(36).slice(2, 6)}`;
      let settled = false;

      const client = mqtt.connect(url, {
        clientId,
        clean: true,
        connectTimeout: 5500,
        reconnectPeriod: 2000,
        keepalive: 25,
      });

      this.client = client;

      const fallbackTimer = window.setTimeout(() => {
        if (!settled && allowFallback && idx + 1 < MQTT_BROKERS.length) {
          settled = true;
          client.end(true);
          this.brokerIdx = idx + 1;
          this.connectToBroker(this.brokerIdx, false).then(resolve);
        }
      }, 5800);

      client.on('connect', () => {
        window.clearTimeout(fallbackTimer);
        settled = true;
        this.callbacks.onConnectionChange('connected');
        client.subscribe(this.topic(), { qos: 1 }, () => {
          if (this.isCoordinator && this.assignedRole) {
            this.callbacks.onAssignedRole(this.assignedRole);
            this.broadcastStateSync();
          } else {
            this.startJoinLoop();
          }
          this.startHeartbeat();
          resolve();
        });
      });

      client.on('reconnect', () => {
        if (!this.destroyed) {
          this.callbacks.onConnectionChange('reconnecting');
        }
      });

      client.on('error', (err) => {
        if (!settled && allowFallback && idx + 1 < MQTT_BROKERS.length) {
          window.clearTimeout(fallbackTimer);
          settled = true;
          client.end(true);
          this.brokerIdx = idx + 1;
          this.connectToBroker(this.brokerIdx, false).then(resolve);
        } else if (settled) {
          this.callbacks.onConnectionChange('error', err.message);
        }
      });

      client.on('message', (_topic, payload) => {
        try {
          const msg = JSON.parse(payload.toString()) as WireMessage;
          this.handleMessage(msg);
        } catch {
          // Ignore malformed message
        }
      });
    });
  }

  private topic(): string {
    return `han-kkeut-chai/v1/${this.roomCode}`;
  }

  private publish(msg: WireMessage) {
    if (!this.client || this.destroyed) return;
    this.client.publish(this.topic(), JSON.stringify(msg), { qos: 1 });
  }

  private startJoinLoop() {
    this.stopJoinLoop();
    const sendJoin = () => {
      if (this.assignedRole || this.destroyed) {
        this.stopJoinLoop();
        return;
      }
      this.publish({
        type: 'JOIN_REQ',
        senderId: this.senderId,
        requestedRole: this.requestedRole,
        name: this.playerName,
      });
    };
    sendJoin();
    this.joinTimer = window.setInterval(sendJoin, 1200);
  }

  private stopJoinLoop() {
    if (this.joinTimer !== null) {
      window.clearInterval(this.joinTimer);
      this.joinTimer = null;
    }
  }

  private startHeartbeat() {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
    }
    this.heartbeatTimer = window.setInterval(() => {
      if (this.destroyed || !this.assignedRole) return;
      this.publish({
        type: 'PING',
        senderId: this.senderId,
        role: this.assignedRole,
      });
    }, 6000);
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
        JSON.stringify({ state: this.coordState, seats: this.seats })
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  private loadCoordState(): { state: GameState; seats: { A: string | null; B: string | null } } | null {
    if (!this.isCoordinator) return null;
    try {
      const raw = sessionStorage.getItem(`hkc_coord_${this.roomCode}`);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  private broadcastStateSync() {
    if (!this.isCoordinator) return;
    this.saveCoordState();
    const locks = this.currentLocks();
    const connected = this.connectedStatus();
    this.publish({
      type: 'STATE_SYNC',
      state: this.coordState,
      locks,
      connected,
    });
    this.callbacks.onStateSync(this.coordState, locks, connected);
  }

  private handleMessage(msg: WireMessage) {
    if (this.destroyed) return;

    if (this.isCoordinator) {
      this.handleCoordinatorMessage(msg);
    }

    switch (msg.type) {
      case 'JOIN_ACK': {
        if (msg.targetId === this.senderId) {
          this.assignedRole = msg.assignedRole;
          this.stopJoinLoop();
          this.callbacks.onAssignedRole(msg.assignedRole);
          this.restorePendingPickIfAny();
        }
        break;
      }
      case 'ROOM_FULL': {
        if (msg.targetId === this.senderId) {
          this.stopJoinLoop();
          this.callbacks.onRoomFull();
        }
        break;
      }
      case 'STATE_SYNC': {
        if (!this.isCoordinator) {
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
        if (!this.isCoordinator) {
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
          this.publish({ type: 'ROOM_FULL', targetId: msg.senderId });
          return;
        }

        this.seats[assigned] = msg.senderId;
        this.lastSeen[assigned] = Date.now();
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

        this.publish({ type: 'JOIN_ACK', targetId: msg.senderId, assignedRole: assigned });
        this.broadcastStateSync();
        break;
      }

      case 'SYNC_REQ': {
        this.broadcastStateSync();
        break;
      }

      case 'PING': {
        if (msg.role === 'A' || msg.role === 'B') {
          this.lastSeen[msg.role] = Date.now();
        }
        break;
      }

      case 'COMMIT': {
        if (this.coordState.phase !== 'choosing') return;
        if (msg.set !== this.coordState.currentSet || msg.round !== this.coordState.currentRound) return;
        const key = this.roundKey(msg.set, msg.round);
        if (this.roundCommits.key !== key) {
          this.roundCommits = { key };
          this.roundReveals = { key };
        }
        this.roundCommits[msg.role] = msg.hash;

        const locks = this.currentLocks();
        this.broadcastStateSync();

        if (locks.lockedA && locks.lockedB) {
          this.publish({ type: 'REQUEST_REVEAL', set: msg.set, round: msg.round });
          // If coordinator itself is Player A, send its own reveal right away
          this.sendRevealFor(msg.set, msg.round);
        }
        break;
      }

      case 'REVEAL': {
        if (this.coordState.phase !== 'choosing') return;
        if (msg.set !== this.coordState.currentSet || msg.round !== this.coordState.currentRound) return;
        const key = this.roundKey(msg.set, msg.round);
        if (this.roundCommits.key !== key) return;

        const expectedHash = this.roundCommits[msg.role];
        if (!expectedHash) return;

        makeCommitHash(msg.set, msg.round, msg.num, msg.nonce).then((computed) => {
          if (this.destroyed || this.coordState.phase !== 'choosing') return;
          if (this.roundCommits.key !== key) return;
          if (computed !== expectedHash) return;
          if (this.roundReveals.key !== key) {
            this.roundReveals = { key };
          }
          this.roundReveals[msg.role] = { num: msg.num, nonce: msg.nonce };

          if (this.roundReveals.A && this.roundReveals.B) {
            const numA = this.roundReveals.A.num;
            const numB = this.roundReveals.B.num;
            this.roundCommits = { key: '' };
            this.roundReveals = { key: '' };

            const result = evaluateRound(
              numA,
              numB,
              msg.set,
              msg.round,
              this.coordState.isSuddenDeath
            );
            this.coordState = applyRoundResult(this.coordState, result);
            this.pendingPick = null;
            this.clearPendingPickStorage();
            this.saveCoordState();

            const emptyLocks = this.currentLocks();
            this.publish({
              type: 'ROUND_RESOLVED',
              result,
              state: this.coordState,
              locks: emptyLocks,
            });
            this.callbacks.onRoundResolved(result, this.coordState);
          }
        });
        break;
      }

      case 'ACTION': {
        if (msg.action === 'UPDATE_CONFIG' && msg.config) {
          if (this.coordState.phase === 'waiting_join' || (this.coordState.currentSet === 1 && this.coordState.currentRound === 1 && this.coordState.history.length === 0)) {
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
        break;
      }
    }
  }

  async submitChoice(num: number, set: number, round: number): Promise<void> {
    if (this.assignedRole !== 'A' && this.assignedRole !== 'B') return;
    const nonce = randomNonce();
    const hash = await makeCommitHash(set, round, num, nonce);
    this.pendingPick = { set, round, num, nonce, hash };
    this.savePendingPickStorage();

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
    this.publish({
      type: 'ACTION',
      senderId: this.senderId,
      action: 'UPDATE_CONFIG',
      config,
    });
  }

  requestNext(expectedSet: number, expectedRound: number) {
    this.publish({
      type: 'ACTION',
      senderId: this.senderId,
      action: 'NEXT',
      expectedSet,
      expectedRound,
    });
  }

  requestRematch() {
    this.publish({
      type: 'ACTION',
      senderId: this.senderId,
      action: 'REMATCH',
    });
  }

  destroy() {
    this.destroyed = true;
    this.stopJoinLoop();
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    if (this.client) {
      this.client.end(true);
      this.client = null;
    }
  }
}
