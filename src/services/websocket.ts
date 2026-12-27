import { getSessionSecret } from './session.ts';
import {
  WSClientMessage,
  WSServerMessage,
  RoomState,
  RoomUser,
  Track,
  SongSuggestion,
  ChatMessage,
  PlaybackState,
  VoicePeer,
  PreviousTrackVote,
  UploadAccessRequest,
  RoomAccessTier,
} from '../types/index.ts';

export interface WSCallbacks {
  onRoomInit?: (state: RoomState, yourId: string) => void;
  onPermissionsUpdated?: (hostId: string, uploadAllowedUserIds: string[], uploadRequests: UploadAccessRequest[], users: RoomUser[], message?: ChatMessage) => void;
  onUserJoined?: (user: RoomUser, message: ChatMessage) => void;
  onUserUpdated?: (user: RoomUser, users: RoomUser[], message?: ChatMessage) => void;
  onUserLeft?: (userId: string, userName: string, message: ChatMessage) => void;
  onPlaybackSync?: (playback: PlaybackState, message?: ChatMessage) => void;
  onPlaybackHeartbeat?: (positionSec: number, timestamp: number) => void;
  onQueueUpdated?: (queue: Track[], currentTrackId: string | null, message?: ChatMessage) => void;
  onSuggestionsUpdated?: (suggestions: SongSuggestion[], message?: ChatMessage) => void;
  onHistoryUpdated?: (previousTrackVotes: PreviousTrackVote | null, message?: ChatMessage) => void;
  onChatMessage?: (message: ChatMessage) => void;
  onMessagesUpdated?: (messages: ChatMessage[]) => void;
  onReactionBurst?: (burst: { id: string; emoji: string; senderId: string; senderName: string; timestamp: number }) => void;
  onVoicePeers?: (peers: VoicePeer[]) => void;
  onVoicePeerJoined?: (peer: VoicePeer, message?: ChatMessage) => void;
  onVoicePeerLeft?: (peerId: string, peerName: string, message?: ChatMessage) => void;
  onVoiceSignal?: (from: string, signal: any) => void;
  onVoicePeerState?: (peerId: string, isMuted: boolean, isDeafened: boolean, isSpeaking: boolean) => void;
  onPong?: (clientTime: number, serverTime: number) => void;
  onError?: (message: string) => void;
  onConnectionChange?: (connected: boolean) => void;
}

export class WebSocketService {
  private ws: WebSocket | null = null;
  private roomCode: string = '';
  private user: { id: string; name: string; avatarColor: string; accessTier?: RoomAccessTier } = {
    id: '',
    name: '',
    avatarColor: '#00ff66',
    accessTier: 'partial',
  };
  private callbacks: WSCallbacks = {};
  private reconnectTimer: any = null;
  private pingInterval: any = null;
  private isExplicitlyClosed = false;

  constructor(callbacks: WSCallbacks) {
    this.callbacks = callbacks;
  }

  public setCallbacks(callbacks: WSCallbacks) {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  public updateUser(user: { id: string; name: string; avatarColor: string; accessTier?: RoomAccessTier }) {
    this.user = user;
  }

  public connect(roomCode: string, user: { id: string; name: string; avatarColor: string; accessTier?: RoomAccessTier }) {
    this.isExplicitlyClosed = false;
    this.roomCode = roomCode.toUpperCase();
    this.user = user;

    if (this.ws) {
      try {
        this.ws.close();
      } catch (e) {
        // ignore
      }
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;

    try {
      this.ws = new WebSocket(wsUrl);

      this.ws.onopen = () => {
        this.callbacks.onConnectionChange?.(true);
        this.send({
          type: 'join',
          roomCode: this.roomCode,
          sessionSecret: getSessionSecret(),
          user: this.user,
        });

        // High-precision NTP ping heartbeat every 5 seconds
        this.sendPing();
        clearInterval(this.pingInterval);
        this.pingInterval = setInterval(() => {
          this.sendPing();
        }, 5000);
      };

      this.ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as WSServerMessage;
          this.handleServerMessage(msg);
        } catch (err) {
          console.error('Failed to parse WS server message', err);
        }
      };

      const connection = this.ws;
      this.ws.onclose = (event) => {
        if (this.ws !== connection) return;
        this.callbacks.onConnectionChange?.(false);
        clearInterval(this.pingInterval);
        if (event.code === 4001) {
          this.isExplicitlyClosed = true;
          this.callbacks.onError?.('This party session was opened in another tab.');
          return;
        }
        if (event.code === 1008) {
          this.isExplicitlyClosed = true;
          this.callbacks.onError?.('Unable to verify this session. Clear the saved party identity and rejoin.');
          return;
        }
        if (!this.isExplicitlyClosed) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => {
            this.connect(this.roomCode, this.user);
          }, 2000);
        }
      };

      this.ws.onerror = (err) => {
        console.warn('WebSocket encountered error:', err);
      };
    } catch (err) {
      console.error('Failed to create WebSocket:', err);
      this.callbacks.onConnectionChange?.(false);
    }
  }

  public sendPing() {
    this.send({
      type: 'ping',
      clientTime: Date.now(),
    });
  }

  public setUserAccessTier(targetUserId: string, accessTier: RoomAccessTier) {
    this.send({
      type: 'host:set_user_access_tier',
      targetUserId,
      accessTier,
    });
  }

  public disconnect() {
    this.isExplicitlyClosed = true;
    clearInterval(this.pingInterval);
    clearTimeout(this.reconnectTimer);
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  public send(msg: WSClientMessage) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private handleServerMessage(msg: WSServerMessage) {
    switch (msg.type) {
      case 'room:init':
        this.callbacks.onRoomInit?.(msg.state, msg.yourId);
        break;
      case 'room:permissions':
        this.callbacks.onPermissionsUpdated?.(msg.hostId, msg.uploadAllowedUserIds, msg.uploadRequests || [], msg.users, msg.message);
        break;
      case 'user:joined':
        this.callbacks.onUserJoined?.(msg.user, msg.message);
        break;
      case 'user:updated':
        this.callbacks.onUserUpdated?.(msg.user, msg.users, msg.message);
        break;
      case 'user:left':
        this.callbacks.onUserLeft?.(msg.userId, msg.userName, msg.message);
        break;
      case 'playback:sync':
        this.callbacks.onPlaybackSync?.(msg.playback, msg.message);
        break;
      case 'playback:heartbeat':
        this.callbacks.onPlaybackHeartbeat?.(msg.positionSec, msg.timestamp);
        break;
      case 'queue:updated':
        this.callbacks.onQueueUpdated?.(msg.queue, msg.currentTrackId, msg.message);
        break;
      case 'suggestions:updated':
        this.callbacks.onSuggestionsUpdated?.(msg.suggestions, msg.message);
        break;
      case 'history:updated':
        this.callbacks.onHistoryUpdated?.(msg.previousTrackVotes, msg.message);
        break;
      case 'chat:new_message':
        this.callbacks.onChatMessage?.(msg.message);
        break;
      case 'chat:messages_updated':
        this.callbacks.onMessagesUpdated?.(msg.messages);
        break;
      case 'chat:reaction_burst':
        this.callbacks.onReactionBurst?.({
          id: msg.id,
          emoji: msg.emoji,
          senderId: msg.senderId,
          senderName: msg.senderName,
          timestamp: msg.timestamp,
        });
        break;
      case 'voice:peers':
        this.callbacks.onVoicePeers?.(msg.peers);
        break;
      case 'voice:peer_joined':
        this.callbacks.onVoicePeerJoined?.(msg.peer, msg.message);
        break;
      case 'voice:peer_left':
        this.callbacks.onVoicePeerLeft?.(msg.peerId, msg.peerName, msg.message);
        break;
      case 'voice:signal':
        this.callbacks.onVoiceSignal?.(msg.from, msg.signal);
        break;
      case 'voice:peer_state':
        this.callbacks.onVoicePeerState?.(msg.peerId, msg.isMuted, msg.isDeafened, msg.isSpeaking);
        break;
      case 'error':
        this.callbacks.onError?.(msg.message);
        break;
      case 'pong':
        this.callbacks.onPong?.(msg.clientTime, msg.serverTime);
        break;
    }
  }
}
