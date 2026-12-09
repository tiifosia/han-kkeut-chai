import { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  ArrowLeft,
  CheckCircle2,
  HelpCircle,
  History,
  Lock,
  QrCode,
  RotateCcw,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  createInitialGameState,
  DEFAULT_CONFIG,
  GameConfig,
  GameState,
  getAvailableNumbers,
  getHiddenCard,
  getPresetSpec,
  PlayerRole,
  RoundResult,
} from '../game/rules';
import {
  isSoundEnabled,
  playBeat,
  playLock,
  playNormalWin,
  playOneDiffWin,
  playTap,
  playTie,
  setSoundEnabled,
} from '../game/sound';
import { ClientMode, LockStatus, RoomClient } from '../net/roomClient';
import { QrCodeBox } from './QrCodeBox';
import { RuleConfigPanel } from './RuleConfigPanel';

interface GameArenaProps {
  roomCode: string;
  isCoordinator: boolean;
  mode: ClientMode;
  requestedRole?: PlayerRole;
  onExit: () => void;
  onOpenRules: () => void;
}

export function GameArena({
  roomCode,
  isCoordinator,
  mode,
  requestedRole,
  onExit,
  onOpenRules,
}: GameArenaProps) {
  const [connStatus, setConnStatus] = useState<'connecting' | 'connected' | 'reconnecting' | 'error'>('connecting');
  const [role, setRole] = useState<PlayerRole | 'BOARD' | null>(
    isCoordinator ? (mode === 'board' ? 'BOARD' : 'A') : null
  );
  const [gameState, setGameState] = useState<GameState>(() => createInitialGameState(DEFAULT_CONFIG));
  const [locks, setLocks] = useState<LockStatus>({ set: 1, round: 1, lockedA: false, lockedB: false });
  const [connectedSeats, setConnectedSeats] = useState<{ A: boolean; B: boolean }>({
    A: isCoordinator && mode === 'player',
    B: false,
  });
  const [roomFull, setRoomFull] = useState(false);
  const [slowJoin, setSlowJoin] = useState(false);

  const [selectedNum, setSelectedNum] = useState<number | null>(null);
  const [localCommittedKey, setLocalCommittedKey] = useState<string>('');
  const [countdownStep, setCountdownStep] = useState<1 | 2 | 3 | null>(null);
  const [soundOn, setSoundOn] = useState<boolean>(isSoundEnabled());
  const [showQrModal, setShowQrModal] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const clientRef = useRef<RoomClient | null>(null);
  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
  };

  useEffect(() => {
    clearTimers();
    const client = new RoomClient({
      roomCode,
      isCoordinator,
      mode,
      requestedRole,
      initialConfig: DEFAULT_CONFIG,
      callbacks: {
        onConnectionChange: (status) => {
          setConnStatus(status);
        },
        onAssignedRole: (assigned) => {
          setRole(assigned);
        },
        onStateSync: (state, syncLocks, seats) => {
          setGameState(state);
          setLocks(syncLocks);
          setConnectedSeats(seats);
          if (state.phase !== 'choosing') {
            setSelectedNum(null);
          }
        },
        onRoundResolved: (result: RoundResult, nextState: GameState) => {
          clearTimers();
          setCountdownStep(1);
          playBeat(1);

          const t1 = window.setTimeout(() => {
            setCountdownStep(2);
            playBeat(2);
          }, 360);

          const t2 = window.setTimeout(() => {
            setCountdownStep(3);
            playBeat(3);
          }, 720);

          const t3 = window.setTimeout(() => {
            setCountdownStep(null);
            setSelectedNum(null);
            setLocalCommittedKey('');
            setGameState(nextState);
            setLocks({
              set: nextState.currentSet,
              round: nextState.currentRound,
              lockedA: false,
              lockedB: false,
            });
            if (result.outcome === 'one_diff') playOneDiffWin();
            else if (result.outcome === 'high') playNormalWin();
            else playTie();
          }, 1150);

          timersRef.current.push(t1, t2, t3);
        },
        onRoomFull: () => {
          setRoomFull(true);
        },
      },
    });

    clientRef.current = client;
    client.connect();

    return () => {
      clearTimers();
      client.destroy();
      clientRef.current = null;
    };
  }, [roomCode, isCoordinator, mode, requestedRole]);

  useEffect(() => {
    if (role !== null) {
      setSlowJoin(false);
      return;
    }
    const t = window.setTimeout(() => setSlowJoin(true), 6000);
    return () => window.clearTimeout(t);
  }, [role]);

  useEffect(() => {
    if (gameState.phase === 'game_end' && (role === 'BOARD' || role === gameState.winner)) {
      confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#C4B9FF', '#FFFFFF', '#7C6BFF'],
      });
    }
  }, [gameState.phase, gameState.winner, role]);

  const baseUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}${window.location.pathname}`;
  }, []);

  const isLocalhost = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  }, []);

  const joinUrlGeneral = useMemo(() => `${baseUrl}?room=${roomCode}`, [baseUrl, roomCode]);
  const joinUrlA = useMemo(() => `${baseUrl}?room=${roomCode}&role=A`, [baseUrl, roomCode]);
  const joinUrlB = useMemo(() => `${baseUrl}?room=${roomCode}&role=B`, [baseUrl, roomCode]);

  const spec = getPresetSpec(gameState.config.preset);
  const currentRoundKey = `${gameState.currentSet}:${gameState.currentRound}`;

  const isPlayer = role === 'A' || role === 'B';
  const myLocked =
    (role === 'A' && (locks.lockedA || localCommittedKey === currentRoundKey)) ||
    (role === 'B' && (locks.lockedB || localCommittedKey === currentRoundKey));
  const oppLocked = role === 'A' ? locks.lockedB : role === 'B' ? locks.lockedA : false;

  const myUsed = role === 'A' ? gameState.usedA : role === 'B' ? gameState.usedB : [];
  const oppUsed = role === 'A' ? gameState.usedB : role === 'B' ? gameState.usedA : [];
  const availableNums = getAvailableNumbers(myUsed, spec.maxNum, gameState.isSuddenDeath);
  const availableSet = new Set(availableNums);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) playTap();
  };

  const handleConfirmChoice = async () => {
    if (selectedNum === null || !clientRef.current || myLocked) return;
    playLock();
    setLocalCommittedKey(currentRoundKey);
    await clientRef.current.submitChoice(selectedNum, gameState.currentSet, gameState.currentRound);
  };

  const handleConfigChange = (nextCfg: GameConfig) => {
    playTap();
    clientRef.current?.updateConfig(nextCfg);
  };

  const handleNext = () => {
    playTap();
    clientRef.current?.requestNext(gameState.currentSet, gameState.currentRound);
  };

  const handleRematch = () => {
    playTap();
    clientRef.current?.requestRematch();
  };

  if (roomFull) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
        <div className="rounded-3xl border border-white/10 bg-[#1B1B1F] p-6">
          <h2 className="text-xl font-black text-white">방이 이미 가득 찼습니다</h2>
          <p className="mt-2 text-sm text-zinc-400">
            이 방({roomCode})은 이미 두 명의 플레이어가 대결 중입니다. 새로운 방을 만들어 보세요!
          </p>
          <button
            type="button"
            onClick={onExit}
            className="mt-5 w-full rounded-2xl bg-[#C4B9FF] py-3.5 text-sm font-extrabold text-[#121214]"
          >
            홈으로 돌아가기
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`mx-auto flex min-h-dvh flex-col px-4 py-3 safe-top safe-bottom ${
        mode === 'board' ? 'max-w-3xl' : 'max-w-md'
      }`}
    >
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1 rounded-xl bg-white/5 px-2.5 py-2 text-xs font-semibold text-zinc-300 hover:bg-white/10"
        >
          <ArrowLeft className="h-4 w-4" />
          <span className="hidden sm:inline">나가기</span>
        </button>

        <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-[#1B1B1F] px-3 py-1.5">
          {connStatus === 'connected' ? (
            <Wifi className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <WifiOff className="h-3.5 w-3.5 animate-pulse text-amber-400" />
          )}
          <span className="text-xs font-extrabold tracking-widest text-white tabular-nums">{roomCode}</span>
          {role && (
            <span
              className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                role === 'B'
                  ? 'bg-[#C4B9FF] text-[#121214]'
                  : role === 'A'
                    ? 'bg-white/15 text-white'
                    : 'bg-emerald-500/20 text-emerald-300'
              }`}
            >
              {role === 'BOARD' ? '보드' : `나: ${role}`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowQrModal(true)}
            className="rounded-xl bg-white/5 p-2 text-zinc-300 hover:bg-white/10"
            aria-label="QR 공유"
            title="QR 코드 보기"
          >
            <QrCode className="h-4 w-4 text-[#C4B9FF]" />
          </button>
          {!gameState.config.memoryMode && gameState.history.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHistory(true)}
              className="rounded-xl bg-white/5 p-2 text-zinc-300 hover:bg-white/10"
              aria-label="라운드 기록"
              title="라운드 기록"
            >
              <History className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={toggleSound}
            className="rounded-xl bg-white/5 p-2 text-zinc-300 hover:bg-white/10"
            aria-label="효과음 토글"
          >
            {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 text-zinc-500" />}
          </button>
          <button
            type="button"
            onClick={onOpenRules}
            className="rounded-xl bg-white/5 p-2 text-zinc-300 hover:bg-white/10"
            aria-label="규칙 보기"
          >
            <HelpCircle className="h-4 w-4 text-[#C4B9FF]" />
          </button>
        </div>
      </header>

      {/* Joining Spinner */}
      {role === null && (
        <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-white/10 border-t-[#C4B9FF]" />
          <p className="mt-4 text-base font-bold text-white">방 {roomCode}에 접속 중...</p>
          <p className="mt-1 text-xs text-zinc-400">
            {connStatus === 'connected' ? '방장 응답을 기다리는 중입니다' : '실시간 서버에 연결하는 중입니다'}
          </p>
          {slowJoin && (
            <div className="mt-5 w-full max-w-xs space-y-2.5 rounded-2xl border border-white/10 bg-[#1B1B1F] p-4">
              <p className="text-xs leading-relaxed text-zinc-300">
                연결이 지연되고 있습니다. 방장 화면이 열려 있는지 확인한 뒤 다시 시도해 주세요.
              </p>
              <button
                type="button"
                onClick={() => {
                  playTap();
                  setSlowJoin(false);
                  clientRef.current?.retryConnect();
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#C4B9FF] py-2.5 text-xs font-extrabold text-[#121214]"
              >
                <RotateCcw className="h-3.5 w-3.5" /> 다시 연결하기
              </button>
            </div>
          )}
        </div>
      )}

      {/* Waiting for Players + QR Codes */}
      {role !== null && gameState.phase === 'waiting_join' && (
        <div className="mt-4 flex flex-1 flex-col justify-between gap-4">
          {role === 'BOARD' ? (
            <div className="space-y-4">
              <div className="text-center">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#C4B9FF]/20 px-3 py-1 text-xs font-bold text-[#C4B9FF]">
                  <Sparkles className="h-3.5 w-3.5" /> 테이블 보드 모드
                </span>
                <h1 className="mt-2 text-2xl font-black text-white">두 플레이어가 QR을 스캔하세요</h1>
                <p className="mt-1 text-xs text-zinc-400">
                  각자 스마트폰 카메라로 A / B QR 코드를 찍으면 바로 시작됩니다.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="relative">
                  <QrCodeBox
                    url={joinUrlA}
                    badge={connectedSeats.A ? '플레이어 A · 접속 완료!' : '플레이어 A · 대기 중'}
                    badgeColor="dark"
                    size={180}
                    compact
                  />
                  {connectedSeats.A && (
                    <div className="mt-2 flex items-center justify-center gap-1 text-xs font-bold text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" /> 준비 완료
                    </div>
                  )}
                </div>
                <div className="relative">
                  <QrCodeBox
                    url={joinUrlB}
                    badge={connectedSeats.B ? '플레이어 B · 접속 완료!' : '플레이어 B · 대기 중'}
                    badgeColor="lavender"
                    size={180}
                    compact
                  />
                  {connectedSeats.B && (
                    <div className="mt-2 flex items-center justify-center gap-1 text-xs font-bold text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" /> 준비 완료
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="text-center">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#C4B9FF]/20 px-3 py-1 text-xs font-bold text-[#C4B9FF]">
                  상대방 기다리는 중
                </span>
                <h1 className="mt-2 text-2xl font-black text-white">QR 코드로 상대방 초대</h1>
                <p className="mt-1 text-xs text-zinc-400">
                  친구가 휴대폰 카메라로 아래 QR을 스캔하면 즉시 대결이 시작됩니다!
                </p>
              </div>

              <QrCodeBox
                url={joinUrlGeneral}
                badge={`방 코드: ${roomCode}`}
                subtitle="카메라 앱으로 스캔하거나 링크를 공유하세요"
                size={210}
              />
              {isLocalhost && (
                <p className="rounded-2xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-2.5 text-center text-xs text-amber-200">
                  현재 localhost 주소입니다. 다른 휴대폰으로 QR 접속하려면 배포 주소(tiifosia.github.io)에서 열어 주세요.
                </p>
              )}
            </div>
          )}

          {isCoordinator && <RuleConfigPanel config={gameState.config} onChange={handleConfigChange} />}
        </div>
      )}

      {/* Active Game Screen */}
      {role !== null && gameState.phase !== 'waiting_join' && (
        <div className="mt-3 flex flex-1 flex-col">
          {/* Round Progress & Scoreboard */}
          <div className="rounded-3xl border border-white/10 bg-[#1B1B1F] p-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#C4B9FF]">
                {gameState.isSuddenDeath
                  ? `동점 서든데스 · ${gameState.currentRound}판`
                  : `${gameState.currentSet}/${gameState.config.totalSets}세트 · ${gameState.currentRound}/${spec.roundsPerSet}라운드`}
              </span>
              <span className="text-zinc-400">{spec.label} ({spec.badge})</span>
            </div>

            <div className="mt-2.5 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <div
                className={`rounded-2xl p-2.5 text-center transition ${
                  role === 'A' ? 'bg-white/10 ring-1 ring-white/25' : 'bg-[#121214]'
                }`}
              >
                <div className="text-[11px] font-bold text-zinc-400">
                  플레이어 A {role === 'A' ? '(나)' : ''}
                </div>
                <div className="text-3xl font-black tabular-nums text-white">{gameState.scoreA}</div>
              </div>

              <div className="px-1 text-xs font-black text-zinc-600">:</div>

              <div
                className={`rounded-2xl p-2.5 text-center transition ${
                  role === 'B' ? 'bg-[#C4B9FF]/15 ring-1 ring-[#C4B9FF]/50' : 'bg-[#121214]'
                }`}
              >
                <div className="text-[11px] font-bold text-[#C4B9FF]">
                  플레이어 B {role === 'B' ? '(나)' : ''}
                </div>
                <div className="text-3xl font-black tabular-nums text-[#C4B9FF]">{gameState.scoreB}</div>
              </div>
            </div>

            {!gameState.isSuddenDeath && (
              <div className="mt-2.5 flex items-center justify-center gap-1.5">
                {Array.from({ length: spec.roundsPerSet }, (_, i) => i + 1).map((r) => (
                  <span
                    key={r}
                    className={`h-1.5 rounded-full transition-all ${
                      r < gameState.currentRound
                        ? 'w-5 bg-[#C4B9FF]'
                        : r === gameState.currentRound
                          ? 'w-7 bg-white'
                          : 'w-3 bg-white/15'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Center Phase Views */}
          <div className="mt-4 flex flex-1 flex-col justify-between">
            {/* Countdown Animation */}
            {countdownStep !== null && (
              <div className="animate-pop flex flex-1 flex-col items-center justify-center py-10 text-center">
                <div className="text-xs font-bold uppercase tracking-widest text-zinc-400">동시 공개</div>
                <div className="animate-beat mt-3 text-7xl font-black text-[#C4B9FF]">
                  {countdownStep === 1 ? '하나' : countdownStep === 2 ? '둘' : '셋!'}
                </div>
              </div>
            )}

            {/* Choosing Phase */}
            {countdownStep === null && gameState.phase === 'choosing' && (
              <>
                {/* Opponent / Both Lock Status */}
                <div className="space-y-3">
                  {role === 'BOARD' ? (
                    <div className="grid grid-cols-2 gap-3">
                      <div
                        className={`rounded-2xl border p-4 text-center ${
                          locks.lockedA
                            ? 'border-white/30 bg-white/10 text-white'
                            : 'border-white/10 bg-[#1B1B1F] text-zinc-400'
                        }`}
                      >
                        <div className="text-xs font-bold">플레이어 A</div>
                        <div className="mt-1.5 text-sm font-extrabold">
                          {locks.lockedA ? '선택 완료 ✓' : '숫자 고르는 중...'}
                        </div>
                      </div>
                      <div
                        className={`rounded-2xl border p-4 text-center ${
                          locks.lockedB
                            ? 'border-[#C4B9FF]/50 bg-[#C4B9FF]/15 text-[#C4B9FF]'
                            : 'border-white/10 bg-[#1B1B1F] text-zinc-400'
                        }`}
                      >
                        <div className="text-xs font-bold">플레이어 B</div>
                        <div className="mt-1.5 text-sm font-extrabold">
                          {locks.lockedB ? '선택 완료 ✓' : '숫자 고르는 중...'}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#1B1B1F] px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2.5 w-2.5 rounded-full ${
                            oppLocked ? 'bg-[#C4B9FF]' : 'animate-pulse bg-amber-400'
                          }`}
                        />
                        <span className="text-xs font-bold text-zinc-200">
                          {oppLocked ? '상대방 선택 완료! (공개 대기)' : '상대방이 숫자를 고르는 중...'}
                        </span>
                      </div>
                      {!gameState.config.memoryMode && !gameState.isSuddenDeath && oppUsed.length > 0 && (
                        <span className="text-[11px] font-semibold text-zinc-400 tabular-nums">
                          상대 사용: {[...oppUsed].sort((a, b) => a - b).join(', ')}
                        </span>
                      )}
                    </div>
                  )}

                  {gameState.isSuddenDeath && (
                    <div className="rounded-2xl border border-[#C4B9FF]/30 bg-[#C4B9FF]/10 px-4 py-2.5 text-center text-xs font-bold text-[#C4B9FF]">
                      동점 서든데스! 숫자 제한 없이 이번 판에서 점수를 따면 즉시 승리!
                    </div>
                  )}
                </div>

                {/* Player Hand Grid */}
                {isPlayer && (
                  <div className="my-auto py-4">
                    {myLocked ? (
                      <div className="animate-pop flex flex-col items-center rounded-3xl border border-[#C4B9FF]/30 bg-[#1B1B1F] p-8 text-center">
                        <div className="flex h-16 w-14 items-center justify-center rounded-2xl bg-[#C4B9FF] text-3xl font-black text-[#121214] tabular-nums">
                          {clientRef.current?.getPendingPick()?.num ?? selectedNum ?? '?'}
                        </div>
                        <div className="mt-4 flex items-center gap-1.5 text-base font-extrabold text-white">
                          <Lock className="h-4 w-4 text-[#C4B9FF]" /> 선택 완료!
                        </div>
                        <p className="mt-1 text-xs text-zinc-400">
                          상대방이 선택을 확정하면 “하나, 둘, 셋!”과 함께 동시 공개됩니다.
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="mb-2.5 flex items-center justify-between px-1">
                          <span className="text-xs font-bold text-zinc-400">낼 숫자를 선택하세요</span>
                          <span className="text-xs font-semibold text-zinc-500">
                            {gameState.isSuddenDeath
                              ? '모든 숫자 사용 가능'
                              : `남은 카드 ${availableNums.length}장 (1장은 끝까지 숨김)`}
                          </span>
                        </div>
                        <div
                          className={`grid gap-2.5 ${
                            spec.maxNum <= 4
                              ? 'grid-cols-2'
                              : spec.maxNum <= 6
                                ? 'grid-cols-3'
                                : 'grid-cols-4'
                          }`}
                        >
                          {Array.from({ length: spec.maxNum }, (_, i) => i + 1).map((num) => {
                            const isAvail = availableSet.has(num);
                            const isSel = selectedNum === num;
                            return (
                              <button
                                key={num}
                                type="button"
                                disabled={!isAvail}
                                onClick={() => {
                                  playTap();
                                  setSelectedNum(num);
                                }}
                                className={`flex aspect-[3/4] flex-col items-center justify-center rounded-2xl border text-4xl font-black tabular-nums transition active:scale-95 ${
                                  !isAvail
                                    ? 'border-white/5 bg-[#16161A] text-zinc-700'
                                    : isSel
                                      ? '-translate-y-1 border-[#C4B9FF] bg-[#C4B9FF] text-[#121214] shadow-[0_10px_28px_rgba(196,185,255,0.35)]'
                                      : 'border-white/15 bg-[#242429] text-white hover:border-white/30'
                                }`}
                              >
                                <span className={!isAvail ? 'line-through' : ''}>{num}</span>
                                {!isAvail && <span className="mt-1 text-[10px] font-semibold">사용함</span>}
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {isPlayer && !myLocked && (
                  <button
                    type="button"
                    disabled={selectedNum === null}
                    onClick={handleConfirmChoice}
                    className="w-full rounded-2xl bg-[#C4B9FF] py-4 text-base font-extrabold text-[#121214] shadow-lg transition active:scale-[0.98] disabled:bg-white/10 disabled:text-zinc-500"
                  >
                    {selectedNum !== null ? `${selectedNum}번 내기 확정` : '카드를 터치해 선택하세요'}
                  </button>
                )}

                {role === 'BOARD' && (
                  <div className="my-auto rounded-3xl border border-white/10 bg-[#1B1B1F] p-8 text-center text-sm text-zinc-400">
                    두 플레이어가 각자의 스마트폰에서 카드를 선택하고 있습니다...
                  </div>
                )}
              </>
            )}

            {/* Round Result Phase */}
            {countdownStep === null && gameState.phase === 'round_result' && gameState.lastRoundResult && (
              <div className="animate-pop my-auto space-y-5">
                <div className="text-center">
                  {gameState.lastRoundResult.outcome === 'one_diff' && (
                    <div>
                      <span className="inline-block rounded-full bg-[#C4B9FF] px-4 py-1 text-xs font-extrabold text-[#121214]">
                        {Math.abs(gameState.lastRoundResult.choiceA - gameState.lastRoundResult.choiceB) === 1
                          ? '딱 1 차이 · 한 끗 차이!'
                          : '1과 6 · 한 끗 차이!'}
                      </span>
                      <p className="mt-2 text-sm font-bold text-zinc-200">
                        작은 숫자를 낸{' '}
                        <span className="text-[#C4B9FF]">플레이어 {gameState.lastRoundResult.winner}</span>가
                        두 숫자의 합 +{Math.max(gameState.lastRoundResult.pointsA, gameState.lastRoundResult.pointsB)}점!
                      </p>
                    </div>
                  )}
                  {gameState.lastRoundResult.outcome === 'high' && (
                    <div>
                      <span className="inline-block rounded-full bg-white/15 px-4 py-1 text-xs font-extrabold text-white">
                        2 이상 차이 · 큰 숫자 승리
                      </span>
                      <p className="mt-2 text-sm font-bold text-zinc-200">
                        큰 숫자를 낸{' '}
                        <span className="text-[#C4B9FF]">플레이어 {gameState.lastRoundResult.winner}</span>가
                        +{Math.max(gameState.lastRoundResult.pointsA, gameState.lastRoundResult.pointsB)}점!
                      </p>
                    </div>
                  )}
                  {gameState.lastRoundResult.outcome === 'tie' && (
                    <div>
                      <span className="inline-block rounded-full bg-white/10 px-4 py-1 text-xs font-bold text-zinc-300">
                        같은 숫자 · 무승부
                      </span>
                      <p className="mt-2 text-sm text-zinc-400">둘 다 0점! 그대로 다음 라운드로 넘어갑니다.</p>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                  <div
                    className={`animate-reveal flex aspect-[3/4] flex-col items-center justify-center rounded-3xl p-4 ${
                      gameState.lastRoundResult.winner === 'A'
                        ? 'bg-[#C4B9FF] text-[#121214] shadow-[0_12px_36px_rgba(196,185,255,0.28)]'
                        : 'border border-white/10 bg-[#2A2A30] text-white'
                    }`}
                  >
                    <span className="text-xs font-bold opacity-75">
                      플레이어 A {role === 'A' ? '(나)' : ''}
                    </span>
                    <span className="mt-1 text-6xl font-black tabular-nums">
                      {gameState.lastRoundResult.choiceA}
                    </span>
                    {gameState.lastRoundResult.pointsA > 0 ? (
                      <span className="mt-3 rounded-full bg-[#121214] px-3 py-1 text-xs font-extrabold text-[#C4B9FF]">
                        +{gameState.lastRoundResult.pointsA}점
                      </span>
                    ) : (
                      <span className="mt-3 text-xs font-semibold opacity-50">+0점</span>
                    )}
                  </div>

                  <span className="text-sm font-black text-zinc-500">VS</span>

                  <div
                    className={`animate-reveal flex aspect-[3/4] flex-col items-center justify-center rounded-3xl p-4 ${
                      gameState.lastRoundResult.winner === 'B'
                        ? 'bg-[#C4B9FF] text-[#121214] shadow-[0_12px_36px_rgba(196,185,255,0.28)]'
                        : 'border border-white/10 bg-[#2A2A30] text-white'
                    }`}
                  >
                    <span className="text-xs font-bold opacity-75">
                      플레이어 B {role === 'B' ? '(나)' : ''}
                    </span>
                    <span className="mt-1 text-6xl font-black tabular-nums">
                      {gameState.lastRoundResult.choiceB}
                    </span>
                    {gameState.lastRoundResult.pointsB > 0 ? (
                      <span className="mt-3 rounded-full bg-[#121214] px-3 py-1 text-xs font-extrabold text-[#C4B9FF]">
                        +{gameState.lastRoundResult.pointsB}점
                      </span>
                    ) : (
                      <span className="mt-3 text-xs font-semibold opacity-50">+0점</span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleNext}
                  className="w-full rounded-2xl bg-[#C4B9FF] py-4 text-base font-extrabold text-[#121214] transition active:scale-[0.98]"
                >
                  {gameState.isSuddenDeath
                    ? gameState.lastRoundResult.winner
                      ? '최종 결과 보기'
                      : '서든데스 한 판 더!'
                    : gameState.currentRound < spec.roundsPerSet
                      ? '다음 라운드 →'
                      : '세트 결과 확인 →'}
                </button>
              </div>
            )}

            {/* Set End Phase */}
            {countdownStep === null && gameState.phase === 'set_end' && (
              <div className="animate-pop my-auto space-y-5 rounded-3xl border border-white/10 bg-[#1B1B1F] p-5 text-center">
                <div>
                  <span className="inline-block rounded-full bg-[#C4B9FF]/20 px-3 py-1 text-xs font-bold text-[#C4B9FF]">
                    {gameState.currentSet}세트 종료
                  </span>
                  <h2 className="mt-2 text-2xl font-black text-white">끝까지 숨긴 숫자 공개!</h2>
                  <p className="mt-1 text-xs text-zinc-400">
                    각자 끝까지 쓰지 않고 숨겨둔 1장의 카드입니다.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-white/10 bg-[#121214] p-4">
                    <div className="text-xs font-bold text-zinc-400">플레이어 A 숨김</div>
                    <div className="mt-2 text-5xl font-black tabular-nums text-white">
                      {getHiddenCard(gameState.usedA, spec.maxNum) ?? '-'}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-[#C4B9FF]/30 bg-[#121214] p-4">
                    <div className="text-xs font-bold text-[#C4B9FF]">플레이어 B 숨김</div>
                    <div className="mt-2 text-5xl font-black tabular-nums text-[#C4B9FF]">
                      {getHiddenCard(gameState.usedB, spec.maxNum) ?? '-'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleNext}
                  className="w-full rounded-2xl bg-[#C4B9FF] py-4 text-base font-extrabold text-[#121214] transition active:scale-[0.98]"
                >
                  {gameState.currentSet < gameState.config.totalSets
                    ? `${gameState.currentSet + 1}세트 시작 (1~${spec.maxNum} 리셋)`
                    : gameState.scoreA === gameState.scoreB
                      ? '동점입니다! 한 판 더 (서든데스)'
                      : '최종 승자 확인하기'}
                </button>
              </div>
            )}

            {/* Game End Phase */}
            {countdownStep === null && gameState.phase === 'game_end' && (
              <div className="animate-pop my-auto space-y-4">
                <div className="rounded-3xl border border-[#C4B9FF]/40 bg-[#1B1B1F] p-6 text-center">
                  <Trophy className="mx-auto h-12 w-12 text-[#C4B9FF]" />
                  <div className="mt-2 text-xs font-bold text-[#C4B9FF]">
                    {role === 'BOARD'
                      ? '최종 결과'
                      : role === gameState.winner
                        ? '승리했습니다!'
                        : '아쉽게 패배했습니다'}
                  </div>
                  <h2 className="mt-1 text-3xl font-black text-white">
                    플레이어 {gameState.winner} 승리!
                  </h2>
                  <div className="mt-2 text-xl font-black tabular-nums text-zinc-300">
                    {gameState.scoreA} : {gameState.scoreB}
                  </div>
                </div>

                {/* Full Match Log at End */}
                <div className="max-h-52 overflow-y-auto rounded-2xl border border-white/10 bg-[#1B1B1F] p-3">
                  <div className="mb-2 text-xs font-bold text-zinc-400">전체 라운드 기록</div>
                  <div className="space-y-1.5 text-xs">
                    {gameState.history.map((h, i) => (
                      <div
                        key={i}
                        className={`flex items-center justify-between rounded-xl px-3 py-2 tabular-nums ${
                          h.outcome === 'one_diff' ? 'bg-[#C4B9FF]/15 text-white' : 'bg-[#121214] text-zinc-300'
                        }`}
                      >
                        <span className="font-semibold text-zinc-400">
                          {h.isSuddenDeath ? `서든 ${h.round}` : `${h.set}S-${h.round}R`}
                        </span>
                        <span className="font-extrabold">
                          A <span className="text-white">{h.choiceA}</span> :{' '}
                          <span className="text-[#C4B9FF]">{h.choiceB}</span> B
                        </span>
                        <span className="font-bold text-[#C4B9FF]">
                          {h.winner ? `${h.winner} +${Math.max(h.pointsA, h.pointsB)}` : '0점'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={handleRematch}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#C4B9FF] py-4 text-sm font-extrabold text-[#121214] transition active:scale-[0.98]"
                  >
                    <RotateCcw className="h-4 w-4" /> 다시 하기
                  </button>
                  <button
                    type="button"
                    onClick={onExit}
                    className="flex-1 rounded-2xl bg-white/10 py-4 text-sm font-bold text-white"
                  >
                    홈으로
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* QR Reshare Modal */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#16161A] p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">QR 코드 입장 정보</h3>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="rounded-full bg-white/10 p-1.5 text-zinc-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {role === 'BOARD' ? (
              <div className="space-y-3">
                <QrCodeBox url={joinUrlA} badge="플레이어 A QR" badgeColor="dark" size={140} compact />
                <QrCodeBox url={joinUrlB} badge="플레이어 B QR" badgeColor="lavender" size={140} compact />
              </div>
            ) : (
              <QrCodeBox
                url={joinUrlGeneral}
                badge={`방 코드: ${roomCode}`}
                subtitle="친구가 QR을 스캔하면 바로 연결됩니다"
                size={200}
              />
            )}
          </div>
        </div>
      )}

      {/* History Modal */}
      {showHistory && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4">
          <div className="max-h-[75vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-white/10 bg-[#16161A] p-5 sm:rounded-3xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">라운드 진행 기록</h3>
              <button
                type="button"
                onClick={() => setShowHistory(false)}
                className="rounded-full bg-white/10 p-1.5 text-zinc-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              {gameState.history.map((h, i) => (
                <div
                  key={i}
                  className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 tabular-nums ${
                    h.outcome === 'one_diff' ? 'bg-[#C4B9FF]/15 text-white' : 'bg-[#1B1B1F] text-zinc-300'
                  }`}
                >
                  <span className="font-semibold text-zinc-400">
                    {h.isSuddenDeath ? `서든 ${h.round}` : `${h.set}세트 ${h.round}R`}
                  </span>
                  <span className="font-extrabold">
                    A {h.choiceA} vs {h.choiceB} B
                  </span>
                  <span className="font-bold text-[#C4B9FF]">
                    {h.outcome === 'one_diff'
                      ? `한 끗! ${h.winner} +${Math.max(h.pointsA, h.pointsB)}`
                      : h.winner
                        ? `${h.winner} +${Math.max(h.pointsA, h.pointsB)}`
                        : '무승부 0점'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
