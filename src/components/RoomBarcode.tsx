import React, { useEffect, useState, useMemo } from 'react';
import QRCode from 'qrcode';
import { QrCode, Barcode, Copy, Check, ExternalLink, Download, Sparkles } from 'lucide-react';

interface RoomBarcodeProps {
  roomCode: string;
  onDirectEnter?: (roomCode: string) => void;
  showToggleTabs?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const RoomBarcode: React.FC<RoomBarcodeProps> = ({
  roomCode,
  onDirectEnter,
  showToggleTabs = true,
  size = 'md',
  className = '',
}) => {
  const [activeBarcodeType, setActiveBarcodeType] = useState<'qr' | 'linear'>('qr');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  const cleanCode = useMemo(() => roomCode.trim().toUpperCase() || 'NEON-808', [roomCode]);

  const directJoinUrl = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
    return `${origin}/?room=${encodeURIComponent(cleanCode)}`;
  }, [cleanCode]);

  // Generate QR Code data URL
  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(
      directJoinUrl,
      {
        width: size === 'lg' ? 280 : size === 'sm' ? 140 : 200,
        margin: 1.5,
        color: {
          dark: '#00ff66',
          light: '#060709',
        },
        errorCorrectionLevel: 'M',
      },
      (err, url) => {
        if (!cancelled && !err && url) {
          setQrDataUrl(url);
        }
      }
    );

    return () => {
      cancelled = true;
    };
  }, [directJoinUrl, size]);

  // Generate deterministic pseudo-random 1D Barcode stripes for cleanCode
  const linearBars = useMemo(() => {
    let hash = 5381;
    for (let i = 0; i < cleanCode.length; i++) {
      hash = ((hash << 5) + hash) + cleanCode.charCodeAt(i);
    }

    const bars: { width: number; isGap: boolean }[] = [];
    // Start guard bars
    bars.push({ width: 3, isGap: false });
    bars.push({ width: 2, isGap: true });
    bars.push({ width: 3, isGap: false });
    bars.push({ width: 2, isGap: true });

    let seed = Math.abs(hash);
    const numBars = 32;
    for (let i = 0; i < numBars; i++) {
      seed = (seed * 9301 + 49297) % 233280;
      const width = (seed % 4) + 1.5;
      const isGap = i % 2 === 1;
      bars.push({ width, isGap });
    }

    // Stop guard bars
    bars.push({ width: 2, isGap: true });
    bars.push({ width: 3, isGap: false });
    bars.push({ width: 2, isGap: true });
    bars.push({ width: 3, isGap: false });

    return bars;
  }, [cleanCode]);

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(directJoinUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  const handleBarcodeClick = () => {
    if (onDirectEnter) {
      onDirectEnter(cleanCode);
    } else if (typeof window !== 'undefined') {
      window.location.href = directJoinUrl;
    }
  };

  const handleDownload = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `dopamine-party-barcode-${cleanCode}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div
      className={`surface-card rounded-2xl p-4 sm:p-5 flex flex-col items-center gap-3.5 relative overflow-hidden group ${className}`}
    >
      {/* Background Gritty Scanline Texture */}
      <div className="absolute inset-0 scanlines opacity-25 pointer-events-none" />

      {/* Header with Type Switcher */}
      <div className="w-full flex items-center justify-between gap-2 z-10 border-b border-white/[0.07] pb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <QrCode className="w-3.5 h-3.5 text-[#00ff66] shrink-0" />
          <span className="font-mono text-[11px] sm:text-xs font-bold text-white tracking-wider truncate">
            ROOM BARCODE PASS
          </span>
        </div>

        {showToggleTabs && (
          <div className="flex items-center bg-[#060709] p-0.5 rounded-lg border border-white/[0.08] shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveBarcodeType('qr');
              }}
              className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-bold flex items-center gap-1 transition-all duration-150 ${
                activeBarcodeType === 'qr'
                  ? 'bg-[#00ff66] text-[#060709] shadow-[0_0_10px_rgba(0,255,102,0.35)]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <QrCode className="w-3 h-3" />
              <span>QR</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveBarcodeType('linear');
              }}
              className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-bold flex items-center gap-1 transition-all duration-150 ${
                activeBarcodeType === 'linear'
                  ? 'bg-[#00ff66] text-[#060709] shadow-[0_0_10px_rgba(0,255,102,0.35)]'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Barcode className="w-3 h-3" />
              <span>1D</span>
            </button>
          </div>
        )}
      </div>

      {/* Main Barcode Display Container (Interactive / Click-to-Enter) */}
      <div
        onClick={handleBarcodeClick}
        className="w-full relative flex flex-col items-center justify-center p-3.5 sm:p-4 rounded-xl bg-[#040507] border border-[#00ff66]/25 hover:border-[#00ff66]/75 transition-all duration-200 cursor-pointer group/code shadow-[inset_0_0_18px_rgba(0,255,102,0.06)]"
        title="Tap or Scan to Enter Room Directly"
      >
        {/* Smooth Animated Laser Scanning Beam */}
        <div className="barcode-laser absolute inset-x-4 h-[1.5px] bg-gradient-to-r from-transparent via-[#00ff66] to-transparent shadow-[0_0_10px_#00ff66] pointer-events-none top-1/2" />

        {activeBarcodeType === 'qr' ? (
          /* 2D QR Barcode Image */
          <div className="relative flex flex-col items-center">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`Room Barcode for ${cleanCode}`}
                className={`rounded-xl border border-[#00ff66]/35 shadow-[0_0_18px_rgba(0,255,102,0.2)] transition-transform duration-200 group-hover/code:scale-[1.02] ${
                  size === 'lg' ? 'w-48 h-48 sm:w-56 sm:h-56' : size === 'sm' ? 'w-24 h-24' : 'w-36 h-36 sm:w-40 sm:h-40'
                }`}
              />
            ) : (
              <div className="w-36 h-36 flex items-center justify-center font-mono text-xs text-slate-500">
                GENERATING BARCODE...
              </div>
            )}
            <span className="mt-2.5 text-[10px] font-mono text-[#00ff66] tracking-wider font-bold">
              SCAN WITH PHONE CAMERA
            </span>
          </div>
        ) : (
          /* 1D Linear Barcode Stripes */
          <div className="w-full flex flex-col items-center justify-center py-2 px-1">
            <div className="flex items-center justify-center h-20 sm:h-24 w-full max-w-[280px] bg-[#020304] px-3 py-2 rounded-lg border border-[#00ff66]/25 overflow-hidden">
              <div className="flex items-stretch h-full w-full justify-between gap-[1px]">
                {linearBars.map((bar, idx) => (
                  <div
                    key={idx}
                    style={{ flexGrow: bar.width }}
                    className={`h-full ${
                      bar.isGap
                        ? 'bg-transparent'
                        : 'bg-[#00ff66] shadow-[0_0_6px_rgba(0,255,102,0.45)]'
                    }`}
                  />
                ))}
              </div>
            </div>
            <div className="mt-2 flex items-center gap-2 font-mono text-xs font-bold text-[#00ff66] tracking-[0.28em]">
              <span>*{cleanCode}*</span>
            </div>
          </div>
        )}

        {/* Hover / Direct Jump Action Strip */}
        <div className="mt-3 px-3.5 py-1.5 rounded-lg bg-[#00ff66]/12 group-hover/code:bg-[#00ff66] border border-[#00ff66]/50 text-[#00ff66] group-hover/code:text-[#060709] font-mono text-[11px] font-bold tracking-wider transition-all duration-150 flex items-center gap-1.5">
          <span>TAP BARCODE TO ENTER DIRECTLY</span>
          <ExternalLink className="w-3 h-3 stroke-[2.25]" />
        </div>
      </div>

      {/* Quick Action Footer */}
      <div className="w-full flex items-center justify-between gap-2 z-10 pt-0.5 text-[11px] font-mono">
        <span className="text-slate-400 font-medium truncate">
          ROOM <span className="text-slate-600">·</span> <strong className="text-white tabular-nums">{cleanCode}</strong>
        </span>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="h-7 px-2.5 rounded-lg bg-[#060709] hover:bg-[#00ff66]/15 border border-white/[0.1] hover:border-[#00ff66]/70 text-slate-300 hover:text-[#00ff66] font-mono text-[10px] font-bold transition-all flex items-center gap-1"
            title="Copy Direct Join Link"
          >
            {copied ? <Check className="w-3 h-3 text-[#00ff66]" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? 'COPIED' : 'COPY'}</span>
          </button>

          {qrDataUrl && (
            <button
              type="button"
              onClick={handleDownload}
              className="h-7 w-7 rounded-lg bg-[#060709] hover:bg-[#00ff66]/15 border border-white/[0.1] hover:border-[#00ff66]/70 text-slate-300 hover:text-[#00ff66] transition-all flex items-center justify-center"
              title="Download Barcode Badge"
            >
              <Download className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
