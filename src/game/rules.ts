export type PlayerRole = 'A' | 'B';
export type DifficultyPreset = 'easy' | 'standard' | 'hard';
export type RoundOutcome = 'tie' | 'high' | 'one_diff';

export interface GameConfig {
  preset: DifficultyPreset;
  totalSets: 1 | 2;
  memoryMode: boolean;
}

export interface PresetSpec {
  maxNum: number;
  roundsPerSet: number;
  label: string;
  badge: string;
  description: string;
}

export const PRESET_SPECS: Record<DifficultyPreset, PresetSpec> = {
  easy: {
    maxNum: 4,
    roundsPerSet: 3,
    label: '쉽게',
    badge: '1~4 · 3라운드',
    description: '한 손으로도 가볍게 즐기는 3라운드',
  },
  standard: {
    maxNum: 6,
    roundsPerSet: 5,
    label: '기본',
    badge: '1~6 · 5라운드',
    description: '표준 규칙 · 하나는 끝까지 숨김',
  },
  hard: {
    maxNum: 8,
    roundsPerSet: 7,
    label: '어렵게',
    badge: '1~8 · 7라운드',
    description: '기억할 숫자가 늘어나는 심화 수 싸움',
  },
};

export interface RoundResult {
  set: number;
  round: number;
  isSuddenDeath: boolean;
  choiceA: number;
  choiceB: number;
  winner: PlayerRole | null;
  pointsA: number;
  pointsB: number;
  outcome: RoundOutcome;
}

export type GamePhase =
  | 'waiting_join'
  | 'choosing'
  | 'countdown'
  | 'round_result'
  | 'set_end'
  | 'game_end';

export interface GameState {
  config: GameConfig;
  phase: GamePhase;
  currentSet: number;
  currentRound: number;
  isSuddenDeath: boolean;
  scoreA: number;
  scoreB: number;
  usedA: number[];
  usedB: number[];
  history: RoundResult[];
  lastRoundResult: RoundResult | null;
  winner: PlayerRole | null;
  playerNames: { A: string; B: string };
}

export const DEFAULT_CONFIG: GameConfig = {
  preset: 'standard',
  totalSets: 2,
  memoryMode: false,
};

export function createInitialGameState(
  config: GameConfig = DEFAULT_CONFIG,
  playerNames: { A: string; B: string } = { A: '플레이어 A', B: '플레이어 B' },
  phase: GamePhase = 'waiting_join'
): GameState {
  return {
    config,
    phase,
    currentSet: 1,
    currentRound: 1,
    isSuddenDeath: false,
    scoreA: 0,
    scoreB: 0,
    usedA: [],
    usedB: [],
    history: [],
    lastRoundResult: null,
    winner: null,
    playerNames,
  };
}

export function getPresetSpec(preset: DifficultyPreset): PresetSpec {
  return PRESET_SPECS[preset];
}

export function getAvailableNumbers(
  used: number[],
  maxNum: number,
  isSuddenDeath: boolean
): number[] {
  const all = Array.from({ length: maxNum }, (_, i) => i + 1);
  if (isSuddenDeath) return all;
  const usedSet = new Set(used);
  return all.filter((n) => !usedSet.has(n));
}

export function getHiddenCard(used: number[], maxNum: number): number | null {
  const usedSet = new Set(used);
  const remaining: number[] = [];
  for (let i = 1; i <= maxNum; i++) {
    if (!usedSet.has(i)) remaining.push(i);
  }
  return remaining.length === 1 ? remaining[0] : null;
}

export function evaluateRound(
  choiceA: number,
  choiceB: number,
  set: number,
  round: number,
  isSuddenDeath: boolean
): RoundResult {
  const diff = Math.abs(choiceA - choiceB);

  if (diff === 0) {
    return {
      set,
      round,
      isSuddenDeath,
      choiceA,
      choiceB,
      winner: null,
      pointsA: 0,
      pointsB: 0,
      outcome: 'tie',
    };
  }

  const isOneAndSix =
    (choiceA === 1 && choiceB === 6) || (choiceA === 6 && choiceB === 1);

  if (diff === 1 || isOneAndSix) {
    const sum = choiceA + choiceB;
    const winner: PlayerRole = choiceA < choiceB ? 'A' : 'B';
    return {
      set,
      round,
      isSuddenDeath,
      choiceA,
      choiceB,
      winner,
      pointsA: winner === 'A' ? sum : 0,
      pointsB: winner === 'B' ? sum : 0,
      outcome: 'one_diff',
    };
  }

  const winner: PlayerRole = choiceA > choiceB ? 'A' : 'B';
  const pts = Math.max(choiceA, choiceB);
  return {
    set,
    round,
    isSuddenDeath,
    choiceA,
    choiceB,
    winner,
    pointsA: winner === 'A' ? pts : 0,
    pointsB: winner === 'B' ? pts : 0,
    outcome: 'high',
  };
}

export function applyRoundResult(state: GameState, result: RoundResult): GameState {
  const usedA = state.isSuddenDeath
    ? state.usedA
    : state.usedA.includes(result.choiceA)
      ? state.usedA
      : [...state.usedA, result.choiceA];

  const usedB = state.isSuddenDeath
    ? state.usedB
    : state.usedB.includes(result.choiceB)
      ? state.usedB
      : [...state.usedB, result.choiceB];

  return {
    ...state,
    phase: 'round_result',
    scoreA: state.scoreA + result.pointsA,
    scoreB: state.scoreB + result.pointsB,
    usedA,
    usedB,
    history: [...state.history, result],
    lastRoundResult: result,
  };
}

export function advanceFromRoundResult(state: GameState): GameState {
  const spec = getPresetSpec(state.config.preset);

  if (state.isSuddenDeath) {
    const last = state.lastRoundResult;
    if (last && last.winner !== null) {
      return {
        ...state,
        phase: 'game_end',
        winner: last.winner,
      };
    }
    return {
      ...state,
      phase: 'choosing',
      currentRound: state.currentRound + 1,
      lastRoundResult: null,
    };
  }

  if (state.currentRound < spec.roundsPerSet) {
    return {
      ...state,
      phase: 'choosing',
      currentRound: state.currentRound + 1,
      lastRoundResult: null,
    };
  }

  return {
    ...state,
    phase: 'set_end',
  };
}

export function proceedFromSetEnd(state: GameState): GameState {
  if (state.currentSet < state.config.totalSets) {
    return {
      ...state,
      phase: 'choosing',
      currentSet: state.currentSet + 1,
      currentRound: 1,
      usedA: [],
      usedB: [],
      lastRoundResult: null,
    };
  }

  if (state.scoreA === state.scoreB) {
    return {
      ...state,
      phase: 'choosing',
      currentSet: state.config.totalSets + 1,
      currentRound: 1,
      isSuddenDeath: true,
      usedA: [],
      usedB: [],
      lastRoundResult: null,
    };
  }

  return {
    ...state,
    phase: 'game_end',
    winner: state.scoreA > state.scoreB ? 'A' : 'B',
  };
}
