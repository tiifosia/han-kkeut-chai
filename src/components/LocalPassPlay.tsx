import { useEffect, useState } from 'react';
import confetti from 'canvas-confetti';
import { ArrowLeft, Eye, HelpCircle, RotateCcw, ShieldCheck, Trophy } from 'lucide-react';
import {
  advanceFromRoundResult,
  applyRoundResult,
  createInitialGameState,
  DEFAULT_CONFIG,
  evaluateRound,
  GameConfig,
  getAvailableNumbers,
  getHiddenCard,
  getPresetSpec,
  PlayerRole,
  proceedFromSetEnd,
} from '../game/rules';
import { playBeat, playLock, playNormalWin, playOneDiffWin, playTap, playTie } from '../game/sound';
import { RuleConfigPanel } from './RuleConfigPanel';

interface LocalPassPlayProps {
  onExit: () => void;
  onOpenRules: () => void;
}

export function LocalPassPlay({ onExit, onOpenRules }: LocalPassPlayProps) {
  const [config, setConfig] = useState<GameConfig>(DEFAULT_CONFIG);
  const [started, setStarted] = useState(false);
  const [state, setState] = useState(() =>
    createInitialGameState(DEFAULT_CONFIG, { A: '플레이어 A', B: '플레이어 B' }, 'choosing')
  );
  const [turn, setTurn] = useState<PlayerRole>('A');
  const [coverOpen, setCoverOpen] = useState(true);
  const [pickA, setPickA] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [countdownStep, setCountdownStep] = useState<1 | 2 | 3 | null>(null);

  const spec = getPresetSpec(state.config.preset);

  useEffect(() => {
    if (state.phase === 'game_end') {
      confetti({ particleCount: 70, spread: 65, origin: { y: 0.6 }, colors: ['#C4B9FF', '#FFFFFF', '#7C6BFF'] });
    }
  }, [state.phase]);

  const handleStart = () => {
    playTap();
    setState(createInitialGameState(config, { A: '플레이어 A', B: '플레이어 B' }, 'choosing'));
    setTurn('A');
    setCoverOpen(true);
    setPickA(null);
    setSelected(null);
    setStarted(true);
  };

  const handleConfirm = () => {
    if (selected === null) return;
    playLock();

    if (turn === 'A') {
      setPickA(selected);
      setSelected(null);
      setTurn('B');
      setCoverOpen(true);
      return;
    }

    const choiceA = pickA!;
    const choiceB = selected;
    setSelected(null);
    setCountdownStep(1);
    playBeat(1);

    window.setTimeout(() => {
      setCountdownStep(2);
      playBeat(2);
    }, 360);

    window.setTimeout(() => {
      setCountdownStep(3);
      playBeat(3);
    }, 720);

    window.setTimeout(() => {
      setCountdownStep(null);
      const res = evaluateRound(
        choiceA,
        choiceB,
        state.currentSet,
        state.currentRound,
        state.isSuddenDeath
      );
      if (res.outcome === 'one_diff') playOneDiffWin();
      else if (res.outcome === 'high') playNormalWin();
      else playTie();

      setState((prev) => applyRoundResult(prev, res));
      setPickA(null);
    }, 1150);
  };

  const handleNext = () => {
    playTap();
    if (state.phase === 'round_result') {
      setState((prev) => advanceFromRoundResult(prev));
    } else if (state.phase === 'set_end') {
      setState((prev) => proceedFromSetEnd(prev));
    }
    setTurn('A');
    setCoverOpen(true);
  };

  if (!started) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col px-4 py-4 safe-top safe-bottom">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/5 px-3 py-2 text-xs font-semibold text-zinc-300"
          >
            <ArrowLeft className="h-4 w-4" /> 홈으로
          </button>
          <button
            type="button"
            onClick={onOpenRules}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/5 px-3 py-2 text-xs font-semibold text-zinc-300"
          >
            <HelpCircle className="h-4 w-4 text-[#C4B9FF]" /> 규칙
          </button>
        </div>

        <div className="mt-6 flex-1 space-y-5">
          <div>
            <span className="rounded-full bg-[#C4B9FF]/20 px-3 py-1 text-xs font-bold text-[#C4B9FF]">
              1기기 로컬 대전
            </span>
            <h1 className="mt-2 text-2xl font-extrabold text-white">한 폰으로 번갈아 하기</h1>
            <p className="mt-1 text-sm text-zinc-400">
              인터넷 연결 없이 한 대의 폰을 A와 B가 번갈아 가며 가림막 화면으로 숫자를 고릅니다.
            </p>
          </div>

          <RuleConfigPanel config={config} onChange={setConfig} />
        </div>

        <button
          type="button"
          onClick={handleStart}
          className="mt-6 w-full rounded-2xl bg-[#C4B9FF] py-4 text-base font-extrabold text-[#121214] shadow-lg transition active:scale-[0.98]"
        >
          게임 시작하기
        </button>
      </div>
    );
  }

  const available = getAvailableNumbers(
    turn === 'A' ? state.usedA : state.usedB,
    spec.maxNum,
    state.isSuddenDeath
  );
  const availableSet = new Set(available);

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-4 py-3 safe-top safe-bottom">
      {/* Header */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1 rounded-xl bg-white/5 px-3 py-1.5 text-xs font-semibold text-zinc-300"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> 나가기
        </button>
        <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-zinc-200 tabular-nums">
          {state.isSuddenDeath
            ? `서든데스 ${state.currentRound}판`
            : `${state.currentSet}/${state.config.totalSets}세트 · ${state.currentRound}/${spec.roundsPerSet}라운드`}
        </span>
        <button
          type="button"
          onClick={onOpenRules}
          className="rounded-xl bg-white/5 p-2 text-zinc-300"
          aria-label="규칙"
        >
          <HelpCircle className="h-4 w-4 text-[#C4B9FF]" />
        </button>
      </div>

      {/* Scoreboard */}
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <div className="rounded-2xl border border-white/10 bg-[#1B1B1F] p-3 text-center">
          <div className="text-xs font-bold text-zinc-400">플레이어 A</div>
          <div className="mt-0.5 text-3xl font-black tabular-nums text-white">{state.scoreA}</div>
        </div>
        <div className="rounded-2xl border border-[#C4B9FF]/30 bg-[#C4B9FF]/10 p-3 text-center">
          <div className="text-xs font-bold text-[#C4B9FF]">플레이어 B</div>
          <div className="mt-0.5 text-3xl font-black tabular-nums text-[#C4B9FF]">{state.scoreB}</div>
        </div>
      </div>

      {/* Main Content */}
      <div className="mt-4 flex flex-1 flex-col justify-center">
        {countdownStep !== null && (
          <div className="animate-pop flex flex-col items-center justify-center py-12 text-center">
            <div className="text-xs font-bold uppercase tracking-widest text-zinc-400">동시 공개</div>
            <div className="animate-beat mt-3 text-6xl font-black text-[#C4B9FF]">
              {countdownStep === 1 ? '하나' : countdownStep === 2 ? '둘' : '셋!'}
            </div>
          </div>
        )}

        {countdownStep === null && state.phase === 'choosing' && coverOpen && (
          <div className="animate-pop flex flex-col items-center rounded-3xl border border-white/10 bg-[#1B1B1F] p-6 text-center">
            <ShieldCheck className="h-10 w-10 text-[#C4B9FF]" />
            <div className="mt-3 text-xs font-bold text-zinc-400">화면 가림막</div>
            <h2 className="mt-1 text-2xl font-black text-white">
              <span className={turn === 'B' ? 'text-[#C4B9FF]' : 'text-white'}>플레이어 {turn}</span> 차례입니다
            </h2>
            <p className="mt-2 text-sm text-zinc-400">
              상대방이 보지 않게 폰을 건네받은 뒤 아래 버튼을 눌러 숫자를 고르세요.
            </p>
            <button
              type="button"
              onClick={() => {
                playTap();
                setCoverOpen(false);
              }}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#C4B9FF] py-4 text-base font-extrabold text-[#121214]"
            >
              <Eye className="h-5 w-5" />내 숫자 카드 보기
            </button>
          </div>
        )}

        {countdownStep === null && state.phase === 'choosing' && !coverOpen && (
          <div className="flex flex-1 flex-col justify-between">
            <div className="rounded-2xl border border-white/10 bg-[#1B1B1F] p-3.5 text-center">
              <span className="text-sm font-bold text-white">
                <span className={turn === 'B' ? 'text-[#C4B9FF]' : 'text-white'}>플레이어 {turn}</span>, 낼 숫자를 선택하세요
              </span>
              {state.isSuddenDeath && (
                <div className="mt-1 text-xs font-semibold text-[#C4B9FF]">서든데스: 모든 숫자 사용 가능</div>
              )}
            </div>

            <div
              className={`my-4 grid gap-2.5 ${
                spec.maxNum <= 4 ? 'grid-cols-2' : spec.maxNum <= 6 ? 'grid-cols-3' : 'grid-cols-4'
              }`}
            >
              {Array.from({ length: spec.maxNum }, (_, i) => i + 1).map((num) => {
                const isAvail = availableSet.has(num);
                const isSel = selected === num;
                return (
                  <button
                    key={num}
                    type="button"
                    disabled={!isAvail}
                    onClick={() => {
                      playTap();
                      setSelected(num);
                    }}
                    className={`flex aspect-[3/4] flex-col items-center justify-center rounded-2xl border text-4xl font-black tabular-nums transition active:scale-95 ${
                      !isAvail
                        ? 'border-white/5 bg-[#16161A] text-zinc-700 line-through'
                        : isSel
                          ? ' -translate-y-1 border-[#C4B9FF] bg-[#C4B9FF] text-[#121214] shadow-[0_10px_30px_rgba(196,185,255,0.35)]'
                          : 'border-white/15 bg-[#242429] text-white hover:border-white/30'
                    }`}
                  >
                    {num}
                    {!isAvail && <span className="mt-1 text-[10px] font-semibold no-underline">사용함</span>}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={selected === null}
              onClick={handleConfirm}
              className="w-full rounded-2xl bg-[#C4B9FF] py-4 text-base font-extrabold text-[#121214] transition active:scale-[0.98] disabled:bg-white/10 disabled:text-zinc-500"
            >
              {selected !== null ? `${selected}번 선택 확정` : '숫자를 골라주세요'}
            </button>
          </div>
        )}

        {countdownStep === null && state.phase === 'round_result' && state.lastRoundResult && (
          <div className="animate-pop space-y-4">
            <div className="text-center">
              {state.lastRoundResult.outcome === 'one_diff' && (
                <span className="inline-block rounded-full bg-[#C4B9FF] px-3.5 py-1 text-xs font-extrabold text-[#121214]">
                  {Math.abs(state.lastRoundResult.choiceA - state.lastRoundResult.choiceB) === 1
                    ? '딱 1 차이 · 한 끗 차이!'
                    : '1과 6 · 한 끗 차이!'}
                </span>
              )}
              {state.lastRoundResult.outcome === 'high' && (
                <span className="inline-block rounded-full bg-white/15 px-3.5 py-1 text-xs font-extrabold text-white">
                  2 이상 차이 · 큰 수 승리
                </span>
              )}
              {state.lastRoundResult.outcome === 'tie' && (
                <span className="inline-block rounded-full bg-white/10 px-3.5 py-1 text-xs font-bold text-zinc-300">
                  같은 숫자 · 0점 무승부
                </span>
              )}
            </div>

            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
              <div
                className={`animate-reveal flex aspect-[3/4] flex-col items-center justify-center rounded-3xl p-4 ${
                  state.lastRoundResult.winner === 'A'
                    ? 'bg-[#C4B9FF] text-[#121214]'
                    : 'border border-white/10 bg-[#2A2A30] text-white'
                }`}
              >
                <span className="text-xs font-bold opacity-75">플레이어 A</span>
                <span className="mt-1 text-6xl font-black tabular-nums">{state.lastRoundResult.choiceA}</span>
                {state.lastRoundResult.pointsA > 0 && (
                  <span className="mt-2 rounded-full bg-[#121214] px-2.5 py-0.5 text-xs font-extrabold text-[#C4B9FF]">
                    +{state.lastRoundResult.pointsA}점
                  </span>
                )}
              </div>

              <span className="text-sm font-black text-zinc-500">VS</span>

              <div
                className={`animate-reveal flex aspect-[3/4] flex-col items-center justify-center rounded-3xl p-4 ${
                  state.lastRoundResult.winner === 'B'
                    ? 'bg-[#C4B9FF] text-[#121214]'
                    : 'border border-white/10 bg-[#2A2A30] text-white'
                }`}
              >
                <span className="text-xs font-bold opacity-75">플레이어 B</span>
                <span className="mt-1 text-6xl font-black tabular-nums">{state.lastRoundResult.choiceB}</span>
                {state.lastRoundResult.pointsB > 0 && (
                  <span className="mt-2 rounded-full bg-[#121214] px-2.5 py-0.5 text-xs font-extrabold text-[#C4B9FF]">
                    +{state.lastRoundResult.pointsB}점
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={handleNext}
              className="w-full rounded-2xl bg-[#C4B9FF] py-4 text-base font-extrabold text-[#121214]"
            >
              다음 진행하기
            </button>
          </div>
        )}

        {state.phase === 'set_end' && (
          <div className="animate-pop space-y-4 rounded-3xl border border-white/10 bg-[#1B1B1F] p-5 text-center">
            <div className="text-xs font-bold text-[#C4B9FF]">{state.currentSet}세트 종료</div>
            <h2 className="text-xl font-black text-white">끝까지 숨긴 숫자 공개!</h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-[#121214] p-4">
                <div className="text-xs text-zinc-400">플레이어 A</div>
                <div className="mt-1 text-4xl font-black text-white tabular-nums">
                  {getHiddenCard(state.usedA, spec.maxNum) ?? '-'}
                </div>
              </div>
              <div className="rounded-2xl bg-[#121214] p-4">
                <div className="text-xs text-[#C4B9FF]">플레이어 B</div>
                <div className="mt-1 text-4xl font-black text-[#C4B9FF] tabular-nums">
                  {getHiddenCard(state.usedB, spec.maxNum) ?? '-'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleNext}
              className="w-full rounded-2xl bg-[#C4B9FF] py-4 text-base font-extrabold text-[#121214]"
            >
              {state.currentSet < state.config.totalSets
                ? `${state.currentSet + 1}세트 시작 (숫자 리셋)`
                : state.scoreA === state.scoreB
                  ? '동점! 한 판 더 (서든데스)'
                  : '최종 결과 보기'}
            </button>
          </div>
        )}

        {state.phase === 'game_end' && (
          <div className="animate-pop space-y-4 rounded-3xl border border-[#C4B9FF]/30 bg-[#1B1B1F] p-6 text-center">
            <Trophy className="mx-auto h-12 w-12 text-[#C4B9FF]" />
            <div className="text-xs font-bold text-[#C4B9FF]">최종 승리</div>
            <h2 className="text-3xl font-black text-white">
              플레이어 {state.winner} 승리!
            </h2>
            <div className="text-lg font-extrabold tabular-nums text-zinc-300">
              {state.scoreA} : {state.scoreB}
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={handleStart}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#C4B9FF] py-3.5 text-sm font-extrabold text-[#121214]"
              >
                <RotateCcw className="h-4 w-4" /> 한 판 더
              </button>
              <button
                type="button"
                onClick={onExit}
                className="flex-1 rounded-2xl bg-white/10 py-3.5 text-sm font-bold text-white"
              >
                홈으로
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
