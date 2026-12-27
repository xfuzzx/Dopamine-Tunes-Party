import React, { useState } from 'react';
import { Search, Play, Plus, ListMusic, Disc3, Loader2, ArrowLeft, Lightbulb, Music2, Globe } from 'lucide-react';
import { Track, PlaylistSearchResult } from '../types/index.ts';

interface MusicSearchPanelProps {
  isHost: boolean;
  canControlPlayback?: boolean;
  canUpload: boolean;
  userName: string;
  onPlayTrackNow: (track: Track) => void;
  onQueueTrack: (track: Track) => void;
  onQueuePlaylist: (tracks: Track[], playFirst: boolean, playlistTitle: string) => void;
  onSuggestTrack: (track: Track) => void;
}

type SearchType = 'songs' | 'playlists';
type SearchSource = 'all' | 'youtube' | 'audius' | 'archive' | 'melting-tapes';

const SOURCE_LABELS: Record<string, { label: string; color: string }> = {
  youtube: { label: 'YT MUSIC', color: 'text-red-300 border-red-500/40 bg-red-950/30' },
  audius: { label: 'AUDIUS', color: 'text-purple-300 border-purple-500/40 bg-purple-950/30' },
  archive: { label: 'OPEN ARCHIVE', color: 'text-cyan-300 border-cyan-500/40 bg-cyan-950/30' },
  'melting-tapes': { label: 'MELTING TAPES', color: 'text-emerald-300 border-emerald-500/40 bg-emerald-950/30' },
};

export const MusicSearchPanel: React.FC<MusicSearchPanelProps> = ({
  isHost,
  canControlPlayback,
  canUpload,
  userName,
  onPlayTrackNow,
  onQueueTrack,
  onQueuePlaylist,
  onSuggestTrack,
}) => {
  const hasPlaybackControl = Boolean(canControlPlayback ?? isHost);
  const [query, setQuery] = useState<string>('');
  const [searchType, setSearchType] = useState<SearchType>('songs');
  const [source, setSource] = useState<SearchSource>('all');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [trackResults, setTrackResults] = useState<Track[]>([]);
  const [playlistResults, setPlaylistResults] = useState<PlaylistSearchResult[]>([]);
  const [hasSearched, setHasSearched] = useState<boolean>(false);

  // Expanded playlist state
  const [activePlaylist, setActivePlaylist] = useState<PlaylistSearchResult | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<Track[]>([]);
  const [loadingPlaylist, setLoadingPlaylist] = useState<boolean>(false);
  const [feedbackId, setFeedbackId] = useState<string | null>(null);

  const formatDuration = (sec?: number) => {
    if (!sec || isNaN(sec)) return '--:--';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const loadMeltingTapesLibrary = async () => {
    setSource('melting-tapes' as any);
    setIsLoading(true);
    setError(null);
    setHasSearched(true);
    setActivePlaylist(null);
    setPlaylistTracks([]);
    try {
      const res = await fetch('https://xfuzzx.github.io/melting-tapes/api.json');
      const data = await res.json();
      const recs = data.recordings || [];
      const tracks: Track[] = recs.map((rec: any) => ({
        id: `melting-${rec.id}`,
        title: rec.title,
        artist: `${rec.artist} — ${rec.city} (${rec.genre})`,
        duration: rec.durationSec || 180,
        url: rec.audio,
        uploaderName: 'Melting Tapes Library',
        uploadedAt: Date.now(),
        source: 'archive' as const,
      }));
      setTrackResults(tracks);
      setPlaylistResults([]);
    } catch (err: any) {
      setError(err.message || 'Failed to fetch Melting Tapes recordings');
    } finally {
      setIsLoading(false);
    }
  };

  const runSearch = async (overrideType?: SearchType, overrideSource?: SearchSource, overrideQuery?: string) => {
    const s = overrideSource ?? source;
    if (s === 'melting-tapes') {
      await loadMeltingTapesLibrary();
      return;
    }
    const q = (overrideQuery ?? query).trim();
    const t = overrideType ?? searchType;
    if (!q) return;

    setActivePlaylist(null);
    setPlaylistTracks([]);
    setIsLoading(true);
    setError(null);
    setHasSearched(true);

    try {
      const res = await fetch(
        `/api/music/search?q=${encodeURIComponent(q)}&type=${encodeURIComponent(t)}&source=${encodeURIComponent(s)}`
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Music search failed');
      }
      setTrackResults(data.tracks || []);
      setPlaylistResults(data.playlists || []);
    } catch (err: any) {
      setError(err.message || 'Unable to search streaming platforms right now.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleOpenPlaylist = async (pl: PlaylistSearchResult) => {
    setActivePlaylist(pl);
    setPlaylistTracks([]);
    setLoadingPlaylist(true);
    setError(null);
    try {
      const targetId = pl.browseId || pl.id;
      const res = await fetch(
        `/api/music/playlist?source=${encodeURIComponent(pl.source)}&id=${encodeURIComponent(targetId)}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load playlist');
      setPlaylistTracks(data.tracks || []);
    } catch (err: any) {
      setError(err.message || 'Could not load playlist tracks.');
    } finally {
      setLoadingPlaylist(false);
    }
  };

  const stampTrack = (tr: Track): Track => ({
    ...tr,
    uploaderName: `${tr.uploaderName} · via ${userName || 'DJ'}`,
  });

  const flashFeedback = (id: string) => {
    setFeedbackId(id);
    setTimeout(() => setFeedbackId((prev) => (prev === id ? null : prev)), 1400);
  };

  return (
    <div className="surface-inset border border-[#00ff66]/25 rounded-xl p-3 sm:p-3.5 flex flex-col gap-3 ui-panel-reveal">
      {/* Search Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runSearch();
        }}
        className="flex items-center gap-2"
      >
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-[#00ff66] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search songs, artists, or playlists..."
            className="w-full h-9 bg-[#0b0e13] border border-white/[0.09] focus:border-[#00ff66]/80 focus:shadow-[0_0_0_3px_rgba(0,255,102,0.12)] rounded-xl pl-8.5 pr-3 text-xs font-sans text-white placeholder:text-slate-500 outline-none transition-all"
          />
        </div>
        <button
          type="submit"
          disabled={isLoading || !query.trim()}
          className="h-9 px-3.5 bg-[#00ff66] hover:bg-[#2fff80] text-[#060709] font-mono text-xs font-extrabold rounded-xl shadow-[0_0_12px_rgba(0,255,102,0.28)] transition-all active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed shrink-0 flex items-center gap-1.5 cursor-pointer"
        >
          {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5 stroke-[2.5]" />}
          <span>SEARCH</span>
        </button>
      </form>

      {/* Search Mode (Songs/Artists vs Playlists) & Streaming Platform Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0b0e13] border border-white/[0.07]">
          <button
            type="button"
            onClick={() => {
              setSearchType('songs');
              if (query.trim()) runSearch('songs', source);
            }}
            className={`h-7 px-2.5 rounded-md font-mono text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
              searchType === 'songs'
                ? 'bg-[#00ff66]/15 border border-[#00ff66]/60 text-[#00ff66]'
                : 'border border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <Music2 className="w-3 h-3" />
            <span>SONGS &amp; ARTISTS</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSearchType('playlists');
              if (query.trim()) runSearch('playlists', source);
            }}
            className={`h-7 px-2.5 rounded-md font-mono text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
              searchType === 'playlists'
                ? 'bg-[#00ff66]/15 border border-[#00ff66]/60 text-[#00ff66]'
                : 'border border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <ListMusic className="w-3 h-3" />
            <span>PLAYLISTS</span>
          </button>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto">
          {(
            [
              ['all', 'ALL'],
              ['youtube', 'YT MUSIC'],
              ['audius', 'AUDIUS'],
              ['archive', 'ARCHIVE'],
              ['melting-tapes', 'MELTING TAPES'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => {
                if (val === 'melting-tapes') {
                  loadMeltingTapesLibrary();
                } else {
                  setSource(val);
                  if (query.trim()) runSearch(searchType, val);
                }
              }}
              className={`h-7 px-2 rounded-lg font-mono text-[10px] font-bold border whitespace-nowrap transition-all active:scale-95 cursor-pointer ${
                source === val
                  ? 'bg-[#00ff66] text-[#060709] border-[#00ff66]'
                  : 'bg-[#0b0e13] text-slate-400 border-white/[0.08] hover:border-white/[0.18] hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Error Notice */}
      {error && (
        <div className="px-3 py-2 rounded-xl bg-red-950/40 border border-red-500/45 text-red-200 font-sans text-xs">
          {error}
        </div>
      )}

      {/* Quick Discovery Prompts before first search */}
      {!hasSearched && !activePlaylist && (
        <div className="p-3 rounded-xl bg-[#0b0e13]/90 border border-white/[0.07] flex flex-col gap-2">
          <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400">
            <Globe className="w-3 h-3 text-[#00ff66]" />
            <span>SEARCH YOUTUBE MUSIC, AUDIUS &amp; OPEN ARCHIVE STREAMS:</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {['Daft Punk', 'Fred again..', 'Synthwave Mix', 'Lofi Beats'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setQuery(preset);
                  runSearch(searchType, source, preset);
                }}
                className="px-2.5 py-1 rounded-lg bg-[#060709] border border-white/[0.08] hover:border-[#00ff66]/55 text-[11px] font-sans font-medium text-slate-300 hover:text-[#00ff66] transition-all active:scale-95 cursor-pointer"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Expanded Playlist Tracks View */}
      {activePlaylist && (
        <div className="flex flex-col gap-2 bg-[#0b0e13] border border-[#00ff66]/30 rounded-xl p-2.5 sm:p-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.07]">
            <button
              type="button"
              onClick={() => {
                setActivePlaylist(null);
                setPlaylistTracks([]);
              }}
              className="h-7 px-2.5 rounded-lg bg-[#060709] border border-white/[0.1] hover:border-[#00ff66]/60 text-slate-300 hover:text-[#00ff66] font-mono text-[10px] font-bold flex items-center gap-1 shrink-0 transition-all cursor-pointer"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>BACK</span>
            </button>
            <div className="min-w-0 flex-1">
              <p className="font-sans text-xs font-bold text-white truncate">{activePlaylist.title}</p>
              <p className="font-mono text-[10px] text-slate-400 truncate tabular-nums">
                {activePlaylist.creator} · {playlistTracks.length} tracks
              </p>
            </div>
            {playlistTracks.length > 0 && (hasPlaybackControl || canUpload) && (
              <div className="flex items-center gap-1.5 shrink-0">
                {hasPlaybackControl && (
                  <button
                    type="button"
                    onClick={() => {
                      onQueuePlaylist(playlistTracks.map(stampTrack), true, activePlaylist.title);
                      flashFeedback(`pl-play-${activePlaylist.id}`);
                    }}
                    className="h-7 px-2.5 rounded-lg bg-[#00ff66] hover:bg-[#2fff80] text-[#060709] font-mono text-[10px] font-extrabold flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    <span>PLAY ALL</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onQueuePlaylist(playlistTracks.map(stampTrack), false, activePlaylist.title);
                    flashFeedback(`pl-q-${activePlaylist.id}`);
                  }}
                  className="h-7 px-2 rounded-lg bg-[#060709] border border-[#00ff66]/45 hover:bg-[#00ff66]/15 text-[#00ff66] font-mono text-[10px] font-bold flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>{feedbackId === `pl-q-${activePlaylist.id}` ? 'QUEUED' : 'QUEUE ALL'}</span>
                </button>
              </div>
            )}
          </div>

          {loadingPlaylist ? (
            <div className="py-6 flex items-center justify-center gap-2 font-mono text-xs text-[#00ff66]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>LOADING PLAYLIST TRACKS...</span>
            </div>
          ) : playlistTracks.length === 0 ? (
            <div className="py-5 text-center font-sans text-xs text-slate-500">
              No playable tracks found in this playlist.
            </div>
          ) : (
            <div className="flex flex-col gap-1.5 max-h-60 overflow-y-auto pr-1">
              {playlistTracks.map((tr) => {
                const badge = SOURCE_LABELS[tr.source || 'youtube'] || SOURCE_LABELS.youtube;
                return (
                  <div
                    key={tr.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#060709] border border-white/[0.07] hover:border-[#00ff66]/35 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {tr.artworkUrl ? (
                        <img
                          src={tr.artworkUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-8 h-8 rounded-lg object-cover shrink-0 border border-white/[0.08]"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-lg bg-slate-900/90 border border-white/[0.06] flex items-center justify-center text-[#00ff66] shrink-0">
                          <Disc3 className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="font-sans text-xs font-semibold text-white truncate">{tr.title}</p>
                        <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400 truncate mt-0.5 tabular-nums">
                          <span className="truncate font-sans">{tr.artist}</span>
                          <span>·</span>
                          <span>{formatDuration(tr.duration)}</span>
                          <span className={`px-1.5 py-0.2 rounded border text-[9px] font-bold ${badge.color}`}>{badge.label}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {hasPlaybackControl && (
                        <button
                          type="button"
                          onClick={() => onPlayTrackNow(stampTrack(tr))}
                          className="h-7 px-2 rounded-lg bg-[#00ff66] hover:bg-[#2fff80] text-[#060709] font-mono text-[10px] font-bold flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
                          title="Play immediately for room"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span className="hidden sm:inline">PLAY</span>
                        </button>
                      )}
                      {(hasPlaybackControl || canUpload) ? (
                        <button
                          type="button"
                          onClick={() => {
                            onQueueTrack(stampTrack(tr));
                            flashFeedback(tr.id);
                          }}
                          className="h-7 px-2 rounded-lg bg-[#0b0e13] border border-[#00ff66]/45 hover:bg-[#00ff66]/15 text-[#00ff66] font-mono text-[10px] font-bold transition-all active:scale-95 cursor-pointer"
                        >
                          {feedbackId === tr.id ? 'ADDED' : '+ QUEUE'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onSuggestTrack(stampTrack(tr));
                            flashFeedback(tr.id);
                          }}
                          className="h-7 px-2 rounded-lg bg-[#0b0e13] border border-white/[0.1] hover:border-[#00ff66]/60 text-slate-300 hover:text-[#00ff66] font-mono text-[10px] font-bold flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
                        >
                          <Lightbulb className="w-3 h-3" />
                          <span>{feedbackId === tr.id ? 'SENT' : 'SUGGEST'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Search Results List */}
      {!activePlaylist && hasSearched && (
        <div className="flex flex-col gap-1.5 max-h-64 overflow-y-auto pr-1">
          {isLoading ? (
            <div className="py-6 flex items-center justify-center gap-2 font-mono text-xs text-[#00ff66]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>SEARCHING STREAMING PLATFORMS...</span>
            </div>
          ) : searchType === 'songs' ? (
            trackResults.length === 0 ? (
              <div className="py-5 text-center font-sans text-xs text-slate-500">
                No matching songs or artists found. Try another query or switch platform.
              </div>
            ) : (
              trackResults.map((tr) => {
                const badge = SOURCE_LABELS[tr.source || 'youtube'] || SOURCE_LABELS.youtube;
                return (
                  <div
                    key={tr.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#0b0e13] border border-white/[0.07] hover:border-[#00ff66]/35 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {tr.artworkUrl ? (
                        <img
                          src={tr.artworkUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-lg object-cover shrink-0 border border-white/[0.08]"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-lg bg-slate-900/90 border border-white/[0.06] flex items-center justify-center text-[#00ff66] shrink-0">
                          <Disc3 className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="font-sans text-xs font-semibold text-white truncate">{tr.title}</p>
                        <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400 truncate mt-0.5 tabular-nums">
                          <span className="truncate font-sans">{tr.artist}</span>
                          <span>·</span>
                          <span className="shrink-0">{formatDuration(tr.duration)}</span>
                          <span className={`px-1.5 py-0.2 rounded border text-[9px] font-bold shrink-0 ${badge.color}`}>
                            {badge.label}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {hasPlaybackControl && (
                        <button
                          type="button"
                          onClick={() => onPlayTrackNow(stampTrack(tr))}
                          className="h-7 px-2.5 rounded-lg bg-[#00ff66] hover:bg-[#2fff80] text-[#060709] font-mono text-[10px] font-extrabold flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
                          title="Play now for entire room"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>PLAY</span>
                        </button>
                      )}
                      {(hasPlaybackControl || canUpload) ? (
                        <button
                          type="button"
                          onClick={() => {
                            onQueueTrack(stampTrack(tr));
                            flashFeedback(tr.id);
                          }}
                          className="h-7 px-2 rounded-lg bg-[#060709] border border-[#00ff66]/45 hover:bg-[#00ff66]/15 text-[#00ff66] font-mono text-[10px] font-bold transition-all active:scale-95 cursor-pointer"
                        >
                          {feedbackId === tr.id ? 'ADDED' : '+ QUEUE'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onSuggestTrack(stampTrack(tr));
                            flashFeedback(tr.id);
                          }}
                          className="h-7 px-2 rounded-lg bg-[#060709] border border-white/[0.1] hover:border-[#00ff66]/60 text-slate-300 hover:text-[#00ff66] font-mono text-[10px] font-bold flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
                          title="Suggest song to Admin Host"
                        >
                          <Lightbulb className="w-3 h-3" />
                          <span>{feedbackId === tr.id ? 'SENT' : 'SUGGEST'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )
          ) : playlistResults.length === 0 ? (
            <div className="py-5 text-center font-sans text-xs text-slate-500">
              No matching playlists found. Try a genre, mood, or artist name.
            </div>
          ) : (
            playlistResults.map((pl) => {
              const badge = SOURCE_LABELS[pl.source] || SOURCE_LABELS.youtube;
              return (
                <div
                  key={`${pl.source}-${pl.id}`}
                  className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#0b0e13] border border-white/[0.07] hover:border-[#00ff66]/35 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {pl.artworkUrl ? (
                      <img
                        src={pl.artworkUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 rounded-lg object-cover shrink-0 border border-white/[0.08]"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-lg bg-slate-900/90 border border-white/[0.06] flex items-center justify-center text-[#00ff66] shrink-0">
                        <ListMusic className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="font-sans text-xs font-semibold text-white truncate">{pl.title}</p>
                      <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400 truncate mt-0.5 tabular-nums">
                        <span className="truncate font-sans">{pl.creator}</span>
                        {pl.trackCount ? (
                          <>
                            <span>·</span>
                            <span>{pl.trackCount} tracks</span>
                          </>
                        ) : null}
                        <span className={`px-1.5 py-0.2 rounded border text-[9px] font-bold shrink-0 ${badge.color}`}>
                          {badge.label}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleOpenPlaylist(pl)}
                    className="h-7 px-2.5 rounded-lg bg-[#00ff66]/15 hover:bg-[#00ff66]/25 border border-[#00ff66]/50 text-[#00ff66] font-mono text-[10px] font-bold shrink-0 flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
                  >
                    <ListMusic className="w-3 h-3" />
                    <span>OPEN</span>
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
