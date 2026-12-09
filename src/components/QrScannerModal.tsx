import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, X } from 'lucide-react';
import { PlayerRole } from '../game/rules';

export interface ParsedJoinParams {
  room: string;
  role?: PlayerRole;
  brokerIdx?: number;
}

export function parseJoinInput(raw: string): ParsedJoinParams | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    const room = url.searchParams.get('room') || url.searchParams.get('host');
    if (room) {
      const roleParam = url.searchParams.get('role');
      const bParam = url.searchParams.get('b');
      return {
        room: room.toUpperCase().replace(/[^A-Z0-9]/g, ''),
        role: roleParam === 'A' || roleParam === 'B' ? roleParam : undefined,
        brokerIdx: bParam !== null && !Number.isNaN(Number(bParam)) ? Number(bParam) : undefined,
      };
    }
  } catch {
    // Not a URL — try treating as a room code
  }

  const codeOnly = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (codeOnly.length >= 4 && codeOnly.length <= 8) {
    return { room: codeOnly };
  }
  return null;
}

interface QrScannerModalProps {
  onClose: () => void;
  onDetected: (params: ParsedJoinParams) => void;
}

export function QrScannerModal({ onClose, onDetected }: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [error, setError] = useState<string>('');
  const [manualCode, setManualCode] = useState('');

  useEffect(() => {
    let stream: MediaStream | null = null;
    let rafId = 0;
    let stopped = false;

    async function startCamera() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('이 브라우저에서는 카메라 스캔을 지원하지 않습니다. 기본 카메라 앱으로 QR을 찍거나 방 코드를 입력해 주세요.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const scan = () => {
          if (stopped) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState === v.HAVE_ENOUGH_DATA) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const imgData = ctx.getImageData(0, 0, c.width, c.height);
              const code = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'attemptBoth',
              });
              if (code && code.data) {
                const parsed = parseJoinInput(code.data);
                if (parsed) {
                  stopped = true;
                  stream?.getTracks().forEach((t) => t.stop());
                  onDetected(parsed);
                  return;
                }
              }
            }
          }
          rafId = requestAnimationFrame(scan);
        };
        rafId = requestAnimationFrame(scan);
      } catch {
        setError('카메라 접근 권한이 필요합니다. 기본 카메라 앱으로 상대방의 QR 코드를 찍어도 바로 접속됩니다!');
      }
    }

    startCamera();

    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onDetected]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseJoinInput(manualCode);
    if (parsed) {
      onDetected(parsed);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#1B1B1F] p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Camera className="h-5 w-5 text-[#C4B9FF]" />
            <h2 className="text-base font-bold text-white">QR 코드 스캔 & 방 입장</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-white/5 p-2 text-zinc-400 hover:bg-white/10 hover:text-white"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative mt-4 aspect-square w-full overflow-hidden rounded-2xl bg-black">
          <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
          <canvas ref={canvasRef} className="hidden" />
          {!error && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-48 w-48 rounded-3xl border-2 border-[#C4B9FF] shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
            </div>
          )}
          {error && (
            <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm leading-relaxed text-zinc-300">
              {error}
            </div>
          )}
        </div>

        <form onSubmit={handleManualSubmit} className="mt-4 flex gap-2">
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value.toUpperCase())}
            placeholder="방 코드 입력 (예: 7K3M9)"
            maxLength={8}
            className="flex-1 rounded-xl border border-white/10 bg-[#121214] px-3.5 py-2.5 text-sm font-semibold tracking-wider text-white placeholder:font-normal placeholder:tracking-normal placeholder:text-zinc-500 focus:border-[#C4B9FF] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!parseJoinInput(manualCode)}
            className="rounded-xl bg-[#C4B9FF] px-4 py-2.5 text-sm font-bold text-[#121214] transition disabled:opacity-40"
          >
            입장
          </button>
        </form>
      </div>
    </div>
  );
}
