import React, { useState, useEffect, useRef, useCallback } from 'react';
import { PartyLoginPage, RecentParty } from './components/PartyLoginPage.tsx';
import { TopNav } from './components/TopNav.tsx';
import { ProjectLinks } from './components/ProjectLinks.tsx';
import { VoiceCallBar } from './components/VoiceCallBar.tsx';
import { AudioPlayerDeck } from './components/AudioPlayerDeck.tsx';
import { QueueAndSuggestions } from './components/QueueAndSuggestions.tsx';
import { LiveChat } from './components/LiveChat.tsx';
import { InviteModal } from './components/InviteModal.tsx';
import { UserDrawer } from './components/UserDrawer.tsx';
import { ReactionOverlay, ReactionBurst } from './components/ReactionOverlay.tsx';
import { PreviousSongVote } from './components/PreviousSongVote.tsx';
import { LoginWaveIntro } from './components/LoginWaveIntro.tsx';
import { WebSocketService } from './services/websocket.ts';
import { VoiceService } from './services/voiceService.ts';
import { RoomState, RoomUser, Track, SongSuggestion, ChatMessage, PlaybackState, VoicePeer, PreviousTrackVote, UploadAccessRequest, RoomAccessTier } from './types/index.ts';
import { AlertCircle, Check, X, Upload } from 'lucide-react';
import { generateAbstractAudioUsername } from './utils/audioThemeGenerator.ts';

const RANDOM_NAMES = ['Bitcrushed Oscillator', 'Fuzz Vacuum', 'Subharmonic 808', 'Tape Saturator 99', 'Resonance Glitch', 'Acid RingMod 404'];
const AVATAR_COLORS = ['#00ff66', '#00e5ff', '#39ff14', '#76ff03', '#00ffaa', '#64ffda'];
const RECENT_PARTIES_KEY = 'dopamine_recent_parties';

function checkIsPageReload(): boolean {
  try {
    const navEntries = performance.getEntriesByType('navigation');
    if (navEntries.length > 0) {
      const nav = navEntries[0] as PerformanceNavigationTiming;
      if (nav.type === 'reload') return true;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if ((performance as any)?.navigation?.type === 1) {
      return true;
    }
    if (sessionStorage.getItem('dopamine_page_reloaded') === 'true') {
      sessionStorage.removeItem('dopamine_page_reloaded');
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

function readStoredRecentParties(): RecentParty[] {
  try {
    const raw = localStorage.getItem(RECENT_PARTIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is RecentParty => Boolean(item && typeof item.code === 'string' && item.code.trim()))
      .slice(0, 8);
  } catch {
    return [];
  }
}

function writeStoredRecentParties(list: RecentParty[]) {
  try {
    localStorage.setItem(RECENT_PARTIES_KEY, JSON.stringify(list.slice(0, 8)));
  } catch {
    // ignore storage quota errors
  }
}

function recordPartyInList(prev: RecentParty[], code: string): RecentParty[] {
  const clean = code.trim().toUpperCase();
  if (!clean) return prev;
  const next = [{ code: clean, lastEnteredAt: Date.now() }, ...prev.filter((p) => p.code !== clean)].slice(0, 8);
  writeStoredRecentParties(next);
  return next;
}

export default function App() {
  const isReload = checkIsPageReload();

  // If the page was reloaded, strip room parameter so refresh always resets and returns to login screen
  if (isReload) {
    try {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('room');
      window.history.replaceState({}, '', cleanUrl.pathname);
    } catch {
      // ignore
    }
  }

  // Reload always resets state and returns to login screen.
  // Direct invite links (?room=...) skip login ONLY on initial fresh link navigation (not on reload).
  const [hasEnteredParty, setHasEnteredParty] = useState<boolean>(() => {
    if (isReload) return false;
    const params = new URLSearchParams(window.location.search);
    return Boolean(params.get('room')?.trim());
  });
  const [showLoginIntro, setShowLoginIntro] = useState<boolean>(false);

  // Track reload intent via beforeunload event
  useEffect(() => {
    const handleBeforeUnload = () => {
      try {
        sessionStorage.setItem('dopamine_page_reloaded', 'true');
      } catch {
        // ignore
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  // Determine Initial Room Code from URL query or default
  const [roomCode, setRoomCode] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room')?.trim();
    return roomParam ? roomParam.toUpperCase() : 'FUZZ-VACUUM';
  });

  // Recent Party Numbers entered or visited via share link
  const [recentParties, setRecentParties] = useState<RecentParty[]>(() => {
    const initial = readStoredRecentParties();
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room')?.trim();
    if (roomParam) {
      return recordPartyInList(initial, roomParam);
    }
    return initial;
  });

  // User Profile with weird abstract audio defaults
  const [currentUser, setCurrentUser] = useState<RoomUser>(() => {
    const savedId = localStorage.getItem('dopamine_user_id') || 'usr-' +
      Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    const savedName = localStorage.getItem('dopamine_user_name') || generateAbstractAudioUsername();
    const savedColor = localStorage.getItem('dopamine_avatar_color') || AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
    const savedTierRaw = localStorage.getItem('dopamine_access_tier');
    const savedTier: RoomAccessTier = savedTierRaw === 'full' ? 'full' : 'partial';

    localStorage.setItem('dopamine_user_id', savedId);
    localStorage.setItem('dopamine_user_name', savedName);
    localStorage.setItem('dopamine_avatar_color', savedColor);

    return {
      id: savedId,
      name: savedName,
      avatarColor: savedColor,
      joinedAt: Date.now(),
      accessTier: savedTier,
    };
  });

  // Room & Playback State
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [playback, setPlayback] = useState<PlaybackState>({
    currentTrackId: null,
    isPlaying: false,
    positionSec: 0,
    lastUpdated: Date.now(),
    playbackRate: 1.0,
  });
  const [queue, setQueue] = useState<Track[]>([]);
  const [suggestions, setSuggestions] = useState<SongSuggestion[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [users, setUsers] = useState<RoomUser[]>([]);
  const [uploadRequests, setUploadRequests] = useState<UploadAccessRequest[]>([]);
  const [reactionBurst, setReactionBurst] = useState<ReactionBurst | null>(null);
  const [previousTrackVotes, setPreviousTrackVotes] = useState<PreviousTrackVote | null>(null);

  // NTP Sync Estimation Metrics & Authoritative Heartbeat Anchor
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState<number>(0);
  const [rttMs, setRttMs] = useState<number>(0);
  const [heartbeat, setHeartbeat] = useState<{ positionSec: number; timestamp: number } | null>(null);

  // WebRTC Voice Call States (iOS / Android / Desktop)
  const [inVoice, setInVoice] = useState<boolean>(false);
  const [isVoiceMuted, setIsVoiceMuted] = useState<boolean>(false);
  const [isVoiceDeafened, setIsVoiceDeafened] = useState<boolean>(false);
  const [isLocalSpeaking, setIsLocalSpeaking] = useState<boolean>(false);
  const [voicePeers, setVoicePeers] = useState<VoicePeer[]>([]);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);

  // Modals
  const [isInviteOpen, setIsInviteOpen] = useState<boolean>(false);
  const [isUsersOpen, setIsUsersOpen] = useState<boolean>(false);

  // Service References
  const wsServiceRef = useRef<WebSocketService | null>(null);
  const voiceServiceRef = useRef<VoiceService | null>(null);
  const ntpSamplesRef = useRef<Array<{ rtt: number; offset: number }>>([]);
  const currentUserRef = useRef<RoomUser>(currentUser);
  currentUserRef.current = currentUser;

  // Initialize Voice Service
  useEffect(() => {
    const voiceService = new VoiceService(
      (to, signal) => {
        wsServiceRef.current?.send({
          type: 'voice:signal',
          to,
          signal,
        });
      },
      (isMuted, isDeafened, isSpeaking) => {
        wsServiceRef.current?.send({
          type: 'voice:state',
          isMuted,
          isDeafened,
          isSpeaking,
        });
      },
      {
        onSpeakingChange: (speaking) => {
          setIsLocalSpeaking(speaking);
        },
        onVoiceStateChange: (state) => {
          setInVoice(state.inVoice);
          setIsVoiceMuted(state.isMuted);
          setIsVoiceDeafened(state.isDeafened);
        },
        onError: (errMsg) => {
          setVoiceError(errMsg);
          setTimeout(() => setVoiceError(null), 6000);
        },
      }
    );

    voiceServiceRef.current = voiceService;

    return () => {
      voiceService.leave();
    };
  }, []);

  // Initialize and connect WebSocket only once a party has been entered (or skipped via link)
  useEffect(() => {
    if (!hasEnteredParty) return;

    // Update URL query param to reflect room without refreshing
    const url = new URL(window.location.href);
    url.searchParams.set('room', roomCode);
    window.history.replaceState({}, '', url.toString());

    const wsService = new WebSocketService({
      onRoomInit: (state) => {
        setRoomState(state);
        setPlayback(state.playback);
        setHeartbeat(null);
        setQueue(state.queue);
        setSuggestions(state.suggestions);
        setMessages(state.messages);
        setUsers(state.users);
        setUploadRequests(state.uploadRequests || []);
        if (state.previousTrackVotes !== undefined) {
          setPreviousTrackVotes(state.previousTrackVotes);
        }
        const selfInRoom = state.users.find((u) => u.id === currentUserRef.current.id);
        if (selfInRoom) {
          const syncedUser = { ...currentUserRef.current, name: selfInRoom.name, accessTier: selfInRoom.accessTier };
          currentUserRef.current = syncedUser;
          wsServiceRef.current?.updateUser(syncedUser);
          setCurrentUser((prev) =>
            prev.accessTier === selfInRoom.accessTier && prev.name === selfInRoom.name
              ? prev
              : { ...prev, name: selfInRoom.name, accessTier: selfInRoom.accessTier }
          );
        }
        // Reset NTP samples on room init and take rapid calibration pings
        ntpSamplesRef.current = [];
        wsServiceRef.current?.sendPing();
        setTimeout(() => wsServiceRef.current?.sendPing(), 250);
        setTimeout(() => wsServiceRef.current?.sendPing(), 600);
        setTimeout(() => wsServiceRef.current?.sendPing(), 1200);
      },
      onPermissionsUpdated: (hostId, uploadAllowedUserIds, newUploadRequests, updatedUsers, msg) => {
        setRoomState((prev) =>
          prev
            ? { ...prev, hostId, uploadAllowedUserIds, uploadRequests: newUploadRequests, users: updatedUsers }
            : prev
        );
        setUploadRequests(newUploadRequests);
        setUsers(updatedUsers);
        const selfInRoom = updatedUsers.find((u) => u.id === currentUserRef.current.id);
        if (selfInRoom) {
          const syncedUser = { ...currentUserRef.current, accessTier: selfInRoom.accessTier };
          currentUserRef.current = syncedUser;
          wsServiceRef.current?.updateUser(syncedUser);
          if (!selfInRoom.isHost && selfInRoom.accessTier) {
            localStorage.setItem('dopamine_access_tier', selfInRoom.accessTier);
          }
          setCurrentUser((prev) =>
            prev.accessTier === selfInRoom.accessTier ? prev : { ...prev, accessTier: selfInRoom.accessTier }
          );
        }
        if (msg) setMessages((prev) => [...prev, msg]);
      },
      onUserJoined: (user, msg) => {
        setUsers((prev) => {
          const existing = prev.findIndex((u) => u.id === user.id);
          if (existing >= 0) {
            const copy = [...prev];
            copy[existing] = user;
            return copy;
          }
          return [...prev, user];
        });
        if (msg) setMessages((prev) => [...prev, msg]);
      },
      onUserUpdated: (updatedUser, updatedUsers, msg) => {
        setUsers(updatedUsers);
        setUploadRequests((prev) =>
          prev.map((r) => (r.userId === updatedUser.id ? { ...r, userName: updatedUser.name } : r))
        );
        setVoicePeers((prev) =>
          prev.map((p) => (p.id === updatedUser.id ? { ...p, name: updatedUser.name } : p))
        );
        if (msg) setMessages((prev) => [...prev, msg]);
      },
      onUserLeft: (userId, _userName, msg) => {
        setUsers((prev) => prev.filter((u) => u.id !== userId));
        if (msg) setMessages((prev) => [...prev, msg]);
      },
      onError: (errMsg) => {
        setRoomError(errMsg);
        setTimeout(() => setRoomError(null), 5000);
      },
      onPlaybackSync: (newPlayback, msg) => {
        setPlayback(newPlayback);
        setHeartbeat(null);
        if (msg) setMessages((prev) => [...prev, msg]);
      },
      onPlaybackHeartbeat: (positionSec, timestamp) => {
        // Store authoritative server heartbeat separately without churning playback ref
        setHeartbeat({ positionSec, timestamp });
      },
      onQueueUpdated: (newQueue, currentTrackId, msg) => {
        setQueue(newQueue);
        if (currentTrackId) {
          setPlayback((p) => ({ ...p, currentTrackId }));
        }
        if (msg) setMessages((prev) => [...prev, msg]);
      },
      onSuggestionsUpdated: (newSuggestions, msg) => {
        setSuggestions(newSuggestions);
        if (msg) setMessages((prev) => [...prev, msg]);
      },
      onHistoryUpdated: (prevVotes, msg) => {
        setPreviousTrackVotes(prevVotes);
        if (msg) setMessages((prev) => [...prev, msg]);
      },
      onChatMessage: (message) => {
        setMessages((prev) => [...prev, message]);
      },
      onMessagesUpdated: (updatedMessages) => {
        setMessages(updatedMessages);
      },
      onReactionBurst: (burst) => {
        setReactionBurst(burst);
      },
      onVoicePeers: (peers) => {
        setVoicePeers(peers);
        // If we are currently in voice, initiate P2P WebRTC mesh connection with peers
        if (voiceServiceRef.current?.getInVoice()) {
          peers.forEach((p) => {
            voiceServiceRef.current?.connectToPeer(p.id);
          });
        }
      },
      onVoicePeerJoined: (peer, msg) => {
        setVoicePeers((prev) => [...prev.filter((p) => p.id !== peer.id), peer]);
        if (voiceServiceRef.current?.getInVoice()) {
          voiceServiceRef.current.connectToPeer(peer.id);
        }
        if (msg) setMessages((prev) => [...prev, msg]);
      },
      onVoicePeerLeft: (peerId, _peerName, msg) => {
        setVoicePeers((prev) => prev.filter((p) => p.id !== peerId));
        voiceServiceRef.current?.removePeer(peerId);
        if (msg) setMessages((prev) => [...prev, msg]);
      },
      onVoiceSignal: (from, signal) => {
        voiceServiceRef.current?.handleSignal(from, signal);
      },
      onVoicePeerState: (peerId, isMuted, isDeafened, isSpeaking) => {
        setVoicePeers((prev) =>
          prev.map((p) => (p.id === peerId ? { ...p, isMuted, isDeafened, isSpeaking } : p))
        );
      },
      onPong: (clientTime, serverTime) => {
        const now = Date.now();
        const rtt = Math.max(0, now - clientTime);
        const rawOffset = Math.round((serverTime + rtt / 2) - now);

        // Minimum-RTT NTP filter (rejects mobile 4G/WiFi jitter spikes)
        const samples = ntpSamplesRef.current;
        samples.push({ rtt, offset: rawOffset });
        if (samples.length > 6) {
          samples.shift();
        }
        const bestSample = samples.reduce((best, curr) => (curr.rtt < best.rtt ? curr : best), samples[0]);

        setRttMs(rtt);
        setServerTimeOffsetMs(bestSample.offset);
      },
      onConnectionChange: (connected) => {
        setIsConnected(connected);
      },
    });

    wsService.connect(roomCode, currentUserRef.current);
    wsServiceRef.current = wsService;

    return () => {
      wsService.disconnect();
    };
  }, [roomCode, hasEnteredParty]);

  // Voice Action Handlers
  const handleJoinVoice = useCallback(async () => {
    setVoiceError(null);
    const success = await voiceServiceRef.current?.join();
    if (success) {
      wsServiceRef.current?.send({ type: 'voice:join' });
    }
  }, []);

  const handleLeaveVoice = useCallback(() => {
    voiceServiceRef.current?.leave();
    wsServiceRef.current?.send({ type: 'voice:leave' });
  }, []);

  const handleToggleVoiceMute = useCallback(() => {
    voiceServiceRef.current?.toggleMute();
  }, []);

  const handleToggleVoiceDeafen = useCallback(() => {
    voiceServiceRef.current?.toggleDeafen();
  }, []);

  // Synchronized Playback Handlers
  const handlePlay = useCallback((positionSec: number) => {
    wsServiceRef.current?.send({
      type: 'playback:play',
      positionSec,
    });
  }, []);

  const handlePause = useCallback((positionSec: number) => {
    wsServiceRef.current?.send({
      type: 'playback:pause',
      positionSec,
    });
  }, []);

  const handleSeek = useCallback((positionSec: number) => {
    wsServiceRef.current?.send({
      type: 'playback:seek',
      positionSec,
    });
  }, []);

  const handleNext = useCallback((expectedTrackId?: string, reason?: 'manual' | 'track_end') => {
    wsServiceRef.current?.send({
      type: 'playback:next',
      expectedTrackId,
      reason: reason || (expectedTrackId ? 'track_end' : 'manual'),
    });
  }, []);

  const handleRequestPing = useCallback(() => {
    wsServiceRef.current?.sendPing();
  }, []);

  const handlePrev = useCallback(() => {
    wsServiceRef.current?.send({
      type: 'playback:prev',
    });
  }, []);

  const handlePlayTrack = useCallback((trackId: string) => {
    wsServiceRef.current?.send({
      type: 'playback:set_track',
      trackId,
    });
  }, []);

  const handleRemoveTrack = useCallback((trackId: string) => {
    wsServiceRef.current?.send({
      type: 'queue:remove',
      trackId,
    });
  }, []);

  // Upload & Queue Handlers
  const handleQueueTrack = useCallback((track: Track) => {
    wsServiceRef.current?.send({
      type: 'queue:add',
      track,
    });
  }, []);

  const handlePlayTrackNow = useCallback((track: Track) => {
    wsServiceRef.current?.send({
      type: 'playback:play_track_now',
      track,
    });
  }, []);

  const handleQueuePlaylist = useCallback((tracks: Track[], playFirst: boolean, playlistTitle: string) => {
    wsServiceRef.current?.send({
      type: 'queue:add_many',
      tracks,
      playFirst,
      playlistTitle,
    });
  }, []);

  const handleSuggestUploadedTrack = useCallback((track: Track) => {
    wsServiceRef.current?.send({
      type: 'suggestion:add',
      title: track.title,
      artist: track.artist,
      note: track.source && track.source !== 'upload' ? `${track.source.toUpperCase()} stream suggestion` : 'Uploaded session file',
      trackId: track.id,
    });
  }, []);

  // Suggestions Handlers
  const handleVoteSuggestion = useCallback((suggestionId: string) => {
    wsServiceRef.current?.send({
      type: 'suggestion:vote',
      suggestionId,
    });
  }, []);

  const handlePromoteSuggestion = useCallback((suggestionId: string) => {
    wsServiceRef.current?.send({
      type: 'suggestion:promote',
      suggestionId,
    });
  }, []);

  const handleVotePreviousTrack = useCallback((reaction: 'fire' | 'vibe' | 'heavy' | 'encore') => {
    wsServiceRef.current?.send({
      type: 'history:vote',
      reaction,
    });
  }, []);

  const handleAddSuggestion = useCallback((title: string, artist: string, note?: string) => {
    wsServiceRef.current?.send({
      type: 'suggestion:add',
      title,
      artist,
      note,
    });
  }, []);

  // Chat & Reaction Handlers
  const handleSendMessage = useCallback((text: string) => {
    wsServiceRef.current?.send({
      type: 'chat:send',
      text,
    });
  }, []);

  const handleSendReaction = useCallback((emoji: string) => {
    wsServiceRef.current?.send({
      type: 'chat:reaction',
      emoji,
    });
  }, []);

  const handleReactMessage = useCallback((messageId: string, emoji: string) => {
    wsServiceRef.current?.send({
      type: 'chat:react',
      messageId,
      emoji,
    });
  }, []);

  const handleReactionBurstComplete = useCallback((burst: ReactionBurst) => {
    const reactionMessage: ChatMessage = {
      id: burst.id,
      senderId: burst.senderId,
      senderName: burst.senderName,
      text: burst.emoji,
      timestamp: burst.timestamp,
      type: 'reaction',
      reactionEmoji: burst.emoji,
    };
    setMessages((prev) => {
      if (prev.some((m) => m.id === reactionMessage.id)) return prev;
      return [...prev, reactionMessage];
    });
  }, []);

  // Host Grant/Revoke Upload Access & Guest Request/Response
  const handleSetUploadAccess = useCallback((targetUserId: string, allowed: boolean) => {
    wsServiceRef.current?.send({
      type: 'host:set_upload_access',
      targetUserId,
      allowed,
    });
  }, []);

  const handleRequestUploadAccess = useCallback(() => {
    wsServiceRef.current?.send({
      type: 'upload:request_access',
    });
  }, []);

  const handleRequestFullAccess = useCallback(() => {
    wsServiceRef.current?.send({
      type: 'chat:send',
      text: `${currentUser.name} requested Full Access from the Admin Host.`,
    });
  }, [currentUser.name]);

  const handleRespondUploadRequest = useCallback((targetUserId: string, approved: boolean) => {
    wsServiceRef.current?.send({
      type: 'host:respond_upload_request',
      targetUserId,
      approved,
    });
  }, []);

  const handleSetUserAccessTier = useCallback((targetUserId: string, accessTier: RoomAccessTier) => {
    wsServiceRef.current?.setUserAccessTier(targetUserId, accessTier);
  }, []);

  const handleClearQueue = useCallback(() => {
    wsServiceRef.current?.send({
      type: 'queue:clear',
    });
  }, []);

  // Enter Party from Login Page
  const handleEnterParty = useCallback((partyNumber: string, updatedUserName?: string, accessTier?: RoomAccessTier) => {
    const cleanCode = partyNumber.trim().toUpperCase();
    if (!cleanCode) return;

    const cleanName = updatedUserName ? updatedUserName.trim().slice(0, 24) : '';
    const cleanTier: RoomAccessTier =
      accessTier === 'full' || accessTier === 'partial'
        ? accessTier
        : currentUserRef.current.accessTier || 'partial';

    if (cleanName) {
      localStorage.setItem('dopamine_user_name', cleanName);
    }
    localStorage.setItem('dopamine_access_tier', cleanTier);

    const updatedUser: RoomUser = {
      ...currentUserRef.current,
      name: cleanName || currentUserRef.current.name,
      accessTier: cleanTier,
    };
    currentUserRef.current = updatedUser;
    setCurrentUser(updatedUser);

    setRecentParties((prev) => recordPartyInList(prev, cleanCode));
    setRoomCode(cleanCode);
    setShowLoginIntro(true);
    setHasEnteredParty(true);
  }, []);

  const handleIntroComplete = useCallback(() => {
    setShowLoginIntro(false);
  }, []);

  const handleRemoveRecentParty = useCallback((partyNumber: string) => {
    setRecentParties((prev) => {
      const next = prev.filter((p) => p.code !== partyNumber);
      writeStoredRecentParties(next);
      return next;
    });
  }, []);

  const handleClearRecentParties = useCallback(() => {
    writeStoredRecentParties([]);
    setRecentParties([]);
  }, []);

  const handleLogout = useCallback(() => {
    if (inVoice) {
      handleLeaveVoice();
    }
    wsServiceRef.current?.disconnect();
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.pathname);
    try {
      sessionStorage.removeItem('dopamine_page_reloaded');
    } catch {
      // ignore
    }
    setShowLoginIntro(false);
    setHasEnteredParty(false);
    setIsConnected(false);
    setRoomState(null);
    setPlayback({
      currentTrackId: null,
      isPlaying: false,
      positionSec: 0,
      lastUpdated: Date.now(),
      playbackRate: 1.0,
    });
    setQueue([]);
    setMessages([]);
    setVoicePeers([]);
    setUploadRequests([]);
  }, [inVoice, handleLeaveVoice]);

  const handleReturnToLogin = handleLogout;

  // Room Switch
  const handleSwitchRoom = useCallback((newCode: string) => {
    const cleanCode = newCode.trim().toUpperCase();
    if (!cleanCode) return;
    if (inVoice) {
      handleLeaveVoice();
    }
    setRecentParties((prev) => recordPartyInList(prev, cleanCode));
    setRoomCode(cleanCode);
    setHasEnteredParty(true);
  }, [inVoice, handleLeaveVoice]);

  // Update Handle live across room without reconnecting WS
  const handleUpdateName = useCallback((newName: string) => {
    const cleanName = newName.trim().slice(0, 24);
    if (!cleanName) return;

    setCurrentUser((prev) => {
      if (prev.name === cleanName) return prev;
      const updated = { ...prev, name: cleanName };
      localStorage.setItem('dopamine_user_name', cleanName);
      wsServiceRef.current?.updateUser(updated);
      return updated;
    });

    setUsers((prev) =>
      prev.map((u) => (u.id === currentUserRef.current.id ? { ...u, name: cleanName } : u))
    );

    wsServiceRef.current?.send({
      type: 'user:update_name',
      name: cleanName,
    });
  }, []);

  // Derive authoritative Admin Host, Access Tier & Upload permissions for currentUser
  const activeSelf = users.find((u) => u.id === currentUser.id);
  const isHost = Boolean(
    activeSelf?.isHost || (roomState?.hostId && roomState.hostId === currentUser.id)
  );
  const isFullAccess = Boolean(
    isHost || (activeSelf ? activeSelf.accessTier === 'full' : currentUser.accessTier === 'full')
  );
  const canUpload = Boolean(
    isHost ||
      (activeSelf
        ? activeSelf.canUpload !== false
        : roomState?.uploadAllowedUserIds?.includes(currentUser.id) ?? true)
  );
  const hasPendingUploadRequest = uploadRequests.some((r) => r.userId === currentUser.id);

  // Find currently active track
  const currentTrack = queue.find((t) => t.id === playback.currentTrackId) || queue[0] || null;

  if (!hasEnteredParty) {
    return (
      <PartyLoginPage
        initialPartyNumber=""
        userName={currentUser.name}
        recentParties={recentParties}
        initialAccessTier={currentUser.accessTier || 'partial'}
        onEnterParty={handleEnterParty}
        onRemoveRecentParty={handleRemoveRecentParty}
        onClearRecentParties={handleClearRecentParties}
      />
    );
  }

  if (showLoginIntro) {
    return <LoginWaveIntro roomCode={roomCode} onComplete={handleIntroComplete} />;
  }

  return (
    <div className="min-h-screen gritty-bg text-slate-100 flex flex-col relative selection:bg-[#00ff66]/30 selection:text-[#00ff66]">
      {/* Top Navigation Bar with Dopamine tunes Party branding */}
      <TopNav
        room={roomState}
        currentUser={activeSelf || currentUser}
        isConnected={isConnected}
        isHost={isHost}
        onOpenInvite={() => setIsInviteOpen(true)}
        onOpenUsers={() => setIsUsersOpen(true)}
        onUpdateName={handleUpdateName}
        onLogout={handleLogout}
        userCount={users.length}
        pendingRequestCount={isHost ? uploadRequests.length : 0}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 py-4 sm:p-6 md:p-8 flex flex-col gap-5">
        {/* Top Aligned Status / Error / Upload Request Banners */}
        {(roomError || voiceError || (isHost && uploadRequests.length > 0)) && (
          <div className="flex flex-col gap-2.5 w-full ui-panel-reveal">
            {roomError && (
              <div className="bg-amber-950/55 border border-amber-500/60 rounded-xl px-3.5 py-2.5 text-amber-200 font-sans text-xs font-medium flex items-center gap-2.5 shadow-[0_6px_20px_rgba(0,0,0,0.35)]">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
                <span>{roomError}</span>
              </div>
            )}

            {voiceError && (
              <div className="bg-red-950/55 border border-red-500/60 rounded-xl px-3.5 py-2.5 text-red-200 font-sans text-xs font-medium flex items-center gap-2.5 shadow-[0_6px_20px_rgba(0,0,0,0.35)]">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                <span>{voiceError}</span>
              </div>
            )}

            {isHost && uploadRequests.length > 0 && (
              <div className="surface-card border border-[#00ff66]/45 rounded-2xl p-3.5 shadow-[0_12px_32px_rgba(0,0,0,0.45),0_0_20px_rgba(0,255,102,0.14)] flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-mono text-xs font-bold text-[#00ff66] tabular-nums">
                    <Upload className="w-4 h-4 animate-pulse shrink-0" />
                    <span>UPLOAD ACCESS REQUESTS ({uploadRequests.length})</span>
                  </div>
                  <span className="font-mono text-[10px] text-slate-400 hidden sm:inline tracking-wider">
                    ADMIN HOST APPROVAL REQUIRED
                  </span>
                </div>
                <div className="flex flex-col gap-2">
                  {uploadRequests.map((req) => (
                    <div
                      key={req.id}
                      className="surface-inset flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border border-white/[0.07]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-mono font-bold text-black shrink-0"
                          style={{ backgroundColor: req.avatarColor }}
                        >
                          {req.userName.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <span className="font-sans text-xs font-bold text-white block truncate">
                            {req.userName}
                          </span>
                          <span className="font-sans text-[11px] text-slate-400 block truncate">
                            Requests audio upload access
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleRespondUploadRequest(req.userId, true)}
                          className="h-8 flex items-center gap-1 px-2.5 sm:px-3 rounded-lg bg-[#00ff66] hover:bg-[#2fff80] text-[#060709] font-mono text-[11px] font-bold shadow-[0_0_10px_rgba(0,255,102,0.28)] transition-all active:scale-95 whitespace-nowrap cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                          <span>APPROVE</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRespondUploadRequest(req.userId, false)}
                          className="h-8 flex items-center gap-1 px-2.5 sm:px-3 rounded-lg bg-[#0b0e13] hover:bg-red-950/50 border border-red-500/45 text-red-300 hover:text-red-200 font-mono text-[11px] font-bold transition-all active:scale-95 whitespace-nowrap cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5 stroke-[2.5]" />
                          <span>DENY</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Main Grid: 2 Columns for full desktop presence */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
          {/* Left Column: Audio Player Deck with Default Waveform Visualizer & Music Upload (7 columns) */}
          <section className="lg:col-span-7 flex flex-col gap-5">
            {/* Audio Player Deck (includes embedded Upload & Stream Audio section) */}
            <AudioPlayerDeck
              currentTrack={currentTrack}
              playback={playback}
              isHost={isHost}
              canControlPlayback={isFullAccess}
              canUpload={canUpload}
              hasPendingUploadRequest={hasPendingUploadRequest}
              pendingRequestCount={isHost ? uploadRequests.length : 0}
              userId={currentUser.id}
              onPlay={handlePlay}
              onPause={handlePause}
              onSeek={handleSeek}
              onNext={handleNext}
              onPrev={handlePrev}
              onOpenPermissions={() => setIsUsersOpen(true)}
              onRequestUploadAccess={handleRequestUploadAccess}
              serverTimeOffsetMs={serverTimeOffsetMs}
              rttMs={rttMs}
              heartbeat={heartbeat}
              onRequestPing={handleRequestPing}
              roomCode={roomCode}
              userName={currentUser.name}
              onQueueTrack={handleQueueTrack}
              onPlayTrackNow={handlePlayTrackNow}
              onQueuePlaylist={handleQueuePlaylist}
              onSuggestTrack={handleSuggestUploadedTrack}
              onRequestFullAccess={handleRequestFullAccess}
            />

            {/* Previous Song Vote Component */}
            {previousTrackVotes && (
              <PreviousSongVote
                previousVote={previousTrackVotes}
                currentUserId={currentUser.id}
                onVote={handleVotePreviousTrack}
              />
            )}
          </section>

          {/* Right Column: Room Queue + Compact Voice Call + Room Chat/Logs/Online (5 columns) */}
          <section className="lg:col-span-5 flex flex-col gap-4">
            {/* Queue & Song Suggestions */}
            <QueueAndSuggestions
              queue={queue}
              currentTrackId={playback.currentTrackId}
              suggestions={suggestions}
              currentUserId={currentUser.id}
              isHost={isHost}
              isFullAccess={isFullAccess}
              onPlayTrack={handlePlayTrack}
              onRemoveTrack={handleRemoveTrack}
              onClearQueue={handleClearQueue}
              onVoteSuggestion={handleVoteSuggestion}
              onPromoteSuggestion={handlePromoteSuggestion}
              onAddSuggestion={handleAddSuggestion}
            />

            {/* Compact Cross-Platform Voice Call Bar right above Room Chat, Logs & Online */}
            <VoiceCallBar
              inVoice={inVoice}
              isMuted={isVoiceMuted}
              isDeafened={isVoiceDeafened}
              isSpeaking={isLocalSpeaking}
              voicePeers={voicePeers}
              currentUser={currentUser}
              onJoin={handleJoinVoice}
              onLeave={handleLeaveVoice}
              onToggleMute={handleToggleVoiceMute}
              onToggleDeafen={handleToggleVoiceDeafen}
            />

            {/* Live Chat, Stream Logs & Online Roster */}
            <LiveChat
              messages={messages}
              currentUserId={currentUser.id}
              users={users}
              onSendMessage={handleSendMessage}
              onSendReaction={handleSendReaction}
              onReactMessage={handleReactMessage}
            />
          </section>
        </div>
      </main>

      {/* Footer Notice */}
      <footer className="border-t border-white/[0.07] bg-[#060709]/95 px-6 py-4 mt-auto">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-mono text-slate-500">
          <div className="flex items-center gap-2 text-center sm:text-left">
            <span className="text-[#00ff66] font-bold tracking-wide">DOPAMINE TUNES PARTY</span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-400">SYNCHRONIZED AUDIO STREAMING &amp; CROSS-PLATFORM VOICE CALLS</span>
          </div>
          <div className="px-2.5 py-1 rounded-lg bg-[#0b0e13] border border-white/[0.07] tabular-nums">
            <span className="text-slate-500 mr-1.5">INVITE CODE:</span>
            <span className="text-[#00ff66] font-bold">{roomCode}</span>
          </div>
          <ProjectLinks />
        </div>
      </footer>

      {/* Invite Friends Modal */}
      <InviteModal
        isOpen={isInviteOpen}
        onClose={() => setIsInviteOpen(false)}
        roomCode={roomCode}
        onSwitchRoom={handleSwitchRoom}
        onReturnToLogin={handleReturnToLogin}
      />

      {/* Connected Crew Drawer */}
      <UserDrawer
        isOpen={isUsersOpen}
        onClose={() => setIsUsersOpen(false)}
        users={users}
        currentUser={currentUser}
        isHost={isHost}
        canUpload={canUpload}
        uploadRequests={uploadRequests}
        hasPendingUploadRequest={hasPendingUploadRequest}
        onUpdateName={handleUpdateName}
        onSetUploadAccess={handleSetUploadAccess}
        onSetUserAccessTier={handleSetUserAccessTier}
        onRequestUploadAccess={handleRequestUploadAccess}
        onRespondUploadRequest={handleRespondUploadRequest}
      />

      {/* Animated Reaction Bursts -> Go Straight Into Chat on Finish */}
      <ReactionOverlay burst={reactionBurst} onBurstComplete={handleReactionBurstComplete} />
    </div>
  );
}
