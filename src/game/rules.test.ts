import { describe, expect, it } from 'vitest';
import {
  advanceFromRoundResult,
  applyRoundResult,
  createInitialGameState,
  evaluateRound,
  getHiddenCard,
  proceedFromSetEnd,
} from './rules';

describe('한 끗 차이 rules engine', () => {
  it('scores tie as 0 points for both players', () => {
    const res = evaluateRound(3, 3, 1, 1, false);
    expect(res.outcome).toBe('tie');
    expect(res.winner).toBeNull();
    expect(res.pointsA).toBe(0);
    expect(res.pointsB).toBe(0);
  });

  it('scores difference >= 2 in favor of larger number', () => {
    const res = evaluateRound(6, 3, 1, 1, false);
    expect(res.outcome).toBe('high');
    expect(res.winner).toBe('A');
    expect(res.pointsA).toBe(6);
    expect(res.pointsB).toBe(0);
  });

  it('scores difference === 1 (한 끗 차이) as sum to smaller number', () => {
    const res = evaluateRound(5, 4, 1, 1, false);
    expect(res.outcome).toBe('one_diff');
    expect(res.winner).toBe('B');
    expect(res.pointsA).toBe(0);
    expect(res.pointsB).toBe(9);

    const res2 = evaluateRound(5, 6, 1, 4, false);
    expect(res2.outcome).toBe('one_diff');
    expect(res2.winner).toBe('A');
    expect(res2.pointsA).toBe(11);
  });

  it('scores 1 vs 6 (and 6 vs 1) as 한 끗 차이: smaller number (1) wins +7 points', () => {
    const res1 = evaluateRound(1, 6, 1, 1, false);
    expect(res1.outcome).toBe('one_diff');
    expect(res1.winner).toBe('A');
    expect(res1.pointsA).toBe(7);
    expect(res1.pointsB).toBe(0);

    const res2 = evaluateRound(6, 1, 1, 2, false);
    expect(res2.outcome).toBe('one_diff');
    expect(res2.winner).toBe('B');
    expect(res2.pointsA).toBe(0);
    expect(res2.pointsB).toBe(7);

    // Other >=2 differences remain high-number wins
    const res3 = evaluateRound(1, 5, 1, 3, false);
    expect(res3.outcome).toBe('high');
    expect(res3.winner).toBe('B');
    expect(res3.pointsB).toBe(5);
  });

  it('matches the PDF example set (page 5: A=17, B=10, hidden=1)', () => {
    let state = createInitialGameState(
      { preset: 'standard', totalSets: 2, memoryMode: false },
      { A: 'A', B: 'B' },
      'choosing'
    );

    const rounds: [number, number][] = [
      [6, 3],
      [2, 5],
      [4, 4],
      [5, 6],
      [3, 2],
    ];

    rounds.forEach(([a, b], idx) => {
      const res = evaluateRound(a, b, state.currentSet, state.currentRound, false);
      state = applyRoundResult(state, res);
      state = advanceFromRoundResult(state);
      if (idx < 4) {
        expect(state.phase).toBe('choosing');
      } else {
        expect(state.phase).toBe('set_end');
      }
    });

    expect(state.scoreA).toBe(17);
    expect(state.scoreB).toBe(10);
    expect(getHiddenCard(state.usedA, 6)).toBe(1);
    expect(getHiddenCard(state.usedB, 6)).toBe(1);
  });

  it('triggers sudden death on tie after final set and repeats on tie round', () => {
    let state = createInitialGameState(
      { preset: 'easy', totalSets: 1, memoryMode: false },
      { A: 'A', B: 'B' },
      'choosing'
    );

    // 3 rounds in easy mode, both play same numbers -> 0:0 tie
    for (let r = 1; r <= 3; r++) {
      state = applyRoundResult(state, evaluateRound(r, r, 1, r, false));
      state = advanceFromRoundResult(state);
    }
    expect(state.phase).toBe('set_end');

    state = proceedFromSetEnd(state);
    expect(state.isSuddenDeath).toBe(true);
    expect(state.phase).toBe('choosing');

    // Sudden death tie repeats
    state = applyRoundResult(state, evaluateRound(4, 4, state.currentSet, 1, true));
    state = advanceFromRoundResult(state);
    expect(state.phase).toBe('choosing');
    expect(state.currentRound).toBe(2);

    // Sudden death winner ends game
    state = applyRoundResult(state, evaluateRound(2, 3, state.currentSet, 2, true));
    state = advanceFromRoundResult(state);
    expect(state.phase).toBe('game_end');
    expect(state.winner).toBe('A');
  });
});
