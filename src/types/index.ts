export interface Track {
  id: string;
  title: string;
  artist: string;
  duration: number; // in seconds
  url: string;
  uploaderName: string;
  uploaderId?: string;
  uploadedAt: number;
  sizeBytes?: number;
  mimeType?: string;
  isDemo?: boolean;
  source?: 'upload' | 'demo' | 'youtube' | 'audius' | 'archive';
  externalId?: string;
  artworkUrl?: string;
  isQueued?: boolean;
  isPlaylistTrack?: boolean;
  playlistTitle?: string;
}

export interface PlaylistSearchResult {
  id: string;
  title: string;
  creator: string;
  trackCount?: number;
  artworkUrl?: string;
  source: 'youtube' | 'audius' | 'archive';
  browseId?: string;
}

export interface PlaybackState {
  currentTrackId: string | null;
  isPlaying: boolean;
  positionSec: number;
  lastUpdated: number; // timestamp ms (serverTimestamp)
  playbackRate: number;
  triggeredBy?: {
    userId?: string;
    name: string;
    action: 'play' | 'pause' | 'seek' | 'track_change' | 'track_end';
  };
}

export type RoomAccessTier = 'partial' | 'full';

export interface RoomUser {
  id: string;
  name: string;
  avatarColor: string;
  joinedAt: number;
  isHost?: boolean;
  canUpload?: boolean;
  accessTier?: RoomAccessTier;
  inVoice?: boolean;
  isVoiceMuted?: boolean;
  isSpeaking?: boolean;
}

export interface VoicePeer {
  id: string;
  name: string;
  avatarColor: string;
  isMuted: boolean;
  isDeafened: boolean;
  isSpeaking: boolean;
}

export interface SongSuggestion {
  id: string;
  title: string;
  artist: string;
  note?: string;
  trackId?: string; // if linked to an uploaded track
  suggestedBy: {
    id: string;
    name: string;
  };
  votes: string[]; // user IDs who upvoted
  createdAt: number;
}

export interface PreviousTrackVote {
  track: Track;
  playedAt: number;
  votes: {
    fire: string[];
    vibe: string[];
    heavy: string[];
    encore: string[];
  };
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  type: 'chat' | 'system' | 'reaction';
  reactionEmoji?: string;
  reactions?: Record<string, string[]>; // emoji -> userIds
}

export interface UploadAccessRequest {
  id: string;
  userId: string;
  userName: string;
  avatarColor: string;
  requestedAt: number;
}

export interface RoomState {
  code: string;
  name: string;
  createdAt: number;
  hostId: string;
  uploadAllowedUserIds: string[];
  uploadRequests: UploadAccessRequest[];
  users: RoomUser[];
  playback: PlaybackState;
  queue: Track[];
  suggestions: SongSuggestion[];
  messages: ChatMessage[];
  history: Track[];
  previousTrackVotes?: PreviousTrackVote | null;
  voicePeers?: VoicePeer[];
}

export type WSClientMessage =
  | { type: 'join'; roomCode: string; sessionSecret: string; user: { id: string; name: string; avatarColor: string; accessTier?: RoomAccessTier } }
  | { type: 'leave' }
  | { type: 'user:update_name'; name: string }
  | { type: 'playback:play'; positionSec: number }
  | { type: 'playback:pause'; positionSec: number }
  | { type: 'playback:seek'; positionSec: number }
  | { type: 'playback:set_track'; trackId: string }
  | { type: 'playback:play_track_now'; track: Track }
  | { type: 'playback:next'; expectedTrackId?: string; reason?: 'manual' | 'track_end' }
  | { type: 'playback:prev' }
  | { type: 'queue:add'; track: Track }
  | { type: 'queue:add_many'; tracks: Track[]; playFirst?: boolean; playlistTitle?: string }
  | { type: 'queue:remove'; trackId: string }
  | { type: 'queue:clear' }
  | { type: 'queue:reorder'; fromIndex: number; toIndex: number }
  | { type: 'host:set_user_access_tier'; targetUserId: string; accessTier: RoomAccessTier }
  | { type: 'host:set_upload_access'; targetUserId: string; allowed: boolean }
  | { type: 'upload:request_access' }
  | { type: 'host:respond_upload_request'; targetUserId: string; approved: boolean }
  | { type: 'suggestion:add'; title: string; artist: string; note?: string; trackId?: string }
  | { type: 'suggestion:vote'; suggestionId: string }
  | { type: 'suggestion:promote'; suggestionId: string }
  | { type: 'history:vote'; reaction: 'fire' | 'vibe' | 'heavy' | 'encore' }
  | { type: 'chat:send'; text: string }
  | { type: 'chat:reaction'; emoji: string }
  | { type: 'chat:react'; messageId: string; emoji: string }
  | { type: 'voice:join' }
  | { type: 'voice:leave' }
  | { type: 'voice:signal'; to: string; signal: any }
  | { type: 'voice:state'; isMuted: boolean; isDeafened: boolean; isSpeaking: boolean }
  | { type: 'ping'; clientTime: number };

export type WSServerMessage =
  | { type: 'room:init'; state: RoomState; yourId: string }
  | { type: 'room:permissions'; hostId: string; uploadAllowedUserIds: string[]; uploadRequests: UploadAccessRequest[]; users: RoomUser[]; message?: ChatMessage }
  | { type: 'user:joined'; user: RoomUser; message: ChatMessage }
  | { type: 'user:updated'; user: RoomUser; users: RoomUser[]; message?: ChatMessage }
  | { type: 'user:left'; userId: string; userName: string; message: ChatMessage; hostId?: string; users?: RoomUser[] }
  | { type: 'playback:sync'; playback: PlaybackState; message?: ChatMessage }
  | { type: 'playback:heartbeat'; positionSec: number; timestamp: number }
  | { type: 'queue:updated'; queue: Track[]; currentTrackId: string | null; message?: ChatMessage }
  | { type: 'suggestions:updated'; suggestions: SongSuggestion[]; message?: ChatMessage }
  | { type: 'history:updated'; previousTrackVotes: PreviousTrackVote | null; message?: ChatMessage }
  | { type: 'chat:new_message'; message: ChatMessage }
  | { type: 'chat:messages_updated'; messages: ChatMessage[] }
  | { type: 'chat:reaction_burst'; id: string; emoji: string; senderId: string; senderName: string; timestamp: number }
  | { type: 'voice:peers'; peers: VoicePeer[] }
  | { type: 'voice:peer_joined'; peer: VoicePeer; message?: ChatMessage }
  | { type: 'voice:peer_left'; peerId: string; peerName: string; message?: ChatMessage }
  | { type: 'voice:signal'; from: string; signal: any }
  | { type: 'voice:peer_state'; peerId: string; isMuted: boolean; isDeafened: boolean; isSpeaking: boolean }
  | { type: 'error'; message: string }
  | { type: 'pong'; clientTime: number; serverTime: number };
