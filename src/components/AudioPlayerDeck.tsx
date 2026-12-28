import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Play, Pause, SkipForward, SkipBack, Volume2, VolumeX, RefreshCw, Sparkles, Upload, Check, AlertCircle, Music, ChevronDown, ChevronUp, X, Lock, ShieldCheck, Maximize2, Minimize2, Search } from 'lucide-react';
import { PlaybackState, Track } from '../types/index.ts';
import { VisualizerEngine } from '../utils/audioVisualizer.ts';
import { loadYouTubeIframeAPI, YTPlayerInstance } from '../utils/youtubePlayer.ts';
import { MusicSearchPanel } from './MusicSearchPanel.tsx';
import { MusicPartyIcon } from './MusicPartyIcon.tsx';
import { getSessionSecret } from '../services/session.ts';

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024; // 500MB per song

interface AudioPlayerDeckProps {
  currentTrack: Track | null;
  playback: PlaybackState;
  isHost: boolean;
  canControlPlayback?: boolean;
  canUpload: boolean;
  hasPendingUploadRequest?: boolean;
  pendingRequestCount?: number;
  userId: string;
  onPlay: (positionSec: number) => void;
  onPause: (positionSec: number) => void;
  onSeek: (positionSec: number) => void;
  onNext: (expectedTrackId?: string, reason?: 'manual' | 'track_end') => void;
  onPrev: () => void;
  onOpenPermissions?: () => void;
  onRequestUploadAccess?: () => void;
  serverTimeOffsetMs?: number;
  rttMs?: number;
  heartbeat?: { positionSec: number; timestamp: number } | null;
  onRequestPing?: () => void;
  roomCode: string;
  userName: string;
  onQueueTrack: (track: Track) => void;
  onPlayTrackNow: (track: Track) => void;
  onQueuePlaylist: (tracks: Track[], playFirst: boolean, playlistTitle: string) => void;
  onSuggestTrack: (track: Track) => void;
  onRequestFullAccess?: () => void;
}

export const AudioPlayerDeck: React.FC<AudioPlayerDeckProps> = ({
  currentTrack,
  playback,
  isHost,
  canControlPlayback,
  canUpload,
  hasPendingUploadRequest = false,
  pendingRequestCount = 0,
  userId,
  onPlay,
  onPause,
  onSeek,
  onNext,
  onPrev,
  onOpenPermissions,
  onRequestUploadAccess,
  serverTimeOffsetMs = 0,
  rttMs = 0,
  heartbeat = null,
  onRequestPing,
  roomCode,
  userName,
  onQueueTrack,
  onPlayTrackNow,
  onQueuePlaylist,
  onSuggestTrack,
  onRequestFullAccess,
}) => {
  const hasPlaybackControl = Boolean(canControlPlayback ?? isHost);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ytSlotRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef<boolean>(false);
  const ytLoadedVideoIdRef = useRef<string | null>(null);
  const ytStateRef = useRef<number>(-1);
  const ytDriftCountRef = useRef<number>(0);
  const ytAutoplayBlockedRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const visualizerBoxRef = useRef<HTMLDivElement | null>(null);
  const visualizerRef = useRef<VisualizerEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingSeekOnReadyRef = useRef<boolean>(false);
  const postPlaySyncDoneRef = useRef<boolean>(false);
  const consecutiveDriftCountRef = useRef<number>(0);
  const lastSeekAtRef = useRef<number>(0);
  const applyingVolumeRef = useRef<boolean>(false);
  const heartbeatRef = useRef<{ positionSec: number; timestamp: number } | null>(heartbeat);
  const serverTimeOffsetRef = useRef<number>(serverTimeOffsetMs);
  const [showRequestPopup, setShowRequestPopup] = useState<boolean>(false);
  const [requestedFull, setRequestedFull] = useState<boolean>(false);

  useEffect(() => {
    heartbeatRef.current = heartbeat;
  }, [heartbeat]);

  useEffect(() => {
    serverTimeOffsetRef.current = serverTimeOffsetMs;
  }, [serverTimeOffsetMs]);

  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  // Default to 1.0 on hardware-volume-locked devices (iOS) so physical volume buttons have full 0-100% range
  const [volume, setVolume] = useState<number>(() =>
    VisualizerEngine.checkNativeVolumeWritable() ? 0.85 : 1.0
  );
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isUserScrubbing, setIsUserScrubbing] = useState<boolean>(false);
  // Waveform is default main animation (supports wave, spectrum, psychedelic, radial)
  const [visualizerMode, setVisualizerMode] = useState<'wave' | 'spectrum' | 'psychedelic' | 'radial'>('wave');
  const [isVisualizerFullscreen, setIsVisualizerFullscreen] = useState<boolean>(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState<boolean>(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [ytReadyVersion, setYtReadyVersion] = useState(0);
  const [nativeFallbackTrackId, setNativeFallbackTrackId] = useState<string | null>(null);
  const nativeFallback = Boolean(currentTrack && nativeFallbackTrackId === currentTrack.id && currentTrack.source !== 'youtube');

  useEffect(() => {
    ytAutoplayBlockedRef.current = false;
    setAutoplayBlocked(false);
    setPlayerError(null);
  }, [currentTrack?.id]);
  const [driftOffsetMs, setDriftOffsetMs] = useState<number>(0);
  const [syncStatus, setSyncStatus] = useState<'locked' | 'syncing'>('locked');

  // Detect mobile device so we enforce file-folder-only uploads and mute/unmute toggle on phones/tablets
  const [isMobileDevice, setIsMobileDevice] = useState<boolean>(false);
  useEffect(() => {
    const checkMobile = () => {
      const uaMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
      const touchTablet = navigator.maxTouchPoints > 1 && window.innerWidth < 1024;
      setIsMobileDevice(uaMobile || touchTablet);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Sync canvas bitmap dimensions to container in both inline and fullscreen visualizer modes
  useEffect(() => {
    const box = visualizerBoxRef.current;
    const canvas = canvasRef.current;
    if (!box || !canvas) return;

    const updateCanvasSize = () => {
      const rect = box.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
      }
    };

    updateCanvasSize();
    const ro = new ResizeObserver(updateCanvasSize);
    ro.observe(box);
    window.addEventListener('resize', updateCanvasSize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateCanvasSize);
    };
  }, [isVisualizerFullscreen]);

  // Handle Escape key & native Fullscreen API exit cleanly
  const nativeFsEnteredRef = useRef<boolean>(false);

  useEffect(() => {
    const handleFsChange = () => {
      if (!document.fullscreenElement && nativeFsEnteredRef.current) {
        nativeFsEnteredRef.current = false;
        setIsVisualizerFullscreen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isVisualizerFullscreen) {
        nativeFsEnteredRef.current = false;
        setIsVisualizerFullscreen(false);
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isVisualizerFullscreen]);

  const toggleVisualizerFullscreen = () => {
    const box = visualizerBoxRef.current;
    if (!isVisualizerFullscreen) {
      setIsVisualizerFullscreen(true);
      if (box && typeof box.requestFullscreen === 'function') {
        box
          .requestFullscreen()
          .then(() => {
            nativeFsEnteredRef.current = true;
          })
          .catch(() => {
            nativeFsEnteredRef.current = false;
            // iOS Safari & restricted iframes fall back gracefully to CSS fixed full-viewport overlay
          });
      }
    } else {
      nativeFsEnteredRef.current = false;
      setIsVisualizerFullscreen(false);
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    }
  };

  // Embedded Upload & Music Search Drawer states
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [isUploadOpen, setIsUploadOpen] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState<string>('');
  const [uploadArtist, setUploadArtist] = useState<string>('');
  const [uploadDuration, setUploadDuration] = useState<number>(180);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadedMb, setUploadedMb] = useState<number>(0);
  const [autoQueue, setAutoQueue] = useState<boolean>(true);
  const [uploadStatus, setUploadStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [uploadedSessionTracks, setUploadedSessionTracks] = useState<Track[]>([]);

  const isYouTubeTrack = Boolean(currentTrack?.source === 'youtube' && currentTrack?.externalId);

  // Initialize visualizer engine
  useEffect(() => {
    if (!visualizerRef.current) {
      visualizerRef.current = new VisualizerEngine();
    }

    if (audioRef.current && canvasRef.current) {
      visualizerRef.current.init(audioRef.current, canvasRef.current, !nativeFallback);
    }

    return () => {
      visualizerRef.current?.stop();
    };
  }, [nativeFallback]);

  useEffect(() => {
    visualizerRef.current?.setExternalSource(isYouTubeTrack || nativeFallback);
  }, [isYouTubeTrack, nativeFallback]);

  // Update visualizer mode & current time
  useEffect(() => {
    visualizerRef.current?.setMode(visualizerMode);
  }, [visualizerMode]);

  useEffect(() => {
    visualizerRef.current?.setCurrentTime(currentTime);
  }, [currentTime]);

  // Handle Audio Element & YouTube Volume across Desktop, Android & iOS WebKit
  useEffect(() => {
    const effectiveVolume = isMuted ? 0 : volume;
    if (audioRef.current) {
      applyingVolumeRef.current = true;
      audioRef.current.muted = effectiveVolume <= 0.001;
      if (VisualizerEngine.checkNativeVolumeWritable()) {
        try {
          audioRef.current.volume = effectiveVolume;
        } catch {
          // Fallback handled inside VisualizerEngine GainNode
        }
      }
      setTimeout(() => {
        applyingVolumeRef.current = false;
      }, 40);
    }
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        ytPlayerRef.current.setVolume(Math.round(effectiveVolume * 100));
        if (effectiveVolume <= 0.001) ytPlayerRef.current.mute();
        else ytPlayerRef.current.unMute();
      } catch {
        // ignore if player initializing
      }
    }
    visualizerRef.current?.setVolume(effectiveVolume);
  }, [volume, isMuted, nativeFallback, isYouTubeTrack]);

  // Listen for external OS/browser volume changes & hardware volume keys (Android/Bluetooth/Media keys)
  useEffect(() => {
    const audio = audioRef.current;

    const handleExternalVolumeChange = () => {
      if (!audio || applyingVolumeRef.current) return;
      if (!VisualizerEngine.checkNativeVolumeWritable()) {
        setIsMuted(audio.muted);
        return;
      }
      const nextVol = Math.max(0, Math.min(1, audio.volume));
      setVolume((prev) => (Math.abs(prev - nextVol) > 0.01 ? nextVol : prev));
      setIsMuted(audio.muted || nextVol <= 0.001);
    };

    const handleHardwareVolumeKey = (e: KeyboardEvent) => {
      if (e.key === 'AudioVolumeUp' || e.key === 'VolumeUp') {
        setIsMuted(false);
        setVolume((v) => Math.min(1, Math.round((v + 0.08) * 100) / 100));
      } else if (e.key === 'AudioVolumeDown' || e.key === 'VolumeDown') {
        setVolume((v) => {
          const next = Math.max(0, Math.round((v - 0.08) * 100) / 100);
          if (next <= 0.001) setIsMuted(true);
          return next;
        });
      } else if (e.key === 'AudioVolumeMute' || e.key === 'VolumeMute') {
        setIsMuted((m) => !m);
      }
    };

    audio?.addEventListener('volumechange', handleExternalVolumeChange);
    window.addEventListener('keydown', handleHardwareVolumeKey);

    return () => {
      audio?.removeEventListener('volumechange', handleExternalVolumeChange);
      window.removeEventListener('keydown', handleHardwareVolumeKey);
    };
  }, []);

  // Register MediaSession API so iOS & Android bind physical Volume Up/Down buttons to Media Audio
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: 'Dopamine tunes Party',
      });
      navigator.mediaSession.playbackState = playback.isPlaying ? 'playing' : 'paused';
    } catch {
      // Ignore on unsupported browsers
    }
  }, [currentTrack, playback.isPlaying]);

  // Function to calculate authoritative server current playback time with NTP offset & latest heartbeat
  const getCalculatedServerTime = useCallback(() => {
    const nowServer = Date.now() + serverTimeOffsetRef.current;
    const latestHeartbeat = heartbeatRef.current;
    const useHeartbeat = latestHeartbeat && playback.isPlaying && latestHeartbeat.timestamp >= playback.lastUpdated;
    const anchorPos = useHeartbeat ? latestHeartbeat.positionSec : playback.positionSec;
    const anchorTs = useHeartbeat ? latestHeartbeat.timestamp : playback.lastUpdated;
    const elapsedSinceUpdate = Math.max(0, (nowServer - anchorTs) / 1000);
    return playback.isPlaying ? anchorPos + elapsedSinceUpdate : playback.positionSec;
  }, [playback.isPlaying, playback.positionSec, playback.lastUpdated]);

  // Helper: uniform, non-blocking audio sync across iOS, Android & Desktop
  // Zero playbackRate distortion and cooldown-protected seeks prevent buffer stalls & stutter loops.
  const alignAudioToServer = useCallback((mode: 'explicit' | 'watchdog' | 'force' = 'watchdog') => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;

    // Keep native speed locked at 1.0x uniformly across all devices
    if (audio.playbackRate !== 1.0) {
      audio.playbackRate = 1.0;
    }

    const calculatedServerTime = Math.max(0, getCalculatedServerTime());

    // Wait for media metadata before seeking (critical on iOS Safari & Android Chrome)
    if (audio.readyState < 1) {
      pendingSeekOnReadyRef.current = true;
      setDriftOffsetMs(0);
      return;
    }

    const rawDrift = calculatedServerTime - audio.currentTime;
    const absDrift = Math.abs(rawDrift);
    if (!audio.seeking) {
      setDriftOffsetMs(Math.round(absDrift * 1000));
    }

    // Always follow authoritative room play/pause state for everyone
    if (!playback.isPlaying) {
      if (absDrift > 0.18 && !audio.seeking) {
        audio.currentTime = calculatedServerTime;
        setCurrentTime(calculatedServerTime);
      }
      setSyncStatus('locked');
      if (!audio.paused) {
        audio.pause();
      }
      return;
    }

    const isSelfTriggered = playback.triggeredBy?.userId === userId;
    const nowMs = Date.now();
    const msSinceLastSeek = nowMs - lastSeekAtRef.current;

    if (mode === 'force') {
      const target = Math.max(0, calculatedServerTime + 0.05);
      lastSeekAtRef.current = nowMs;
      consecutiveDriftCountRef.current = 0;
      setSyncStatus('syncing');
      audio.currentTime = target;
      setCurrentTime(target);
      setTimeout(() => setSyncStatus('locked'), 300);
    } else if (mode === 'explicit') {
      consecutiveDriftCountRef.current = 0;
      // Guard against sync loops by ignoring self-triggered minor events and correcting drift > 150ms (0.15s)
      if (absDrift > 0.15 && !audio.seeking && (!isSelfTriggered || absDrift > 0.30)) {
        const target = Math.max(0, calculatedServerTime + 0.05);
        lastSeekAtRef.current = nowMs;
        setSyncStatus('syncing');
        audio.currentTime = target;
        setCurrentTime(target);
        setTimeout(() => setSyncStatus('locked'), 300);
      } else {
        setSyncStatus('locked');
      }
    } else {
      // Continuous automatic drift correction: snap immediately if > 350ms, or > 160ms across 2 checks
      if (audio.readyState >= 2 && !audio.seeking && msSinceLastSeek > 2500) {
        if (absDrift > 0.35) {
          consecutiveDriftCountRef.current = 0;
          const target = Math.max(0, calculatedServerTime + 0.08);
          lastSeekAtRef.current = nowMs;
          setSyncStatus('syncing');
          audio.currentTime = target;
          setCurrentTime(target);
          setTimeout(() => setSyncStatus('locked'), 350);
        } else if (absDrift > 0.16) {
          consecutiveDriftCountRef.current += 1;
          if (consecutiveDriftCountRef.current >= 2) {
            consecutiveDriftCountRef.current = 0;
            const target = Math.max(0, calculatedServerTime + 0.08);
            lastSeekAtRef.current = nowMs;
            setSyncStatus('syncing');
            audio.currentTime = target;
            setCurrentTime(target);
            setTimeout(() => setSyncStatus('locked'), 350);
          }
        } else {
          consecutiveDriftCountRef.current = 0;
          setSyncStatus('locked');
        }
      } else if (absDrift <= 0.16) {
        consecutiveDriftCountRef.current = 0;
        setSyncStatus('locked');
      }
    }

    if (audio.paused) {
      const playPromise = audio.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            setAutoplayBlocked(false);
            visualizerRef.current?.unlockContext();
          })
          .catch((err) => {
            if (err?.name === 'NotAllowedError') setAutoplayBlocked(true);
          });
      }
    }
  }, [currentTrack, playback.isPlaying, playback.triggeredBy?.userId, userId, getCalculatedServerTime]);

  // Synchronize Audio or YouTube Player ONLY on real Room Playback transitions or Track Changes (NOT heartbeats)
  useEffect(() => {
    const audio = audioRef.current;
    if (!currentTrack) return;

    if (isYouTubeTrack && currentTrack.externalId) {
      // Stop HTML5 audio when switching to a YouTube Music stream
      if (audio) {
        if (!audio.paused) audio.pause();
        if (audio.getAttribute('src')) {
          audio.removeAttribute('src');
          audio.load();
        }
      }

      const targetVideoId = currentTrack.externalId;
      const shouldPlay = playback.isPlaying;
      const targetPos = Math.max(0, getCalculatedServerTime());
      visualizerRef.current?.setExternalPlaying(shouldPlay);

      let cancelled = false;
      const syncYtPlayer = (player: YTPlayerInstance) => {
        if (cancelled) return;
        const effectiveVol = isMuted ? 0 : volume;
        try {
          player.setVolume(Math.round(effectiveVol * 100));
          if (effectiveVol <= 0.001) player.mute();
          else player.unMute();
        } catch {
          // ignore
        }

        if (ytLoadedVideoIdRef.current !== targetVideoId) {
          ytLoadedVideoIdRef.current = targetVideoId;
          ytDriftCountRef.current = 0;
          lastSeekAtRef.current = Date.now();
          if (shouldPlay) {
            player.loadVideoById(targetVideoId, targetPos);
          } else {
            player.cueVideoById(targetVideoId, targetPos);
          }
          setCurrentTime(targetPos);
          setDuration(currentTrack.duration || 180);
          return;
        }

        const currentYtTime = typeof player.getCurrentTime === 'function' ? player.getCurrentTime() : 0;
        const absDrift = Math.abs(targetPos - currentYtTime);
        if (absDrift > 1.0 && Date.now() - lastSeekAtRef.current > 1200) {
          lastSeekAtRef.current = Date.now();
          player.seekTo(targetPos, true);
          setCurrentTime(targetPos);
        }

        const st = typeof player.getPlayerState === 'function' ? player.getPlayerState() : -1;
        if (shouldPlay && st !== 1 && st !== 3) {
          player.playVideo();
        } else if (!shouldPlay && (st === 1 || st === 3)) {
          player.pauseVideo();
        }
      };

      if (ytPlayerRef.current && ytReadyRef.current) {
        syncYtPlayer(ytPlayerRef.current);
      } else if (ytSlotRef.current) {
        loadYouTubeIframeAPI()
          .then((YT) => {
            if (cancelled || !YT || !ytSlotRef.current) return;
            if (ytPlayerRef.current) {
              if (ytReadyRef.current) syncYtPlayer(ytPlayerRef.current);
              return;
            }
            const mountDiv = document.createElement('div');
            ytSlotRef.current.innerHTML = '';
            ytSlotRef.current.appendChild(mountDiv);
            ytPlayerRef.current = new YT.Player(mountDiv, {
              width: '100%',
              height: '100%',
              videoId: targetVideoId,
              playerVars: {
                playsinline: 1,
                controls: 0,
                disablekb: 1,
                rel: 0,
                modestbranding: 1,
                origin: window.location.origin,
              },
              events: {
                onReady: () => {
                  ytReadyRef.current = true;
                  ytLoadedVideoIdRef.current = targetVideoId;
                  setYtReadyVersion(v => v + 1);
                },
                onAutoplayBlocked: () => {
                  ytAutoplayBlockedRef.current = true;
                  setAutoplayBlocked(true);
                },
                onStateChange: (ev) => {
                  ytStateRef.current = ev.data;
                  if (ev.data === 1) {
                    ytAutoplayBlockedRef.current = false;
                    setAutoplayBlocked(false);
                    visualizerRef.current?.setExternalPlaying(true);
                  } else if (ev.data === 2) {
                    visualizerRef.current?.setExternalPlaying(false);
                  } else if (ev.data === 0) {
                    visualizerRef.current?.setExternalPlaying(false);
                    if (hasPlaybackControl && playback.isPlaying && currentTrack) {
                      onNext(currentTrack.id, 'track_end');
                    }
                  }
                },
                onError: () => {
                  setAutoplayBlocked(false);
                  setPlayerError('This YouTube video cannot be played here. Try another track.');
                },
              },
            });
          })
          .catch(() => {});
      }

      return () => {
        cancelled = true;
      };
    }

    // Switching back to native HTML5 <audio> track (upload / demo / audius / archive)
    visualizerRef.current?.setExternalPlaying(false);
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        ytPlayerRef.current.pauseVideo();
      } catch {
        // ignore
      }
    }

    if (!audio) return;
    const expectedSrc = currentTrack.url;
    const currentSrc = audio.getAttribute('src');

    if (currentSrc !== expectedSrc) {
      pendingSeekOnReadyRef.current = true;
      postPlaySyncDoneRef.current = false;
      consecutiveDriftCountRef.current = 0;
      lastSeekAtRef.current = 0;
      audio.src = expectedSrc;
      audio.load();
    } else {
      if (playback.isPlaying) {
        postPlaySyncDoneRef.current = false;
      }
      alignAudioToServer('explicit');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playback, currentTrack, isYouTubeTrack, ytReadyVersion, nativeFallback]);

  // Immediately sync when NTP clock offset calibrates or server heartbeat arrives
  useEffect(() => {
    if (!currentTrack || !playback.isPlaying || isUserScrubbing) return;
    if (isYouTubeTrack) {
      const player = ytPlayerRef.current;
      if (player && ytReadyRef.current) {
        try {
          const cur = player.getCurrentTime();
          const target = Math.max(0, getCalculatedServerTime());
          const absDrift = Math.abs(target - cur);
          if (absDrift > 0.45 && Date.now() - lastSeekAtRef.current > 3000) {
            lastSeekAtRef.current = Date.now();
            setSyncStatus('syncing');
            player.seekTo(target + 0.12, true);
            setCurrentTime(target + 0.12);
            setTimeout(() => setSyncStatus('locked'), 350);
          }
        } catch {
          // ignore
        }
      }
    } else {
      alignAudioToServer('watchdog');
    }
  }, [heartbeat, serverTimeOffsetMs, currentTrack, playback.isPlaying, isYouTubeTrack, isUserScrubbing, getCalculatedServerTime, alignAudioToServer]);

  // Auto-recover from browser autoplay block on the very first user gesture anywhere on the page
  useEffect(() => {
    if (!autoplayBlocked || !playback.isPlaying || !currentTrack) return;

    const unlockAndPlay = () => {
      visualizerRef.current?.unlockContext();
      if (isYouTubeTrack && ytPlayerRef.current && ytReadyRef.current) {
        const target = Math.max(0, getCalculatedServerTime() + 0.12);
        lastSeekAtRef.current = Date.now();
        try {
          ytPlayerRef.current.seekTo(target, true);
          if (!isMuted && volume > 0) ytPlayerRef.current.unMute();
          ytPlayerRef.current.playVideo();
          ytAutoplayBlockedRef.current = false;
          setCurrentTime(target);
          setAutoplayBlocked(false);
        } catch {
          // ignore
        }
      } else if (audioRef.current) {
        const audio = audioRef.current;
        if (audio.readyState >= 1) {
          const target = Math.max(0, getCalculatedServerTime() + 0.08);
          lastSeekAtRef.current = Date.now();
          audio.playbackRate = 1.0;
          audio.currentTime = target;
          setCurrentTime(target);
        } else {
          pendingSeekOnReadyRef.current = true;
        }
        audio.play()
          .then(() => {
            setAutoplayBlocked(false);
            visualizerRef.current?.unlockContext();
          })
          .catch(() => {
            // Wait for direct interaction on player if still blocked
          });
      }
    };

    window.addEventListener('pointerdown', unlockAndPlay, { capture: true, passive: true });
    window.addEventListener('touchstart', unlockAndPlay, { capture: true, passive: true });
    window.addEventListener('keydown', unlockAndPlay, { capture: true });

    return () => {
      window.removeEventListener('pointerdown', unlockAndPlay, true);
      window.removeEventListener('touchstart', unlockAndPlay, true);
      window.removeEventListener('keydown', unlockAndPlay, true);
    };
  }, [autoplayBlocked, playback.isPlaying, currentTrack, isYouTubeTrack, getCalculatedServerTime, isMuted, volume]);

  // YouTube Player time, duration & NTP drift watchdog polling
  useEffect(() => {
    if (!isYouTubeTrack || !currentTrack || playerError) return;

    const timer = setInterval(() => {
      const player = ytPlayerRef.current;
      if (!player || !ytReadyRef.current) return;
      try {
        const cur = player.getCurrentTime();
        const dur = player.getDuration();
        if (typeof cur === 'number' && isFinite(cur) && !isUserScrubbing) {
          setCurrentTime(cur);
        }
        if (typeof dur === 'number' && isFinite(dur) && dur > 0) {
          setDuration(dur);
        }

        const shouldPlay = playback.isPlaying;
        const state = player.getPlayerState();
        ytStateRef.current = state;
        visualizerRef.current?.setExternalPlaying(shouldPlay && state === 1);

        const target = Math.max(0, getCalculatedServerTime());
        const absDrift = Math.abs(target - cur);
        setDriftOffsetMs(Math.round(absDrift * 1000));

        if (shouldPlay) {
          if (!ytAutoplayBlockedRef.current && (state === -1 || state === 5 || state === 2)) {
            player.playVideo();
          }
          if (absDrift > 0.45 && Date.now() - lastSeekAtRef.current > 3000) {
            ytDriftCountRef.current += 1;
            if (ytDriftCountRef.current >= 2 || absDrift > 1.0) {
              ytDriftCountRef.current = 0;
              lastSeekAtRef.current = Date.now();
              setSyncStatus('syncing');
              player.seekTo(target + 0.12, true);
              setTimeout(() => setSyncStatus('locked'), 400);
            }
          } else {
            ytDriftCountRef.current = 0;
            setSyncStatus('locked');
          }
        } else if (state === 1) {
          player.pauseVideo();
        }
      } catch {
        // ignore transient player read errors
      }
    }, 300);

    return () => clearInterval(timer);
  }, [isYouTubeTrack, currentTrack, playback.isPlaying, isUserScrubbing, getCalculatedServerTime, playerError]);

  // Continuous 1.5-second auto-sync watchdog across mobile & desktop
  useEffect(() => {
    if (isYouTubeTrack || !playback.isPlaying || !currentTrack) return;

    const interval = setInterval(() => {
      if (isUserScrubbing) return;
      alignAudioToServer('watchdog');
    }, 1500);

    return () => clearInterval(interval);
  }, [isYouTubeTrack, playback.isPlaying, currentTrack, isUserScrubbing, alignAudioToServer]);

  // Mobile wake / app-switch / network-reconnect automatic resynchronization listener
  useEffect(() => {
    const handleWakeSync = () => {
      if (document.visibilityState === 'visible') {
        onRequestPing?.();
        visualizerRef.current?.unlockContext();
        if (playback.isPlaying) {
          setTimeout(() => alignAudioToServer('force'), 120);
        }
      }
    };

    document.addEventListener('visibilitychange', handleWakeSync);
    window.addEventListener('pageshow', handleWakeSync);
    window.addEventListener('focus', handleWakeSync);
    window.addEventListener('online', handleWakeSync);

    return () => {
      document.removeEventListener('visibilitychange', handleWakeSync);
      window.removeEventListener('pageshow', handleWakeSync);
      window.removeEventListener('focus', handleWakeSync);
      window.removeEventListener('online', handleWakeSync);
    };
  }, [playback.isPlaying, onRequestPing, alignAudioToServer]);

  // Local Time, Volume Enforcement & Mobile Metadata/Post-Play Sync Listeners
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    let postPlayTimer: ReturnType<typeof setTimeout> | null = null;

    const applyEffectiveVolume = () => {
      const effectiveVolume = isMuted ? 0 : volume;
      applyingVolumeRef.current = true;
      audio.muted = effectiveVolume <= 0.001;
      if (VisualizerEngine.checkNativeVolumeWritable()) {
        try {
          audio.volume = effectiveVolume;
        } catch {
          // Fallback handled inside VisualizerEngine GainNode
        }
      }
      setTimeout(() => {
        applyingVolumeRef.current = false;
      }, 40);
      visualizerRef.current?.setVolume(effectiveVolume);
    };

    const handleTimeUpdate = () => {
      if (!isUserScrubbing) {
        setCurrentTime(audio.currentTime);
      }
      if ('mediaSession' in navigator && typeof navigator.mediaSession.setPositionState === 'function') {
        const dur = audio.duration && isFinite(audio.duration) && audio.duration > 0 ? audio.duration : (currentTrack?.duration || 0);
        if (dur > 0 && audio.currentTime <= dur) {
          try {
            navigator.mediaSession.setPositionState({
              duration: dur,
              playbackRate: 1.0,
              position: Math.max(0, audio.currentTime),
            });
          } catch {
            // ignore transient invalid state
          }
        }
      }
    };

    const handleMetadataOrCanPlay = () => {
      applyEffectiveVolume();

      if (audio.duration && !isNaN(audio.duration) && isFinite(audio.duration)) {
        setDuration(audio.duration);
      } else if (currentTrack?.duration) {
        setDuration(currentTrack.duration);
      }

      // Execute deferred initial sync seek ONCE metadata/buffer is ready
      if (pendingSeekOnReadyRef.current && audio.readyState >= 1) {
        pendingSeekOnReadyRef.current = false;
        const target = Math.max(0, getCalculatedServerTime() + (playback.isPlaying ? 0.08 : 0));
        if (Math.abs(audio.currentTime - target) > 0.15) {
          lastSeekAtRef.current = Date.now();
          audio.currentTime = target;
          setCurrentTime(target);
        }
        if (playback.isPlaying && audio.paused) {
          audio.play()
            .then(() => {
              setAutoplayBlocked(false);
              visualizerRef.current?.unlockContext();
            })
            .catch((err) => { if (err?.name === 'NotAllowedError') setAutoplayBlocked(true); });
        }
      }
    };

    const handlePlaying = () => {
      applyEffectiveVolume();
      setAutoplayBlocked(false);
      // Compensate mobile decoder startup latency, buffer stalls & iOS Safari ignoring seeks set before play()
      if (playback.isPlaying) {
        const delayMs = postPlaySyncDoneRef.current ? 150 : 500;
        postPlaySyncDoneRef.current = true;
        if (postPlayTimer) clearTimeout(postPlayTimer);
        postPlayTimer = setTimeout(() => {
          if (!audioRef.current || audioRef.current.paused || audioRef.current.seeking) return;
          const target = Math.max(0, getCalculatedServerTime() + 0.06);
          const drift = Math.abs(target - audioRef.current.currentTime);
          if (drift > 0.18 && Date.now() - lastSeekAtRef.current > 1200) {
            lastSeekAtRef.current = Date.now();
            audioRef.current.currentTime = target;
            setCurrentTime(target);
          }
        }, delayMs);
      }
    };

    const handleEnded = () => {
      if (hasPlaybackControl && playback.isPlaying && currentTrack) {
        onNext(currentTrack.id, 'track_end');
      }
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('loadedmetadata', handleMetadataOrCanPlay);
    audio.addEventListener('canplay', handleMetadataOrCanPlay);
    audio.addEventListener('playing', handlePlaying);
    audio.addEventListener('ended', handleEnded);

    return () => {
      if (postPlayTimer) clearTimeout(postPlayTimer);
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('loadedmetadata', handleMetadataOrCanPlay);
      audio.removeEventListener('canplay', handleMetadataOrCanPlay);
      audio.removeEventListener('playing', handlePlaying);
      audio.removeEventListener('ended', handleEnded);
    };
  }, [isUserScrubbing, onNext, currentTrack, hasPlaybackControl, playback.isPlaying, getCalculatedServerTime, volume, isMuted, nativeFallback]);

  // Format seconds to mm:ss
  const formatTime = (seconds: number) => {
    if (isNaN(seconds) || !isFinite(seconds)) return '00:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // True when audio is actively streaming for the room
  const isActivelyPlaying = playback.isPlaying;

  const handlePlayToggle = useCallback(() => {
    const audio = audioRef.current;
    const ytPlayer = ytPlayerRef.current;
    const pos = isYouTubeTrack && ytPlayer && ytReadyRef.current
      ? ytPlayer.getCurrentTime()
      : audio
      ? audio.currentTime
      : currentTime;

    // Unlock visualizer context on user gesture (critical for iOS/Android)
    visualizerRef.current?.unlockContext();
    setAutoplayBlocked(false);

    if (hasPlaybackControl) {
      if (playback.isPlaying) {
        onPause(pos);
      } else {
        // Start locally inside the gesture when possible. The room update
        // will still supply the authoritative playback position.
        if (isYouTubeTrack && ytPlayer && ytReadyRef.current) {
          ytAutoplayBlockedRef.current = false;
          if (!isMuted && volume > 0) ytPlayer.unMute();
          ytPlayer.playVideo();
        } else if (audio?.getAttribute('src')) {
          void audio.play().catch(() => {});
        }
        onPlay(pos);
      }
    } else if (playback.isPlaying) {
      // Partial-access listeners remain continuously auto-synced; tapping snaps immediately to live stream
      alignAudioToServer('force');
    }
  }, [currentTime, hasPlaybackControl, isYouTubeTrack, playback.isPlaying, onPause, onPlay, alignAudioToServer, isMuted, volume]);

  // Bind mobile hardware/lock-screen media session controls
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const bindAction = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Unsupported action on current platform
      }
    };

    bindAction('play', () => {
      if (!isActivelyPlaying) handlePlayToggle();
    });
    bindAction('pause', () => {
      if (isActivelyPlaying && hasPlaybackControl) handlePlayToggle();
    });
    bindAction('nexttrack', hasPlaybackControl ? () => onNext(undefined, 'manual') : null);
    bindAction('previoustrack', hasPlaybackControl ? () => onPrev() : null);
    bindAction(
      'seekto',
      hasPlaybackControl
        ? (details) => {
            if (typeof details.seekTime === 'number') {
              lastSeekAtRef.current = Date.now();
              onSeek(details.seekTime);
              if (isYouTubeTrack && ytPlayerRef.current && ytReadyRef.current) {
                ytPlayerRef.current.seekTo(details.seekTime, true);
              } else if (audioRef.current && audioRef.current.readyState >= 1) {
                audioRef.current.currentTime = details.seekTime;
              }
            }
          }
        : null
    );

    return () => {
      bindAction('play', null);
      bindAction('pause', null);
      bindAction('nexttrack', null);
      bindAction('previoustrack', null);
      bindAction('seekto', null);
    };
  }, [handlePlayToggle, isActivelyPlaying, hasPlaybackControl, isYouTubeTrack, onNext, onPrev, onSeek]);

  const handleScrubberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!hasPlaybackControl) return;
    const newPos = parseFloat(e.target.value);
    setCurrentTime(newPos);
  };

  const handleScrubberCommit = (e: React.SyntheticEvent<HTMLInputElement>) => {
    setIsUserScrubbing(false);
    if (!hasPlaybackControl) return;
    const target = e.currentTarget as HTMLInputElement;
    const newPos = parseFloat(target.value);
    lastSeekAtRef.current = Date.now();
    onSeek(newPos);
    if (isYouTubeTrack && ytPlayerRef.current && ytReadyRef.current) {
      ytPlayerRef.current.seekTo(newPos, true);
    } else if (audioRef.current && audioRef.current.readyState >= 1) {
      audioRef.current.currentTime = newPos;
    }
  };

  // Upload & Stream Audio handlers (up to 500MB per song; mobile restricts to device file folder)
  const handleFileSelect = (file: File) => {
    const isValidAudioExt = /\.(mp3|wav|ogg|flac|m4a|aac|opus|wma|aiff)$/i.test(file.name);
    if (!file.type.startsWith('audio/') && !isValidAudioExt) {
      setUploadStatus({ type: 'error', text: 'Unsupported format. Select MP3, WAV, FLAC, OGG, M4A, AAC, or OPUS from your folder.' });
      setIsUploadOpen(true);
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadStatus({
        type: 'error',
        text: `File is ${(file.size / (1024 * 1024)).toFixed(1)}MB. Max allowed size is 500MB per song.`,
      });
      setIsUploadOpen(true);
      return;
    }

    setSelectedFile(file);
    setUploadStatus(null);
    setIsUploadOpen(true);

    const cleanName = file.name.replace(/\.[^/.]+$/, '');
    setUploadTitle(cleanName);
    setUploadArtist(userName || 'Anonymous Artist');

    try {
      const url = URL.createObjectURL(file);
      const tempAudio = new Audio(url);
      tempAudio.addEventListener('loadedmetadata', () => {
        if (tempAudio.duration && !isNaN(tempAudio.duration) && isFinite(tempAudio.duration)) {
          setUploadDuration(Math.round(tempAudio.duration));
        }
        URL.revokeObjectURL(url);
      });
    } catch {
      // fallback duration
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (isMobileDevice) return;
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (isMobileDevice) return;
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    if (isMobileDevice) return;
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };

  const handleUpload = () => {
    if (!selectedFile || isUploading || !canUpload) return;

    setIsUploading(true);
    setUploadProgress(0);
    setUploadedMb(0);
    setUploadStatus(null);

    const formData = new FormData();
    formData.append('audio', selectedFile);
    formData.append('title', uploadTitle.trim() || selectedFile.name);
    formData.append('artist', uploadArtist.trim() || userName || 'Local Artist');
    formData.append('duration', uploadDuration.toString());
    formData.append('uploaderName', userName || 'Listener');
    formData.append('uploaderId', userId);
    formData.append('roomCode', roomCode);
    formData.append('autoQueue', String(autoQueue));

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload', true);
    xhr.setRequestHeader('X-Party-Session', getSessionSecret());

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
        setUploadProgress(pct);
        setUploadedMb(event.loaded / (1024 * 1024));
      }
    };

    xhr.onload = () => {
      setIsUploading(false);
      try {
        const data = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300 && data.success && data.track) {
          setUploadProgress(100);
          setUploadStatus({
            type: 'success',
            text: `"${data.track.title}" uploaded ${autoQueue ? '& added to room stream!' : 'successfully!'}`,
          });
          setUploadedSessionTracks((prev) => [data.track, ...prev]);

          setSelectedFile(null);
          setUploadTitle('');
          setUploadArtist('');
          if (fileInputRef.current) {
            fileInputRef.current.value = '';
          }
        } else {
          setUploadStatus({ type: 'error', text: data.error || `Upload failed (${xhr.status})` });
        }
      } catch {
        setUploadStatus({ type: 'error', text: `Upload failed with status ${xhr.status}` });
      }
      setTimeout(() => setUploadProgress(0), 1200);
    };

    xhr.onerror = () => {
      setIsUploading(false);
      setUploadStatus({ type: 'error', text: 'Network error during audio upload' });
      setUploadProgress(0);
    };

    xhr.send(formData);
  };

  const effectiveDuration = duration > 0 ? duration : (currentTrack?.duration || 180);
  const progressPercent = effectiveDuration > 0 ? (currentTime / effectiveDuration) * 100 : 0;

  return (
    <div className="surface-card rounded-2xl p-4 sm:p-5 md:p-6 relative overflow-hidden flex flex-col gap-5">
      {/* Hidden HTML5 Audio Element (playsInline & crossOrigin for iOS/Android mobile compatibility) */}
      <audio
        key={nativeFallback ? 'native' : 'cors'}
        ref={audioRef}
        crossOrigin={nativeFallback ? undefined : 'anonymous'}
        onError={() => {
          if (!nativeFallback && currentTrack && !isYouTubeTrack) {
            try {
              const url = new URL(currentTrack.url, window.location.href);
              if (url.origin !== window.location.origin) {
                setNativeFallbackTrackId(currentTrack.id);
                return;
              }
            } catch { /* Invalid media URL. */ }
          }
          if (currentTrack && !isYouTubeTrack) setPlayerError('Audio could not be loaded. Try another track.');
        }}
        preload="auto"
        playsInline
      />

      {/* Autoplay block notification banner */}
      {playerError && <p role="alert" className="text-sm text-amber-300">{playerError}</p>}
      {autoplayBlocked && playback.isPlaying && (
        <button
          type="button"
          onClick={() => {
            const audio = audioRef.current;
            visualizerRef.current?.unlockContext();
            if (isYouTubeTrack && ytPlayerRef.current && ytReadyRef.current) {
              const target = Math.max(0, getCalculatedServerTime() + (playback.isPlaying ? 0.15 : 0));
              lastSeekAtRef.current = Date.now();
              ytAutoplayBlockedRef.current = false;
              if (!isMuted && volume > 0) ytPlayerRef.current.unMute();
              ytPlayerRef.current.seekTo(target, true);
              ytPlayerRef.current.playVideo();
              setCurrentTime(target);
            } else if (audio) {
              if (audio.readyState >= 1) {
                const target = Math.max(0, getCalculatedServerTime() + (playback.isPlaying ? 0.1 : 0));
                lastSeekAtRef.current = Date.now();
                audio.currentTime = target;
                audio.playbackRate = 1.0;
                setCurrentTime(target);
              } else {
                pendingSeekOnReadyRef.current = true;
              }
              audio.play()
                .then(() => {
                  setAutoplayBlocked(false);
                  visualizerRef.current?.unlockContext();
                })
                .catch(console.warn);
            }
          }}
          className="cursor-pointer bg-[#00ff66]/14 hover:bg-[#00ff66]/20 border border-[#00ff66]/80 rounded-xl p-3 text-center flex items-center justify-center gap-3 text-[#00ff66] font-mono text-xs md:text-sm font-bold shadow-[0_0_24px_rgba(0,255,102,0.22)] transition-all active:scale-[0.99]"
        >
          <Sparkles className="w-4 h-4 shrink-0 animate-pulse" />
          <span>Enable sound in this browser</span>
        </button>
      )}

      {/* Top Visualizer Screen with Mode & Fullscreen Toggles */}
      <div
        ref={visualizerBoxRef}
        className={
          isVisualizerFullscreen
            ? 'fixed inset-0 z-50 w-screen h-screen bg-[#050608] border-2 border-[#00ff66]/55 overflow-hidden flex flex-col justify-end'
            : 'relative w-full h-36 md:h-44 bg-[#050608] rounded-xl border border-[#00ff66]/22 shadow-[inset_0_0_28px_rgba(0,0,0,0.75)] overflow-hidden flex flex-col justify-end'
        }
      >
        {/* Gritty Scanlines Overlay */}
        <div className="absolute inset-0 scanlines opacity-35 pointer-events-none" />

        {/* Canvas Visualizer */}
        <canvas
          ref={canvasRef}
          width={700}
          height={180}
          className="w-full h-full object-cover"
        />
        {(isYouTubeTrack || nativeFallback) && (
          <span className="absolute bottom-8 left-3 text-[10px] font-mono text-slate-400 pointer-events-none">
            Animated visualizer · audio analysis unavailable
          </span>
        )}

        {/* Top-Right Visualizer Controls */}
        <div className={`absolute flex items-center gap-1.5 z-10 ${isVisualizerFullscreen ? 'top-4 right-4' : 'top-2.5 right-2.5'}`}>
          <div className={`h-7 px-2.5 rounded-lg bg-[#060709]/80 backdrop-blur-sm border text-[10px] font-mono font-semibold flex items-center gap-1.5 ${
            syncStatus === 'locked'
              ? 'border-[#00ff66]/35 text-[#00ff66]'
              : 'border-cyan-400/50 text-cyan-300 animate-pulse'
          }`}>
            <span className={`w-1.5 h-1.5 rounded-full ${
              syncStatus === 'locked' ? 'bg-[#00ff66]' : 'bg-cyan-400'
            }`} />
            <span>
              {syncStatus === 'syncing'
                ? 'SYNCING'
                : playback.isPlaying
                ? 'AUTO-SYNCED'
                : 'PAUSED'}
            </span>
          </div>
          <button
            onClick={() => {
              setVisualizerMode((m) => {
                if (m === 'wave') return 'spectrum';
                if (m === 'spectrum') return 'psychedelic';
                if (m === 'psychedelic') return 'radial';
                return 'wave';
              });
            }}
            className="h-7 px-2.5 rounded-lg bg-[#060709]/85 backdrop-blur-sm hover:bg-[#00ff66]/18 border border-[#00ff66]/65 hover:border-[#00ff66] text-[#00ff66] text-[10px] font-mono font-bold transition-all duration-150 active:scale-[0.96] shadow-[0_0_10px_rgba(0,255,102,0.16)]"
            title="Cycle visualizer modes: Waveform, Spectrum, Psychedelic, Radial"
          >
            {visualizerMode.toUpperCase()}
          </button>
          <button
            type="button"
            onClick={toggleVisualizerFullscreen}
            className="h-7 w-7 rounded-lg bg-[#060709]/85 backdrop-blur-sm hover:bg-[#00ff66]/18 border border-white/[0.15] hover:border-[#00ff66]/70 text-[#00ff66] transition-all duration-150 active:scale-[0.96] flex items-center justify-center"
            title={isVisualizerFullscreen ? 'Exit Full Screen Visualizer' : 'Full Screen Waveform Visualizer'}
            aria-label={isVisualizerFullscreen ? 'Exit Full Screen Visualizer' : 'Full Screen Waveform Visualizer'}
          >
            {isVisualizerFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Fullscreen Track Info Overlay */}
        {isVisualizerFullscreen && currentTrack && (
          <div className="absolute top-4 left-4 z-10 pointer-events-none bg-[#060709]/75 backdrop-blur-md border border-[#00ff66]/35 rounded-xl px-4 py-2.5 max-w-[65vw]">
            <p className="font-mono text-sm md:text-base font-bold text-white truncate">{currentTrack.title}</p>
            <p className="font-mono text-xs text-[#00ff66] truncate tabular-nums mt-0.5">
              {currentTrack.artist} · {formatTime(currentTime)} / {formatTime(effectiveDuration)}
            </p>
          </div>
        )}

        {/* Bottom Left Live Frequency Ticker & High Precision Sync HUD */}
        <div className={`absolute z-10 flex flex-wrap items-center gap-2 pointer-events-none text-[10px] md:text-[11px] font-mono tabular-nums text-slate-400 ${isVisualizerFullscreen ? 'bottom-4 left-4' : 'bottom-2 left-3'}`}>
          <span className="text-[#00ff66] font-bold">44.1 kHz</span>
          <span className="text-slate-600">·</span>
          <span>DRIFT <strong className="text-slate-200">±{driftOffsetMs}ms</strong></span>
          <span className="text-slate-600">·</span>
          <span>RTT <strong className="text-slate-200">{rttMs}ms</strong></span>
        </div>
      </div>

      {/* Track Metadata Info */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          {/* Persistent YouTube IFrame host (compact artwork player when YT track is active, tiny dormant container otherwise) */}
          <div
            ref={ytSlotRef}
            className={
              isYouTubeTrack
                ? 'w-16 h-12 rounded-xl overflow-hidden border border-[#00ff66]/55 bg-black shrink-0 shadow-[0_0_14px_rgba(0,255,102,0.18)]'
                : 'w-px h-px overflow-hidden opacity-0 pointer-events-none absolute -z-10'
            }
          />
          {!isYouTubeTrack && (
            currentTrack?.artworkUrl ? (
              <img
                src={currentTrack.artworkUrl}
                alt=""
                className="w-12 h-12 rounded-xl object-cover border border-[#00ff66]/45 shrink-0 shadow-[0_0_14px_rgba(0,255,102,0.18)]"
              />
            ) : (
              <div className="w-12 h-12 rounded-xl bg-[#00ff66]/10 border border-[#00ff66]/40 flex items-center justify-center text-[#00ff66] shrink-0 shadow-[0_0_16px_rgba(0,255,102,0.15),inset_0_1px_0_rgba(255,255,255,0.06)]">
                <MusicPartyIcon size={30} className={`w-7 h-7 ${isActivelyPlaying ? 'animate-pulse' : ''}`} />
              </div>
            )
          )}
          <div className="min-w-0">
            <h2 className="text-base md:text-lg font-bold text-white truncate tracking-tight">
              {currentTrack ? currentTrack.title : 'NO TRACK LOADED'}
            </h2>
            <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-slate-400 font-mono mt-0.5 truncate">
              <span className="text-[#00ff66] font-semibold">{currentTrack ? currentTrack.artist : 'Select track below'}</span>
              {currentTrack && (
                <>
                  <span className="text-slate-600">·</span>
                  <span className="text-slate-400">
                    <span className="text-slate-500 uppercase text-[10px]">{currentTrack.source || 'upload'}</span>
                  </span>
                  <span className="text-slate-600">·</span>
                  <span className="text-slate-400">
                    by <span className="text-slate-200 font-medium">{currentTrack.uploaderName || 'Admin Host'}</span>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Sync Status & Admin Host Access Badge */}
        <div className="flex flex-col items-end text-right shrink-0 gap-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#00ff66]">
            <MusicPartyIcon size={15} className={`w-4 h-4 ${playback.isPlaying ? 'animate-pulse' : ''}`} />
            <span className="font-bold hidden sm:inline tracking-wide">
              ALL LISTENERS AUTO-SYNCED
            </span>
          </div>
          {isHost && onOpenPermissions ? (
            <button
              type="button"
              onClick={onOpenPermissions}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#00ff66]/12 hover:bg-[#00ff66]/22 border border-[#00ff66]/45 hover:border-[#00ff66] text-[#00ff66] text-[10px] font-mono font-bold transition-all duration-150 active:scale-[0.97]"
              title="Manage guest access tiers and upload permissions"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>GUEST PERMISSIONS</span>
              {pendingRequestCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#00ff66] text-[#060709] text-[9px] font-extrabold leading-none tabular-nums">
                  {pendingRequestCount}
                </span>
              )}
            </button>
          ) : !isHost ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowRequestPopup(!showRequestPopup)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-mono font-bold transition-all duration-150 active:scale-[0.97] ${
                  hasPlaybackControl
                    ? 'bg-[#00ff66]/12 hover:bg-[#00ff66]/22 border-[#00ff66]/45 text-[#00ff66]'
                    : 'bg-[#00e5ff]/10 hover:bg-[#00e5ff]/18 border-[#00e5ff]/40 text-[#00e5ff]'
                }`}
                title="Click to request Full Access"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{hasPlaybackControl ? 'FULL ACCESS' : 'PARTIAL ACCESS (REQUEST)'}</span>
              </button>
              {showRequestPopup && (
                <div className="absolute right-0 top-full mt-2 w-56 p-3 bg-[#0b0e13] border border-[#00e5ff]/50 rounded-xl shadow-2xl z-50 flex flex-col gap-2 ui-panel-reveal">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono text-white font-bold">Request Full Access</span>
                    <button
                      type="button"
                      onClick={() => setShowRequestPopup(false)}
                      className="text-slate-400 hover:text-white text-xs cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                  <span className="text-[10px] text-slate-400 leading-relaxed">
                    Ask the Admin Host for DJ playback controls and queue management via this banner popup.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onRequestFullAccess?.();
                      setRequestedFull(true);
                      setTimeout(() => setShowRequestPopup(false), 2000);
                    }}
                    className="h-7 bg-[#00e5ff] text-[#060709] rounded font-mono text-[10px] font-extrabold hover:bg-[#33ffde] transition-colors cursor-pointer"
                  >
                    {requestedFull ? 'REQUEST SENT ✓' : 'SEND REQUEST TO HOST'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <span className="hidden sm:inline text-[11px] font-mono text-slate-400">
              {hasPlaybackControl ? 'Full Access playback control' : 'Always synced to live stream'}
            </span>
          )}
        </div>
      </div>

      {/* Scrub Bar & Timeline */}
      <div className="flex flex-col gap-2">
        <div className="relative flex items-center py-1">
          <input
            type="range"
            min={0}
            max={effectiveDuration || 100}
            step={0.1}
            value={currentTime}
            disabled={!hasPlaybackControl}
            onMouseDown={() => hasPlaybackControl && setIsUserScrubbing(true)}
            onTouchStart={() => hasPlaybackControl && setIsUserScrubbing(true)}
            onChange={handleScrubberChange}
            onMouseUp={handleScrubberCommit}
            onTouchEnd={handleScrubberCommit}
            onKeyUp={(e) => {
              if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
                handleScrubberCommit(e);
              }
            }}
            style={{
              background: `linear-gradient(to right, #00ff66 0%, #00ff66 ${Math.min(100, Math.max(0, progressPercent))}%, #161b22 ${Math.min(100, Math.max(0, progressPercent))}%, #161b22 100%)`,
            }}
            className={`w-full neon-range ${hasPlaybackControl ? 'cursor-pointer' : 'cursor-not-allowed opacity-75'}`}
            title={hasPlaybackControl ? 'Seek track position' : 'Always auto-synced to room stream'}
          />
        </div>
        <div className="flex justify-between items-center text-xs font-mono tabular-nums text-slate-400 px-0.5">
          <span className="text-[#00ff66] font-semibold">{formatTime(currentTime)}</span>
          <span>{formatTime(effectiveDuration)}</span>
        </div>
      </div>

      {/* Synchronized Playback Controls, Volume & Embedded Upload / Search Section */}
      <div className="flex flex-col gap-4 pt-3 border-t border-white/[0.07]">
        {/* Row 1: Balanced Transport Controls (Left) + Volume & Resync (Right) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Player Buttons: Prev / Play / Next */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={onPrev}
              disabled={!currentTrack || !hasPlaybackControl}
              className="h-10 w-10 rounded-xl bg-[#060709] border border-white/[0.1] hover:border-[#00ff66]/65 hover:bg-[#00ff66]/8 text-slate-300 hover:text-[#00ff66] transition-all duration-150 active:scale-[0.95] flex items-center justify-center disabled:opacity-35 disabled:pointer-events-none"
              title={hasPlaybackControl ? 'Previous Track' : 'Only Full Access / Host controls tracks'}
            >
              <SkipBack className="w-4 h-4" />
            </button>

            <button
              onClick={handlePlayToggle}
              disabled={!currentTrack || !hasPlaybackControl}
              className="h-12 w-12 rounded-xl bg-[#00ff66] hover:bg-[#33ff85] text-[#060709] border border-[#00ff66] font-bold shadow-[0_0_22px_rgba(0,255,102,0.36)] hover:shadow-[0_0_28px_rgba(0,255,102,0.55)] transition-all duration-150 hover:scale-105 active:scale-95 flex items-center justify-center disabled:opacity-35 disabled:pointer-events-none"
              title={
                !hasPlaybackControl
                  ? 'Always auto-synced to room playback'
                  : isActivelyPlaying
                  ? 'Pause room stream'
                  : 'Play for all participants'
              }
            >
              {isActivelyPlaying ? (
                <Pause className="w-5 h-5 fill-current stroke-[2.5]" />
              ) : (
                <Play className="w-5 h-5 fill-current stroke-[2.5] ml-0.5" />
              )}
            </button>

            <button
              onClick={() => {
                visualizerRef.current?.unlockContext();
                setAutoplayBlocked(false);
                onNext(undefined, 'manual');
              }}
              disabled={!currentTrack || !hasPlaybackControl}
              className="h-10 w-10 rounded-xl bg-[#060709] border border-white/[0.1] hover:border-[#00ff66]/65 hover:bg-[#00ff66]/8 text-slate-300 hover:text-[#00ff66] transition-all duration-150 active:scale-[0.95] flex items-center justify-center disabled:opacity-35 disabled:pointer-events-none"
              title={hasPlaybackControl ? 'Next Track' : 'Only Full Access / Host controls tracks'}
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          {/* Mobile Mute/Unmute Toggle OR Desktop Volume Slider + Resync Button */}
          <div className="flex items-center gap-2.5 shrink-0 ml-auto">
            {isMobileDevice ? (
              <button
                type="button"
                onClick={() => {
                  visualizerRef.current?.unlockContext();
                  setIsMuted((m) => !m);
                }}
                className={`h-9 flex items-center gap-1.5 px-3 rounded-xl border font-mono text-xs font-bold transition-all duration-150 active:scale-[0.97] ${
                  isMuted
                    ? 'bg-red-950/40 border-red-500/65 text-red-300'
                    : 'bg-[#060709] border-[#00ff66]/45 text-[#00ff66] shadow-[0_0_12px_rgba(0,255,102,0.16)]'
                }`}
                title={isMuted ? 'Unmute Audio' : 'Mute Audio'}
                aria-label={isMuted ? 'Unmute Audio' : 'Mute Audio'}
              >
                {isMuted ? (
                  <>
                    <VolumeX className="w-4 h-4 text-red-400" />
                    <span>UNMUTE</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4 text-[#00ff66]" />
                    <span>MUTE</span>
                  </>
                )}
              </button>
            ) : (
              <div className="h-9 flex items-center gap-2 bg-[#060709] border border-white/[0.08] rounded-xl px-3">
                <button
                  type="button"
                  onClick={() => {
                    visualizerRef.current?.unlockContext();
                    setIsMuted(m => !m);
                  }}
                  className="text-slate-400 hover:text-[#00ff66] transition-colors"
                  title={isMuted ? 'Unmute' : 'Mute'}
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="w-4 h-4 text-red-400" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-[#00ff66]" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={isMuted ? 0 : volume}
                  onInput={(e) => {
                    const nextVol = parseFloat((e.target as HTMLInputElement).value);
                    visualizerRef.current?.unlockContext();
                    setVolume(nextVol);
                    if (isMuted && nextVol > 0) setIsMuted(false);
                  }}
                  onChange={(e) => {
                    const nextVol = parseFloat(e.target.value);
                    visualizerRef.current?.unlockContext();
                    setVolume(nextVol);
                    if (isMuted && nextVol > 0) setIsMuted(false);
                  }}
                  style={{
                    background: `linear-gradient(to right, #00ff66 0%, #00ff66 ${Math.round((isMuted ? 0 : volume) * 100)}%, #161b22 ${Math.round((isMuted ? 0 : volume) * 100)}%, #161b22 100%)`,
                  }}
                  className="w-24 sm:w-28 neon-range cursor-pointer"
                  title="Audio Volume"
                  aria-label="Audio Volume"
                />
                <span className="text-[11px] font-mono text-slate-300 w-8 tabular-nums text-right">
                  {Math.round((isMuted ? 0 : volume) * 100)}%
                </span>
              </div>
            )}

            <button
              onClick={() => {
                onRequestPing?.();
                visualizerRef.current?.unlockContext();
                if (isYouTubeTrack && ytPlayerRef.current && ytReadyRef.current && currentTrack) {
                  const target = Math.max(0, getCalculatedServerTime() + (playback.isPlaying ? 0.12 : 0));
                  lastSeekAtRef.current = Date.now();
                  setSyncStatus('syncing');
                  ytPlayerRef.current.seekTo(target, true);
                  setCurrentTime(target);
                  setTimeout(() => setSyncStatus('locked'), 400);
                  if (playback.isPlaying) {
                    setAutoplayBlocked(false);
                    ytPlayerRef.current.playVideo();
                  }
                } else if (audioRef.current && currentTrack) {
                  if (audioRef.current.readyState >= 1) {
                    const target = Math.max(0, getCalculatedServerTime() + (playback.isPlaying ? 0.08 : 0));
                    lastSeekAtRef.current = Date.now();
                    setSyncStatus('syncing');
                    audioRef.current.playbackRate = 1.0;
                    audioRef.current.currentTime = target;
                    setCurrentTime(target);
                    setTimeout(() => setSyncStatus('locked'), 400);
                    if (playback.isPlaying) {
                      audioRef.current.play()
                        .then(() => {
                          setAutoplayBlocked(false);
                          visualizerRef.current?.unlockContext();
                        })
                        .catch(() => setAutoplayBlocked(true));
                    }
                  } else {
                    pendingSeekOnReadyRef.current = true;
                    setSyncStatus('locked');
                  }
                }
              }}
              className="h-9 flex items-center gap-1.5 px-3 rounded-xl bg-[#060709] border border-[#00ff66]/35 hover:border-[#00ff66] hover:bg-[#00ff66]/10 text-xs font-mono font-semibold text-slate-200 hover:text-[#00ff66] transition-all duration-150 active:scale-[0.97]"
              title="Auto-sync active — tap to force immediate NTP snap"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#00ff66]" />
              <span className="hidden sm:inline">RESYNC</span>
            </button>
          </div>
        </div>

        {/* Hidden file input: on mobile devices uses extension list without audio/* or capture to keep mobile Files-folder selection active */}
        <input
          ref={fileInputRef}
          type="file"
          accept={
            isMobileDevice
              ? '.mp3,.wav,.ogg,.flac,.m4a,.aac,.opus,.wma,.aiff'
              : 'audio/*,.mp3,.wav,.ogg,.flac,.m4a,.aac,.opus,.wma,.aiff'
          }
          onChange={(e) => e.target.files?.[0] && handleFileSelect(e.target.files[0])}
          className="hidden"
        />

        {/* Row 2: Roomy 2-Column Upload & Stream Audio + Music Search Action Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {/* Column 1: Upload & Stream Audio */}
          {canUpload ? (
            <div className="flex items-stretch gap-1.5 min-w-0">
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => {
                  setIsSearchOpen(false);
                  fileInputRef.current?.click();
                }}
                className={`flex-1 min-w-0 cursor-pointer rounded-xl border px-3.5 py-2.5 transition-all duration-150 active:scale-[0.99] flex items-center justify-between gap-2.5 ${
                  isDragging && !isMobileDevice
                    ? 'border-[#00ff66] bg-[#00ff66]/14 shadow-[0_0_16px_rgba(0,255,102,0.22)]'
                    : isUploadOpen || selectedFile
                    ? 'border-[#00ff66]/75 bg-[#00ff66]/10'
                    : 'border-[#00ff66]/30 hover:border-[#00ff66]/80 bg-[#060709] hover:bg-[#00ff66]/[0.06]'
                }`}
                title="Browse or drop audio files (up to 500MB per song)"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[#00ff66]/12 border border-[#00ff66]/35 flex items-center justify-center text-[#00ff66] shrink-0">
                    <Upload className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex flex-col">
                    <span className="font-mono text-xs font-bold text-white truncate">
                      {selectedFile ? selectedFile.name : 'UPLOAD AUDIO'}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 truncate tabular-nums">
                      {selectedFile
                        ? `${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB ready`
                        : 'Max 500MB · MP3, WAV, FLAC'}
                    </span>
                  </div>
                </div>
                <span className="text-[10px] font-mono font-bold px-2.5 py-1 rounded-md bg-[#00ff66]/15 text-[#00ff66] border border-[#00ff66]/35 shrink-0">
                  BROWSE
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsUploadOpen((o) => {
                    const next = !o;
                    if (next) setIsSearchOpen(false);
                    return next;
                  });
                }}
                className={`px-2.5 rounded-xl border transition-all duration-150 flex items-center justify-center shrink-0 ${
                  isUploadOpen
                    ? 'bg-[#00ff66]/14 border-[#00ff66] text-[#00ff66]'
                    : 'bg-[#060709] border-white/[0.1] hover:border-[#00ff66]/60 text-slate-400 hover:text-[#00ff66]'
                }`}
                title={isUploadOpen ? 'Collapse upload tray' : 'Expand upload tray & session uploads'}
              >
                {isUploadOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            </div>
          ) : (
            <div
              className="min-w-0 rounded-xl border border-white/[0.08] bg-[#060709] px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-slate-500"
              title="Only Admin Host or granted users can upload tracks"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-slate-900 border border-white/[0.08] flex items-center justify-center text-slate-400 shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex flex-col">
                  <span className="font-mono text-xs font-bold text-slate-300 truncate">
                    UPLOAD LOCKED
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 truncate">
                    {hasPendingUploadRequest ? 'Pending Admin approval' : 'Ask Admin for upload access'}
                  </span>
                </div>
              </div>
              {onRequestUploadAccess && (
                <button
                  type="button"
                  disabled={hasPendingUploadRequest}
                  onClick={onRequestUploadAccess}
                  className={`px-2.5 py-1 rounded-md font-mono text-[10px] font-bold border transition-all shrink-0 ${
                    hasPendingUploadRequest
                      ? 'bg-amber-950/40 border-amber-500/50 text-amber-300 cursor-default'
                      : 'bg-[#00ff66]/15 hover:bg-[#00ff66]/25 border-[#00ff66]/60 text-[#00ff66] cursor-pointer'
                  }`}
                >
                  {hasPendingUploadRequest ? 'PENDING' : 'REQUEST'}
                </button>
              )}
            </div>
          )}

          {/* Column 2: Search YouTube Music, Open Streaming & Playlists */}
          <button
            type="button"
            onClick={() => {
              setIsSearchOpen((prev) => {
                const next = !prev;
                if (next) setIsUploadOpen(false);
                return next;
              });
            }}
            className={`rounded-xl border px-3.5 py-2.5 transition-all duration-150 active:scale-[0.99] flex items-center justify-between gap-2.5 min-w-0 ${
              isSearchOpen
                ? 'border-[#00ff66] bg-[#00ff66]/14 text-white shadow-[0_0_16px_rgba(0,255,102,0.18)]'
                : 'border-[#00ff66]/30 hover:border-[#00ff66]/80 bg-[#060709] hover:bg-[#00ff66]/[0.06] text-slate-200'
            }`}
            title="Search YouTube Music, Audius, Open Archive & Playlists"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#00ff66]/12 border border-[#00ff66]/35 flex items-center justify-center text-[#00ff66] shrink-0">
                <Search className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex flex-col text-left">
                <span className="font-mono text-xs font-bold text-white truncate">
                  SEARCH STREAM
                </span>
                <span className="font-mono text-[10px] text-slate-400 truncate">
                  YouTube Music · Open · Playlists
                </span>
              </div>
            </div>
            {isSearchOpen ? (
              <ChevronUp className="w-4 h-4 text-[#00ff66] shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            )}
          </button>
        </div>

        {/* Unified Inline YouTube Music & Open-Source Streaming Search / Playlist Panel */}
        {isSearchOpen && (
          <div className="ui-panel-reveal">
            <MusicSearchPanel
              isHost={isHost}
              canControlPlayback={hasPlaybackControl}
              canUpload={canUpload}
              userName={userName}
              onPlayTrackNow={onPlayTrackNow}
              onQueueTrack={onQueueTrack}
              onQueuePlaylist={onQueuePlaylist}
              onSuggestTrack={onSuggestTrack}
            />
          </div>
        )}

        {/* Unified Responsive Upload & Stream Audio Tray (Browser & Mobile) */}
        {canUpload && (isUploadOpen || selectedFile || isUploading || uploadStatus) && (
          <div className="ui-panel-reveal flex flex-col gap-3 bg-[#060709] border border-[#00ff66]/30 rounded-xl p-3.5 md:p-4">
            {!selectedFile && !isUploading && !isMobileDevice && (
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`cursor-pointer border border-dashed rounded-xl p-4 text-center transition-all flex flex-col sm:flex-row items-center justify-center gap-2.5 ${
                  isDragging
                    ? 'border-[#00ff66] bg-[#00ff66]/10 shadow-[0_0_15px_rgba(0,255,102,0.2)]'
                    : 'border-[#00ff66]/30 hover:border-[#00ff66]/75 bg-[#0b0e13]'
                }`}
              >
                <Upload className="w-4 h-4 text-[#00ff66] shrink-0" />
                <span className="text-xs text-slate-300">
                  Drag &amp; drop audio file here or <span className="text-[#00ff66] font-semibold underline">browse</span> · MP3, WAV, FLAC, OGG, M4A, AAC, OPUS (up to 500MB)
                </span>
              </div>
            )}

            {selectedFile && (
              <>
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.07]">
                  <div className="flex items-center gap-2 min-w-0">
                    <Music className="w-4 h-4 text-[#00ff66] shrink-0" />
                    <span className="text-xs font-mono text-[#00ff66] font-bold truncate">
                      {selectedFile.name}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
                      ({(selectedFile.size / (1024 * 1024)).toFixed(1)} / 500 MB)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0"
                    title="Clear selected file"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-mono text-slate-400 mb-1">TRACK TITLE</label>
                    <input
                      type="text"
                      value={uploadTitle}
                      onChange={(e) => setUploadTitle(e.target.value)}
                      placeholder="Track name"
                      className="w-full bg-[#0b0e13] border border-white/[0.1] focus:border-[#00ff66] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono text-slate-400 mb-1">ARTIST</label>
                    <input
                      type="text"
                      value={uploadArtist}
                      onChange={(e) => setUploadArtist(e.target.value)}
                      placeholder="Artist name"
                      className="w-full bg-[#0b0e13] border border-white/[0.1] focus:border-[#00ff66] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none transition-colors"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoQueue}
                      onChange={(e) => setAutoQueue(e.target.checked)}
                      className="accent-[#00ff66] rounded cursor-pointer"
                    />
                    <span>Add directly to room queue &amp; stream</span>
                  </label>

                  <button
                    type="button"
                    onClick={handleUpload}
                    disabled={isUploading}
                    className="w-full sm:w-auto px-4 py-2 bg-[#00ff66] hover:bg-[#33ff85] text-[#060709] font-mono text-xs font-extrabold rounded-lg shadow-[0_0_14px_rgba(0,255,102,0.28)] transition-all active:scale-[0.98] flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isUploading ? `STREAMING UPLOAD (${uploadProgress}%)...` : 'UPLOAD & STREAM'}</span>
                  </button>
                </div>
              </>
            )}

            {isUploading && (
              <div className="flex flex-col gap-1.5">
                <div className="w-full bg-slate-900 h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-[#00ff66] h-full shadow-[0_0_8px_#00ff66] transition-all duration-150"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
                {selectedFile && (
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    Uploading {uploadedMb.toFixed(1)} MB / {(selectedFile.size / (1024 * 1024)).toFixed(1)} MB ({uploadProgress}%)
                  </span>
                )}
              </div>
            )}

            {uploadStatus && (
              <div
                className={`px-3 py-2 rounded-lg text-xs font-mono flex items-center gap-2 ${
                  uploadStatus.type === 'success'
                    ? 'bg-[#00ff66]/14 border border-[#00ff66]/45 text-[#00ff66]'
                    : 'bg-red-950/40 border border-red-500/50 text-red-300'
                }`}
              >
                {uploadStatus.type === 'success' ? (
                  <Check className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span className="break-words">{uploadStatus.text}</span>
              </div>
            )}

            {uploadedSessionTracks.length > 0 && (
              <div className="flex flex-col gap-1.5 pt-2 border-t border-white/[0.07]">
                <span className="text-[10px] font-mono text-slate-400">UPLOADED IN THIS SESSION:</span>
                <div className="flex flex-col gap-1.5 max-h-32 overflow-y-auto pr-1">
                  {uploadedSessionTracks.map((tr) => (
                    <div
                      key={tr.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#0b0e13] border border-white/[0.07] hover:border-[#00ff66]/35 text-xs font-mono transition-colors"
                    >
                      <div className="min-w-0 truncate">
                        <span className="text-white font-bold">{tr.title}</span>
                        <span className="text-slate-500 ml-2">by {tr.artist}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onQueueTrack(tr)}
                          className="px-2 py-0.5 bg-[#00ff66]/15 hover:bg-[#00ff66]/30 border border-[#00ff66]/50 text-[#00ff66] rounded text-[10px] whitespace-nowrap transition-colors"
                          title="Queue into room playlist"
                        >
                          + QUEUE
                        </button>
                        <button
                          type="button"
                          onClick={() => onSuggestTrack(tr)}
                          className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-[10px] whitespace-nowrap transition-colors"
                          title="Submit as song suggestion"
                        >
                          SUGGEST
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
