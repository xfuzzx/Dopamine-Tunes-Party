import React from 'react';
import { Mic, MicOff, Headphones, PhoneCall, PhoneOff, Volume2, Radio, Sparkles } from 'lucide-react';
import { VoicePeer, RoomUser } from '../types/index.ts';

interface VoiceCallBarProps {
  inVoice: boolean;
  isMuted: boolean;
  isDeafened: boolean;
  isSpeaking: boolean;
  voicePeers: VoicePeer[];
  currentUser: RoomUser;
  onJoin: () => void;
  onLeave: () => void;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
}

export const VoiceCallBar: React.FC<VoiceCallBarProps> = ({
  inVoice,
  isMuted,
  isDeafened,
  isSpeaking,
  voicePeers,
  currentUser,
  onJoin,
  onLeave,
  onToggleMute,
  onToggleDeafen,
}) => {
  // Aggregate all connected voice peers including self if in voice
  const allVoiceParticipants = inVoice
    ? [
        {
          id: currentUser.id,
          name: `${currentUser.name} (You)`,
          avatarColor: currentUser.avatarColor,
          isMuted,
          isDeafened,
          isSpeaking,
        },
        ...voicePeers,
      ]
    : voicePeers;

  return (
    <div className="surface-card rounded-2xl px-3.5 py-3 flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        {/* Left: Compact Voice Icon + Label + Status */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border transition-all duration-150 ${
              inVoice
                ? 'bg-[#00ff66]/14 border-[#00ff66] text-[#00ff66] shadow-[0_0_12px_rgba(0,255,102,0.25)]'
                : 'bg-[#060709] border-white/[0.1] text-slate-400'
            }`}
          >
            {inVoice ? <Radio className="w-4 h-4 animate-pulse" /> : <PhoneCall className="w-3.5 h-3.5" />}
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono text-xs font-bold text-white tracking-wide whitespace-nowrap truncate">
              VOICE CALL
            </span>
            <span
              className={`text-[9px] font-mono px-1.5 py-0.5 rounded-md font-bold uppercase whitespace-nowrap shrink-0 tabular-nums ${
                inVoice
                  ? 'bg-[#00ff66] text-[#060709]'
                  : 'bg-white/[0.06] text-slate-400'
              }`}
            >
              {inVoice ? `${allVoiceParticipants.length} LIVE` : `${voicePeers.length} IN CALL`}
            </span>
          </div>
        </div>

        {/* Right: Compact Call Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {inVoice ? (
            <>
              <button
                onClick={onToggleMute}
                className={`h-8 px-2.5 rounded-lg border font-mono text-[11px] font-bold transition-all duration-150 active:scale-95 flex items-center gap-1 whitespace-nowrap ${
                  isMuted
                    ? 'bg-red-950/40 border-red-500/65 text-red-300 hover:bg-red-900/50'
                    : 'bg-[#060709] border-[#00ff66]/45 text-[#00ff66] hover:bg-[#00ff66]/12'
                }`}
                title={isMuted ? 'Unmute Microphone' : 'Mute Microphone'}
              >
                {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{isMuted ? 'MUTED' : 'MUTE'}</span>
              </button>

              <button
                onClick={onToggleDeafen}
                className={`h-8 px-2.5 rounded-lg border font-mono text-[11px] font-bold transition-all duration-150 active:scale-95 flex items-center gap-1 whitespace-nowrap ${
                  isDeafened
                    ? 'bg-amber-950/40 border-amber-500/65 text-amber-300 hover:bg-amber-900/50'
                    : 'bg-[#060709] border-white/[0.1] text-slate-300 hover:border-[#00ff66] hover:text-[#00ff66]'
                }`}
                title={isDeafened ? 'Undeafen Voice' : 'Deafen Voice'}
              >
                <Headphones className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={onLeave}
                className="h-8 px-2.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-mono text-[11px] font-bold transition-all duration-150 active:scale-95 flex items-center gap-1 whitespace-nowrap"
                title="Leave Voice Call"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                <span>LEAVE</span>
              </button>
            </>
          ) : (
            <button
              onClick={onJoin}
              className="h-8 px-3 bg-[#00ff66] hover:bg-[#33ff85] text-[#060709] font-mono text-[11px] font-extrabold rounded-lg shadow-[0_0_14px_rgba(0,255,102,0.28)] hover:shadow-[0_0_18px_rgba(0,255,102,0.42)] transition-all duration-150 active:scale-95 flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Mic className="w-3.5 h-3.5 stroke-[2.25]" />
              <span>JOIN VOICE CALL</span>
            </button>
          )}
        </div>
      </div>

      {/* Compact Active Voice Participants Strip (only shown when people are in call) */}
      {allVoiceParticipants.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pt-2 border-t border-white/[0.07]">
          {allVoiceParticipants.map((p) => (
            <div
              key={p.id}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#060709] border text-[10px] font-mono shrink-0 transition-all ${
                p.isSpeaking
                  ? 'border-[#00ff66] text-white shadow-[0_0_10px_rgba(0,255,102,0.3)]'
                  : 'border-white/[0.08] text-slate-300'
              }`}
              title={`${p.name} ${p.isSpeaking ? '(Speaking)' : p.isMuted ? '(Muted)' : ''}`}
            >
              <span
                className="w-4 h-4 rounded flex items-center justify-center text-[9px] font-bold text-black shrink-0"
                style={{ backgroundColor: p.avatarColor }}
              >
                {p.name.charAt(0).toUpperCase()}
              </span>
              <span className="max-w-[85px] truncate">{p.name}</span>
              {p.isMuted && <MicOff className="w-2.5 h-2.5 text-red-400 shrink-0" />}
              {p.isDeafened && !p.isMuted && <Headphones className="w-2.5 h-2.5 text-amber-400 shrink-0" />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
