import React from 'react';
import { Flame, Zap, Skull, Repeat, ThumbsUp, History, Sparkles } from 'lucide-react';
import { PreviousTrackVote } from '../types/index.ts';

interface PreviousSongVoteProps {
  previousVote: PreviousTrackVote | null;
  currentUserId: string;
  onVote: (reaction: 'fire' | 'vibe' | 'heavy' | 'encore') => void;
}

export const PreviousSongVote: React.FC<PreviousSongVoteProps> = ({
  previousVote,
  currentUserId,
  onVote,
}) => {
  if (!previousVote || !previousVote.track) {
    return null;
  }

  const { track, votes } = previousVote;
  const hasVotedFire = votes.fire.includes(currentUserId);
  const hasVotedVibe = votes.vibe.includes(currentUserId);
  const hasVotedHeavy = votes.heavy.includes(currentUserId);
  const hasVotedEncore = votes.encore.includes(currentUserId);

  return (
    <div className="surface-card rounded-2xl p-3.5 md:p-4 flex flex-col sm:flex-row items-center justify-between gap-3 ui-panel-reveal">
      {/* Left: Previous Track Info */}
      <div className="flex items-center gap-3 min-w-0 w-full sm:w-auto">
        <div className="w-9 h-9 rounded-xl bg-[#00ff66]/10 border border-[#00ff66]/35 flex items-center justify-center text-[#00ff66] shrink-0">
          <History className="w-4 h-4" />
        </div>

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono text-[#00ff66] font-bold uppercase tracking-wider">
              RATE PREVIOUS SONG
            </span>
          </div>
          <p className="font-sans text-[13px] font-bold text-white truncate mt-0.5">
            {track.title} <span className="text-slate-400 font-medium">· {track.artist}</span>
          </p>
        </div>
      </div>

      {/* Right: Vote Buttons */}
      <div className="flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto justify-end shrink-0">
        <button
          type="button"
          onClick={() => onVote('fire')}
          className={`h-8 flex items-center gap-1.5 px-2.5 rounded-lg font-mono text-xs font-bold tabular-nums transition-all active:scale-95 cursor-pointer ${
            hasVotedFire
              ? 'bg-[#00ff66] text-black shadow-[0_0_12px_rgba(0,255,102,0.35)]'
              : 'bg-[#060709] border border-white/[0.09] text-slate-300 hover:border-[#00ff66]/60 hover:text-[#00ff66]'
          }`}
          title="Rate: Banger / Fire"
        >
          <Flame className="w-3.5 h-3.5" />
          <span>{votes.fire.length}</span>
        </button>

        <button
          type="button"
          onClick={() => onVote('vibe')}
          className={`h-8 flex items-center gap-1.5 px-2.5 rounded-lg font-mono text-xs font-bold tabular-nums transition-all active:scale-95 cursor-pointer ${
            hasVotedVibe
              ? 'bg-[#00ff66] text-black shadow-[0_0_12px_rgba(0,255,102,0.35)]'
              : 'bg-[#060709] border border-white/[0.09] text-slate-300 hover:border-[#00ff66]/60 hover:text-[#00ff66]'
          }`}
          title="Rate: Electric Vibe"
        >
          <Zap className="w-3.5 h-3.5" />
          <span>{votes.vibe.length}</span>
        </button>

        <button
          type="button"
          onClick={() => onVote('heavy')}
          className={`h-8 flex items-center gap-1.5 px-2.5 rounded-lg font-mono text-xs font-bold tabular-nums transition-all active:scale-95 cursor-pointer ${
            hasVotedHeavy
              ? 'bg-[#00ff66] text-black shadow-[0_0_12px_rgba(0,255,102,0.35)]'
              : 'bg-[#060709] border border-white/[0.09] text-slate-300 hover:border-[#00ff66]/60 hover:text-[#00ff66]'
          }`}
          title="Rate: Dark / Heavy"
        >
          <Skull className="w-3.5 h-3.5" />
          <span>{votes.heavy.length}</span>
        </button>

        {/* Encore Vote Button */}
        <button
          type="button"
          onClick={() => onVote('encore')}
          className={`h-8 flex items-center gap-1.5 px-3 rounded-lg font-mono text-xs font-bold border tabular-nums transition-all active:scale-95 cursor-pointer ${
            hasVotedEncore
              ? 'bg-[#00ff66]/18 border-[#00ff66] text-[#00ff66] shadow-[0_0_12px_rgba(0,255,102,0.25)]'
              : 'bg-[#060709] border-white/[0.09] text-slate-300 hover:border-[#00ff66]/60 hover:text-white'
          }`}
          title="Vote to Encore / Replay this track in the queue"
        >
          <Repeat className="w-3.5 h-3.5 text-[#00ff66]" />
          <span>ENCORE ({votes.encore.length})</span>
        </button>
      </div>
    </div>
  );
};
