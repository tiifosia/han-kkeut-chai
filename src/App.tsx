import { useEffect, useState } from 'react';
import { BookOpen, Monitor, QrCode, ScanLine, Smartphone, Users } from 'lucide-react';
import { GameArena } from './components/GameArena';
import { LocalPassPlay } from './components/LocalPassPlay';
import { ParsedJoinParams, QrScannerModal } from './components/QrScannerModal';
import { RulebookModal } from './components/RulebookModal';
import { PlayerRole } from './game/rules';
import { playTap } from './game/sound';
import { ClientMode, generateRoomCode } from './net/roomClient';

type ScreenState =
  | { view: 'home' }
  | { view: 'local' }
  | {
      view: 'online';
      roomCode: string;
      isCoordinator: boolean;
      mode: ClientMode;
      requestedRole?: PlayerRole;
    };

function readInitialScreen(): ScreenState {
  if (typeof window === 'undefined') return { view: 'home' };
  const params = new URLSearchParams(window.location.search);

  const hostRoom = params.get('host');
  if (hostRoom) {
    const cleanHost = hostRoom.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleanHost) {
      const modeParam = params.get('mode');
      return {
        view: 'online',
        roomCode: cleanHost,
        isCoordinator: true,
        mode: modeParam === 'board' ? 'board' : 'player',
      };
    }
  }

  const room = params.get('room');
  if (!room) return { view: 'home' };

  const cleanRoom = room.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleanRoom) return { view: 'home' };

  const roleParam = params.get('role');
  return {
    view: 'online',
    roomCode: cleanRoom,
    isCoordinator: false,
    mode: 'player',
    requestedRole: roleParam === 'A' || roleParam === 'B' ? roleParam : undefined,
  };
}

export function App() {
  const [screen, setScreen] = useState<ScreenState>(() => readInitialScreen());
  const [showRules, setShowRules] = useState(false);
  const [showScanner, setShowScanner] = useState(false);

  useEffect(() => {
    const onPopState = () => {
      setScreen(readInitialScreen());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const clearUrlParams = () => {
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  const handleCreateRoom = (mode: ClientMode) => {
    playTap();
    const roomCode = generateRoomCode(5);
    const modeQuery = mode === 'board' ? '&mode=board' : '';
    window.history.replaceState({}, '', `${window.location.pathname}?host=${roomCode}${modeQuery}`);
    setScreen({
      view: 'online',
      roomCode,
      isCoordinator: true,
      mode,
    });
  };

  const handleJoinDetected = (parsed: ParsedJoinParams) => {
    playTap();
    setShowScanner(false);
    const roleQuery = parsed.role ? `&role=${parsed.role}` : '';
    window.history.replaceState({}, '', `${window.location.pathname}?room=${parsed.room}${roleQuery}`);
    setScreen({
      view: 'online',
      roomCode: parsed.room,
      isCoordinator: false,
      mode: 'player',
      requestedRole: parsed.role,
    });
  };

  const handleExitToHome = () => {
    playTap();
    clearUrlParams();
    setScreen({ view: 'home' });
  };

  return (
    <>
      {screen.view === 'home' && (
        <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-between px-5 py-6 safe-top safe-bottom">
          {/* Header */}
          <div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C4B9FF]/15 px-3 py-1 text-xs font-bold text-[#C4B9FF]">
                <Users className="h-3.5 w-3.5" /> 2인용 숫자 수 싸움 게임
              </span>
              <button
                type="button"
                onClick={() => {
                  playTap();
                  setShowRules(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-semibold text-zinc-300 hover:bg-white/10"
              >
                <BookOpen className="h-3.5 w-3.5 text-[#C4B9FF]" /> 룰북
              </button>
            </div>

            <h1 className="mt-4 text-5xl font-black tracking-tight text-white">한 끗 차이</h1>
            <p className="mt-2 text-lg font-bold leading-snug text-zinc-200">
              크게 내면 이긴다.
              <br />
              <span className="text-[#C4B9FF]">딱 하나만 크면, 진다.</span>
            </p>
          </div>

          {/* Iconic 5 vs 4 Card Preview */}
          <div className="my-6 rounded-3xl border border-white/10 bg-[#1B1B1F] p-5">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
              <div className="flex flex-col items-center">
                <div className="flex aspect-[3/4] w-full max-w-[110px] items-center justify-center rounded-2xl bg-[#2E2E32] text-5xl font-black text-white tabular-nums shadow-inner">
                  5
                </div>
                <span className="mt-2 text-xs font-semibold text-zinc-400">플레이어 A</span>
              </div>

              <span className="text-xs font-black text-zinc-500">VS</span>

              <div className="flex flex-col items-center">
                <div className="flex aspect-[3/4] w-full max-w-[110px] items-center justify-center rounded-2xl bg-[#C4B9FF] text-5xl font-black text-[#121214] tabular-nums shadow-[0_10px_28px_rgba(196,185,255,0.28)]">
                  4
                </div>
                <span className="mt-2 text-xs font-extrabold text-[#C4B9FF]">플레이어 B +9점</span>
              </div>
            </div>
            <p className="mt-3 text-center text-xs text-zinc-400">
              5와 4는 딱 1 차이! 작은 숫자를 낸 B가 두 수의 합 <strong className="text-white">9점</strong>을 가져갑니다.
            </p>
          </div>

          {/* Primary QR Actions */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => handleCreateRoom('player')}
              className="flex w-full items-center justify-between rounded-2xl bg-[#C4B9FF] px-5 py-4 text-left text-[#121214] shadow-[0_10px_30px_rgba(196,185,255,0.25)] transition active:scale-[0.98]"
            >
              <div>
                <div className="text-base font-black">방 만들기 · QR 코드 생성</div>
                <div className="text-xs font-semibold opacity-75">
                  내 폰으로 방을 열고 상대가 QR을 스캔해 바로 대전
                </div>
              </div>
              <QrCode className="h-7 w-7 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => {
                playTap();
                setShowScanner(true);
              }}
              className="flex w-full items-center justify-between rounded-2xl border border-white/15 bg-[#1E1E24] px-5 py-3.5 text-left text-white transition active:scale-[0.98] hover:border-white/30"
            >
              <div>
                <div className="text-sm font-extrabold">QR 스캔 / 방 코드로 입장</div>
                <div className="text-xs text-zinc-400">기본 카메라로 찍거나 여기서 바로 스캔</div>
              </div>
              <ScanLine className="h-5 w-5 shrink-0 text-[#C4B9FF]" />
            </button>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => handleCreateRoom('board')}
                className="flex flex-col items-start justify-between rounded-2xl border border-white/10 bg-[#18181C] p-3.5 text-left transition active:scale-[0.98] hover:border-white/25"
              >
                <Monitor className="h-4 w-4 text-[#C4B9FF]" />
                <div className="mt-2">
                  <div className="text-xs font-bold text-white">보드 모드 (QR 2개)</div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">공용 화면에 A·B QR 띄우기</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  playTap();
                  setScreen({ view: 'local' });
                }}
                className="flex flex-col items-start justify-between rounded-2xl border border-white/10 bg-[#18181C] p-3.5 text-left transition active:scale-[0.98] hover:border-white/25"
              >
                <Smartphone className="h-4 w-4 text-[#C4B9FF]" />
                <div className="mt-2">
                  <div className="text-xs font-bold text-white">한 폰으로 번갈아 하기</div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">오프라인 1기기 로컬 대전</div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {screen.view === 'online' && (
        <GameArena
          roomCode={screen.roomCode}
          isCoordinator={screen.isCoordinator}
          mode={screen.mode}
          requestedRole={screen.requestedRole}
          onExit={handleExitToHome}
          onOpenRules={() => setShowRules(true)}
        />
      )}

      {screen.view === 'local' && (
        <LocalPassPlay onExit={handleExitToHome} onOpenRules={() => setShowRules(true)} />
      )}

      {showRules && <RulebookModal onClose={() => setShowRules(false)} />}
      {showScanner && (
        <QrScannerModal onClose={() => setShowScanner(false)} onDetected={handleJoinDetected} />
      )}
    </>
  );
}

export default App;
