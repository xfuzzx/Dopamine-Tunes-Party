import React, { useState } from 'react';
import { ListMusic, Lightbulb, Play, Trash2, ThumbsUp, ArrowUpRight, Plus, Disc, Lock } from 'lucide-react';
import { Track, SongSuggestion } from '../types/index.ts';

interface QueueAndSuggestionsProps {
  queue: Track[];
  currentTrackId: string | null;
  suggestions: SongSuggestion[];
  currentUserId: string;
  isHost: boolean;
  isFullAccess: boolean;
  onPlayTrack: (trackId: string) => void;
  onRemoveTrack: (trackId: string) => void;
  onClearQueue: () => void;
  onVoteSuggestion: (suggestionId: string) => void;
  onPromoteSuggestion: (suggestionId: string) => void;
  onAddSuggestion: (title: string, artist: string, note?: string) => void;
}

export const QueueAndSuggestions: React.FC<QueueAndSuggestionsProps> = ({
  queue,
  currentTrackId,
  suggestions,
  currentUserId,
  isHost,
  isFullAccess,
  onPlayTrack,
  onRemoveTrack,
  onClearQueue,
  onVoteSuggestion,
  onPromoteSuggestion,
  onAddSuggestion,
}) => {
  const [activeTab, setActiveTab] = useState<'queue' | 'suggestions'>('queue');
  const [showSuggestForm, setShowSuggestForm] = useState<boolean>(false);
  const [suggestTitle, setSuggestTitle] = useState<string>('');
  const [suggestArtist, setSuggestArtist] = useState<string>('');
  const [suggestNote, setSuggestNote] = useState<string>('');
  const [userRating, setUserRating] = useState<number>(5);
  const [confirmClearQueue, setConfirmClearQueue] = useState<boolean>(false);

  const formatDuration = (sec?: number) => {
    if (!sec || isNaN(sec)) return '--:--';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const handleSuggestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!suggestTitle.trim()) return;
    onAddSuggestion(suggestTitle.trim(), suggestArtist.trim() || 'Various', suggestNote.trim());
    setSuggestTitle('');
    setSuggestArtist('');
    setSuggestNote('');
    setShowSuggestForm(false);
  };

  return (
    <div className="surface-card rounded-2xl p-4 md:p-5 flex flex-col gap-4 h-full">
      {/* Header Segmented Tabs */}
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] pb-3">
        <div className="flex items-center gap-1 p-1 bg-[#060709] rounded-xl border border-white/[0.07] min-w-0">
          <button
            onClick={() => setActiveTab('queue')}
            className={`h-8 flex items-center gap-1.5 px-2.5 sm:px-3 rounded-lg font-mono text-[11px] sm:text-xs font-bold whitespace-nowrap transition-all duration-150 tabular-nums ${
              activeTab === 'queue'
                ? 'bg-[#00ff66]/15 border border-[#00ff66]/70 text-[#00ff66] shadow-[0_0_12px_rgba(0,255,102,0.16)]'
                : 'border border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <ListMusic className="w-3.5 h-3.5 shrink-0" />
            <span className="sm:hidden">QUEUE ({queue.length})</span>
            <span className="hidden sm:inline">ROOM QUEUE ({queue.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('suggestions')}
            className={`h-8 flex items-center gap-1.5 px-2.5 sm:px-3 rounded-lg font-mono text-[11px] sm:text-xs font-bold whitespace-nowrap transition-all duration-150 tabular-nums ${
              activeTab === 'suggestions'
                ? 'bg-[#00ff66]/15 border border-[#00ff66]/70 text-[#00ff66] shadow-[0_0_12px_rgba(0,255,102,0.16)]'
                : 'border border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <Lightbulb className="w-3.5 h-3.5 shrink-0" />
            <span className="sm:hidden">SUGGEST ({suggestions.length})</span>
            <span className="hidden sm:inline">SUGGESTIONS ({suggestions.length})</span>
          </button>
        </div>

        {activeTab === 'suggestions' && (
          <button
            onClick={() => setShowSuggestForm(!showSuggestForm)}
            className="h-8 flex items-center gap-1 px-3 bg-[#00ff66] hover:bg-[#33ff85] text-[#060709] font-mono text-[11px] sm:text-xs font-extrabold rounded-lg shadow-[0_0_12px_rgba(0,255,102,0.28)] whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.97]"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span className="sm:hidden">{showSuggestForm ? 'CANCEL' : 'SUGGEST'}</span>
            <span className="hidden sm:inline">{showSuggestForm ? 'CANCEL' : 'SUGGEST SONG'}</span>
          </button>
        )}
      </div>

      {/* Suggestion Form Modal / Drawer */}
      {showSuggestForm && activeTab === 'suggestions' && (
        <form onSubmit={handleSuggestSubmit} className="ui-panel-reveal p-3.5 bg-[#060709] border border-[#00ff66]/30 rounded-xl flex flex-col gap-2.5">
          <div className="flex items-center justify-between text-xs font-mono text-[#00ff66] font-bold">
            <span>PROPOSE A TRACK TO THE ROOM</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Song Title *"
              required
              value={suggestTitle}
              onChange={(e) => setSuggestTitle(e.target.value)}
              className="bg-[#0b0e13] border border-white/[0.1] focus:border-[#00ff66] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none transition-colors"
            />
            <input
              type="text"
              placeholder="Artist / Band"
              value={suggestArtist}
              onChange={(e) => setSuggestArtist(e.target.value)}
              className="bg-[#0b0e13] border border-white/[0.1] focus:border-[#00ff66] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none transition-colors"
            />
          </div>
          <input
            type="text"
            placeholder="Why you suggest it (e.g. 'Insane beat drop at 2:00')"
            value={suggestNote}
            onChange={(e) => setSuggestNote(e.target.value)}
            className="bg-[#0b0e13] border border-white/[0.1] focus:border-[#00ff66] rounded-lg px-3 py-2 text-xs font-sans text-white outline-none transition-colors"
          />
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowSuggestForm(false)}
              className="px-3 py-1.5 bg-white/[0.06] hover:bg-white/[0.1] text-slate-300 rounded-lg font-mono text-xs transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3.5 py-1.5 bg-[#00ff66] hover:bg-[#33ff85] text-[#060709] font-extrabold rounded-lg font-mono text-xs shadow-[0_0_10px_rgba(0,255,102,0.28)] transition-all active:scale-[0.97]"
            >
              Submit Suggestion
            </button>
          </div>
        </form>
      )}

      {/* Tab 1: Queue Content */}
      {activeTab === 'queue' && (
        <div className="flex flex-col gap-2.5 overflow-y-auto max-h-[460px] pr-1">
          {/* Rate Song Display Bar directly above queue container */}
          <div className="p-3 bg-[#060709] border border-[#00ff66]/25 rounded-xl flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[11px] font-mono text-[#00ff66] font-bold shrink-0">RATE SONG:</span>
              <span className="text-xs font-medium text-slate-200 truncate">
                {queue.find(t => t.id === currentTrackId)?.title || 'Current Stream Track'}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setUserRating(star)}
                  className={`w-6 h-6 rounded-md flex items-center justify-center font-mono text-xs font-bold transition-all duration-150 active:scale-90 ${
                    star <= userRating
                      ? 'bg-[#00ff66] text-[#060709] shadow-[0_0_8px_rgba(0,255,102,0.45)]'
                      : 'bg-white/[0.06] text-slate-400 hover:text-white'
                  }`}
                  title={`Rate ${star} stars`}
                >
                  ★
                </button>
              ))}
            </div>
          </div>

          {/* Remove All Queue Button (Full Access Only) with Confirmation Step */}
          {isFullAccess && queue.length > 0 && (
            <div className="flex items-center justify-end">
              {confirmClearQueue ? (
                <div className="flex items-center gap-2 p-2 rounded-xl bg-red-950/45 border border-red-500/55 text-xs font-mono">
                  <span className="text-red-200">Clear all upcoming tracks?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearQueue();
                      setConfirmClearQueue(false);
                    }}
                    className="px-2.5 py-1 bg-red-600 hover:bg-red-500 text-white font-bold rounded-lg transition-colors"
                  >
                    Yes, Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearQueue(false)}
                    className="px-2.5 py-1 bg-white/[0.08] hover:bg-white/[0.12] text-slate-300 rounded-lg transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearQueue(true)}
                  className="px-3 py-1.5 rounded-lg bg-[#060709] hover:bg-red-950/35 border border-white/[0.08] hover:border-red-500/50 text-slate-400 hover:text-red-300 font-mono text-[11px] font-semibold transition-all flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove All Queue</span>
                </button>
              )}
            </div>
          )}

          {queue.length === 0 ? (
            <div className="text-center py-12 flex flex-col items-center justify-center gap-2.5 text-slate-400 text-xs">
              <Disc className="w-8 h-8 stroke-[1.5] text-slate-600" />
              <span className="font-mono font-bold text-slate-300">THE ROOM QUEUE IS EMPTY</span>
              <span className="text-slate-500 max-w-xs">Upload music or choose from suggestions to get the stream jumping.</span>
            </div>
          ) : (
            queue.map((track, idx) => {
              const isCurrent = track.id === currentTrackId;

              return (
                <div
                  key={track.id}
                  className={`flex items-center justify-between gap-3 p-3 rounded-xl border transition-all duration-150 ${
                    isCurrent
                      ? 'bg-[#00ff66]/10 border-[#00ff66]/75 shadow-[0_0_18px_rgba(0,255,102,0.14)]'
                      : 'bg-[#060709] border-white/[0.07] hover:border-[#00ff66]/35 hover:bg-[#090c11]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono text-xs font-bold text-slate-500 w-5 text-right shrink-0 tabular-nums">
                      {isCurrent ? (
                        <span className="text-[#00ff66] inline-block animate-pulse">▶</span>
                      ) : (
                        `${idx + 1}`
                      )}
                    </span>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`text-xs md:text-sm font-bold truncate ${isCurrent ? 'text-[#00ff66]' : 'text-white'}`}>
                          {track.title}
                        </span>
                        {isCurrent && (
                          <span className="text-[9px] font-mono px-1.5 py-0.5 bg-[#00ff66] text-[#060709] font-extrabold rounded tracking-wider shrink-0">
                            PLAYING
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400 mt-0.5 truncate tabular-nums">
                        <span className="truncate">{track.artist}</span>
                        <span className="text-slate-600">·</span>
                        <span className="shrink-0">{formatDuration(track.duration)}</span>
                        {track.uploaderName && (
                          <>
                            <span className="text-slate-600">·</span>
                            <span className="text-slate-500 truncate">via {track.uploaderName}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isFullAccess ? (
                      <>
                        {!isCurrent && (
                          <button
                            onClick={() => onPlayTrack(track.id)}
                            className="p-1.5 rounded-lg bg-[#0b0e13] border border-white/[0.1] hover:border-[#00ff66] hover:bg-[#00ff66]/10 text-slate-300 hover:text-[#00ff66] transition-all duration-150 active:scale-90"
                            title="Stream this track now"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                          </button>
                        )}

                        <button
                          onClick={() => onRemoveTrack(track.id)}
                          className="p-1.5 rounded-lg bg-[#0b0e13] border border-white/[0.1] hover:border-red-500/55 hover:bg-red-950/30 text-slate-400 hover:text-red-300 transition-all duration-150 active:scale-90"
                          title="Remove from queue"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      !isCurrent && (
                        <span className="p-1.5 text-slate-600" title="Full Access or Admin Host required to control queue playback">
                          <Lock className="w-3 h-3" />
                        </span>
                      )
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Tab 2: Suggestions Content */}
      {activeTab === 'suggestions' && (
        <div className="flex flex-col gap-2.5 overflow-y-auto max-h-[460px] pr-1">
          {suggestions.length === 0 ? (
            <div className="text-center py-12 flex flex-col items-center justify-center gap-2.5 text-slate-400 text-xs">
              <Lightbulb className="w-8 h-8 stroke-[1.5] text-slate-600" />
              <span className="font-mono font-bold text-slate-300">NO SONG SUGGESTIONS YET</span>
              <span className="text-slate-500 max-w-xs">Click &ldquo;SUGGEST SONG&rdquo; to pitch your favorite tracks to the room.</span>
            </div>
          ) : (
            suggestions.map((sug) => {
              const hasVoted = sug.votes.includes(currentUserId);

              return (
                <div
                  key={sug.id}
                  className="p-3.5 rounded-xl bg-[#060709] border border-white/[0.07] hover:border-[#00ff66]/35 transition-all duration-150 flex flex-col gap-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h4 className="text-xs md:text-sm font-bold text-white truncate">
                        {sug.title}
                      </h4>
                      <p className="font-mono text-[11px] text-[#00ff66] truncate mt-0.5">
                        {sug.artist}
                      </p>
                      {sug.note && (
                        <p className="text-xs text-slate-400 mt-1.5 italic leading-relaxed">
                          &ldquo;{sug.note}&rdquo;
                        </p>
                      )}
                      <span className="text-[10px] font-mono text-slate-500 block mt-1.5">
                        Pitched by {sug.suggestedBy.name}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {/* Upvote Button */}
                      <button
                        onClick={() => onVoteSuggestion(sug.id)}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold transition-all duration-150 active:scale-95 tabular-nums ${
                          hasVoted
                            ? 'bg-[#00ff66] text-[#060709] shadow-[0_0_12px_rgba(0,255,102,0.35)]'
                            : 'bg-[#0b0e13] border border-white/[0.1] text-slate-300 hover:border-[#00ff66] hover:text-[#00ff66]'
                        }`}
                        title={hasVoted ? 'Remove upvote' : 'Upvote this suggestion'}
                      >
                        <ThumbsUp className="w-3 h-3" />
                        <span>{sug.votes.length}</span>
                      </button>

                      {/* Promote into queue (Full Access / Admin Host) */}
                      {isFullAccess && (
                        <button
                          onClick={() => onPromoteSuggestion(sug.id)}
                          className="flex items-center gap-1 px-2.5 py-1.5 bg-[#00ff66]/14 hover:bg-[#00ff66]/25 border border-[#00ff66]/55 text-[#00ff66] rounded-lg text-[11px] font-mono font-bold transition-all duration-150 active:scale-95"
                          title="Add this suggestion directly to the stream queue"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          <span>QUEUE</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
