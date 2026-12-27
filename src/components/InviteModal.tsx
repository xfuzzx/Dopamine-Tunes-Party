import React, { useState } from 'react';
import { X, Copy, Check, Share2, LogIn, Plus } from 'lucide-react';
import { RoomBarcode } from './RoomBarcode.tsx';

interface InviteModalProps {
  isOpen: boolean;
  onClose: () => void;
  roomCode: string;
  onSwitchRoom: (newCode: string) => void;
  onReturnToLogin?: () => void;
}

export const InviteModal: React.FC<InviteModalProps> = ({
  isOpen,
  onClose,
  roomCode,
  onSwitchRoom,
  onReturnToLogin,
}) => {
  const [copied, setCopied] = useState<boolean>(false);
  const [customRoomInput, setCustomRoomInput] = useState<string>('');

  if (!isOpen) return null;

  const inviteUrl = `${window.location.origin}/?room=${encodeURIComponent(roomCode)}`;

  const handleCopyLink = () => {
    navigator.clipboard.writeText(inviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(roomCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleJoinCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customRoomInput.trim()) return;
    onSwitchRoom(customRoomInput.trim());
    setCustomRoomInput('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 ui-soft-fade">
      <div className="surface-card w-full max-w-md border border-[#00ff66]/40 rounded-2xl p-5 sm:p-6 shadow-[0_24px_60px_rgba(0,0,0,0.75),0_0_32px_rgba(0,255,102,0.18)] relative flex flex-col gap-4 ui-panel-reveal">
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close invite modal"
          className="absolute top-4 right-4 w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-[#00ff66] hover:bg-[#00ff66]/10 border border-transparent hover:border-[#00ff66]/30 transition-all cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Modal Title */}
        <div className="flex flex-col gap-1.5 pr-8">
          <div className="flex items-center gap-2 text-[#00ff66]">
            <Share2 className="w-3.5 h-3.5" />
            <span className="font-mono text-[10px] font-bold tracking-[0.16em]">TRANSMISSION FREQUENCY</span>
          </div>
          <h2 className="font-sans text-lg sm:text-xl font-extrabold tracking-tight text-white leading-snug">
            Invite Crew to Stream &amp; Voice
          </h2>
          <p className="text-xs font-sans text-slate-400 leading-relaxed">
            Share this invite code, barcode pass, or direct link. Anyone with the code joins your synchronized Dopamine stream and voice call instantly.
          </p>
        </div>

        {/* Room Barcode Component */}
        <RoomBarcode roomCode={roomCode} size="md" />

        {/* Code Box */}
        <div className="surface-inset p-3.5 rounded-xl border border-[#00ff66]/25 flex items-center justify-between gap-3">
          <div className="flex flex-col min-w-0">
            <span className="text-[10px] font-mono text-slate-500 tracking-wider">ROOM INVITE CODE</span>
            <span className="font-mono text-xl sm:text-2xl font-extrabold text-[#00ff66] tracking-widest tabular-nums neon-text-glow truncate">
              {roomCode}
            </span>
          </div>
          <button
            type="button"
            onClick={handleCopyCode}
            className="h-9 px-3 rounded-lg bg-[#0b0e13] border border-white/[0.1] hover:border-[#00ff66]/60 text-xs font-mono font-bold text-slate-200 hover:text-white flex items-center gap-1.5 transition-all active:scale-[0.98] shrink-0 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#00ff66]" /> : <Copy className="w-3.5 h-3.5 text-[#00ff66]" />}
            <span>{copied ? 'COPIED' : 'COPY'}</span>
          </button>
        </div>

        {/* Share Link Action */}
        <div className="flex flex-col gap-1.5">
          <label className="text-[10px] font-mono font-semibold text-slate-400 tracking-wider">DIRECT STREAM LINK</label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={inviteUrl}
              className="flex-1 h-9 bg-[#060709] border border-white/[0.09] focus:border-[#00ff66]/60 rounded-xl px-3 text-xs font-mono text-slate-300 outline-none select-all truncate transition-colors"
            />
            <button
              type="button"
              onClick={handleCopyLink}
              className="h-9 px-3.5 bg-[#00ff66] hover:bg-[#2fff80] text-[#060709] font-mono text-xs font-extrabold rounded-xl shadow-[0_0_14px_rgba(0,255,102,0.28)] transition-all active:scale-[0.98] flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : <Copy className="w-3.5 h-3.5 stroke-[2.25]" />}
              <span>{copied ? 'COPIED!' : 'COPY LINK'}</span>
            </button>
          </div>
        </div>

        {/* Switch / Create Custom Room Section */}
        <div className="pt-3.5 border-t border-white/[0.07] flex flex-col gap-2">
          <label className="text-[10px] font-mono font-semibold text-slate-400 tracking-wider">JOIN OR CREATE ANOTHER ROOM</label>
          <form onSubmit={handleJoinCustom} className="flex items-center gap-2">
            <input
              type="text"
              placeholder="e.g. CYBER-999 or VIP-LOUNGE"
              value={customRoomInput}
              onChange={(e) => setCustomRoomInput(e.target.value.toUpperCase())}
              className="flex-1 h-9 bg-[#060709] border border-white/[0.09] focus:border-[#00ff66]/80 focus:shadow-[0_0_0_3px_rgba(0,255,102,0.12)] rounded-xl px-3 text-xs font-mono text-white placeholder:text-slate-600 outline-none transition-all"
            />
            <button
              type="submit"
              disabled={!customRoomInput.trim()}
              className="h-9 px-3.5 bg-[#060709] hover:bg-[#00ff66]/15 border border-[#00ff66]/45 hover:border-[#00ff66] text-[#00ff66] font-mono text-xs font-bold rounded-xl transition-all active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
            >
              SWITCH
            </button>
          </form>

          {onReturnToLogin && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onReturnToLogin();
              }}
              className="mt-1 w-full h-9 rounded-xl bg-[#060709] hover:bg-white/[0.03] border border-white/[0.08] hover:border-[#00ff66]/45 font-mono text-[11px] font-semibold text-slate-300 hover:text-[#00ff66] flex items-center justify-center gap-1.5 transition-all active:scale-[0.99] cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>BACK TO PARTY LOGIN &amp; RECENT LIST</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
