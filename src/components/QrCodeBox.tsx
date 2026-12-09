import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy } from 'lucide-react';

interface QrCodeBoxProps {
  url: string;
  title?: string;
  subtitle?: string;
  badge?: string;
  badgeColor?: 'lavender' | 'dark';
  size?: number;
  compact?: boolean;
}

export function QrCodeBox({
  url,
  title,
  subtitle,
  badge,
  badgeColor = 'lavender',
  size = 220,
  compact = false,
}: QrCodeBoxProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(url, {
      width: size * 2,
      margin: 3,
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
    })
      .then((res) => {
        if (active) setDataUrl(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [url, size]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback
    }
  };

  return (
    <div
      className={`flex flex-col items-center rounded-3xl border border-white/10 bg-[#1B1B1F] ${
        compact ? 'p-4' : 'p-5'
      }`}
    >
      {badge && (
        <span
          className={`mb-2.5 inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${
            badgeColor === 'lavender'
              ? 'bg-[#C4B9FF] text-[#121214]'
              : 'bg-[#2E2E32] text-white'
          }`}
        >
          {badge}
        </span>
      )}
      {title && <div className="text-center text-sm font-bold text-white">{title}</div>}
      {subtitle && <div className="mt-0.5 text-center text-xs text-zinc-400">{subtitle}</div>}

      <div
        className="mt-3 overflow-hidden rounded-2xl bg-white p-2.5 shadow-lg"
        style={{ width: size, height: size }}
      >
        {dataUrl ? (
          <img
            src={dataUrl}
            alt="게임 접속 QR 코드"
            className="h-full w-full select-none object-contain"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-zinc-400">
            QR 생성 중...
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={handleCopy}
        className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-300 transition active:scale-95 hover:bg-white/10"
      >
        {copied ? (
          <>
            <Check className="h-3.5 w-3.5 text-[#C4B9FF]" />
            <span className="text-[#C4B9FF]">링크 복사됨</span>
          </>
        ) : (
          <>
            <Copy className="h-3.5 w-3.5" />
            <span>초대 링크 복사</span>
          </>
        )}
      </button>
    </div>
  );
}
