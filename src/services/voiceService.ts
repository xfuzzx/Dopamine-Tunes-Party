import { VoicePeer } from '../types/index.ts';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ],
};

export interface VoiceServiceCallbacks {
  onSpeakingChange?: (isSpeaking: boolean) => void;
  onVoiceStateChange?: (state: { inVoice: boolean; isMuted: boolean; isDeafened: boolean }) => void;
  onRemoteSpeaking?: (peerId: string, isSpeaking: boolean) => void;
  onError?: (errMessage: string) => void;
}

export class VoiceService {
  private localStream: MediaStream | null = null;
  private peerConnections = new Map<string, RTCPeerConnection>();
  private remoteAudioElements = new Map<string, HTMLAudioElement>();
  private iceQueues = new Map<string, RTCIceCandidateInit[]>();
  
  private inVoice: boolean = false;
  private isMuted: boolean = false;
  private isDeafened: boolean = false;
  private isSpeaking: boolean = false;

  private vadAudioContext: AudioContext | null = null;
  private vadAnalyser: AnalyserNode | null = null;
  private vadInterval: any = null;
  private speakingSilenceCounter = 0;

  private sendSignal: (to: string, signal: any) => void;
  private sendState: (isMuted: boolean, isDeafened: boolean, isSpeaking: boolean) => void;
  private callbacks: VoiceServiceCallbacks;

  constructor(
    sendSignal: (to: string, signal: any) => void,
    sendState: (isMuted: boolean, isDeafened: boolean, isSpeaking: boolean) => void,
    callbacks: VoiceServiceCallbacks
  ) {
    this.sendSignal = sendSignal;
    this.sendState = sendState;
    this.callbacks = callbacks;
  }

  public getInVoice(): boolean {
    return this.inVoice;
  }

  public getIsMuted(): boolean {
    return this.isMuted;
  }

  public getIsDeafened(): boolean {
    return this.isDeafened;
  }

  // Join Voice Call (cross-platform compatible with iOS Safari, Android, and Desktop)
  public async join(): Promise<boolean> {
    try {
      if (this.inVoice) return true;

      // Ensure browser supports getUserMedia
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Microphone access is not supported by your browser or in non-secure context.');
      }

      // Request low-latency audio stream with acoustic echo cancellation
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      this.localStream = stream;
      this.inVoice = true;
      this.isMuted = false;
      this.isDeafened = false;

      // Start Voice Activity Detection (Speaking Indicator)
      this.startVAD(stream);

      this.callbacks.onVoiceStateChange?.({
        inVoice: true,
        isMuted: this.isMuted,
        isDeafened: this.isDeafened,
      });

      return true;
    } catch (err: any) {
      console.error('Failed to join voice call:', err);
      let errorMsg = 'Could not access microphone.';
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        errorMsg = 'Microphone permission was denied. Please allow microphone in browser settings.';
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        errorMsg = 'No microphone device found on your device.';
      }
      this.callbacks.onError?.(errorMsg);
      return false;
    }
  }

  // Leave Voice Call & clean up all audio tracks and peer connections
  public leave() {
    if (!this.inVoice) return;

    this.stopVAD();

    // Stop local tracks
    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => track.stop());
      this.localStream = null;
    }

    // Close all peer connections
    this.peerConnections.forEach((pc) => {
      try {
        pc.close();
      } catch (e) {
        // ignore
      }
    });
    this.peerConnections.clear();

    // Remove remote audio elements
    this.remoteAudioElements.forEach((audio) => {
      audio.pause();
      audio.srcObject = null;
      audio.remove();
    });
    this.remoteAudioElements.clear();
    this.iceQueues.clear();

    this.inVoice = false;
    this.isSpeaking = false;

    this.callbacks.onVoiceStateChange?.({
      inVoice: false,
      isMuted: this.isMuted,
      isDeafened: this.isDeafened,
    });
    this.callbacks.onSpeakingChange?.(false);
  }

  // Toggle Mute Local Microphone
  public toggleMute(): boolean {
    if (!this.localStream) return this.isMuted;
    const newMuted = !this.isMuted;
    this.localStream.getAudioTracks().forEach((track) => {
      track.enabled = !newMuted;
    });
    this.isMuted = newMuted;
    if (newMuted && this.isSpeaking) {
      this.isSpeaking = false;
      this.callbacks.onSpeakingChange?.(false);
    }
    this.sendState(this.isMuted, this.isDeafened, this.isSpeaking);
    this.callbacks.onVoiceStateChange?.({
      inVoice: this.inVoice,
      isMuted: this.isMuted,
      isDeafened: this.isDeafened,
    });
    return this.isMuted;
  }

  // Toggle Deafen (Mute incoming voices)
  public toggleDeafen(): boolean {
    const newDeafened = !this.isDeafened;
    this.isDeafened = newDeafened;

    // If deafened, also auto-mute microphone to prevent background noise
    if (newDeafened && !this.isMuted) {
      this.toggleMute();
    }

    this.remoteAudioElements.forEach((audio) => {
      audio.muted = newDeafened;
    });

    this.sendState(this.isMuted, this.isDeafened, this.isSpeaking);
    this.callbacks.onVoiceStateChange?.({
      inVoice: this.inVoice,
      isMuted: this.isMuted,
      isDeafened: this.isDeafened,
    });
    return this.isDeafened;
  }

  // Initiate peer connection to an existing peer
  public async connectToPeer(peerId: string) {
    if (!this.localStream || !this.inVoice) return;
    if (this.peerConnections.has(peerId)) return;

    const pc = this.createPeerConnection(peerId);

    // Create Offer
    try {
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: false,
      });
      await pc.setLocalDescription(offer);

      this.sendSignal(peerId, {
        type: 'offer',
        sdp: offer.sdp,
      });
    } catch (err) {
      console.error(`Failed to create offer for peer ${peerId}:`, err);
    }
  }

  // Remove peer connection when a peer leaves
  public removePeer(peerId: string) {
    const pc = this.peerConnections.get(peerId);
    if (pc) {
      try {
        pc.close();
      } catch (e) {
        // ignore
      }
      this.peerConnections.delete(peerId);
    }

    const audio = this.remoteAudioElements.get(peerId);
    if (audio) {
      audio.pause();
      audio.srcObject = null;
      audio.remove();
      this.remoteAudioElements.delete(peerId);
    }

    this.iceQueues.delete(peerId);
  }

  // Handle incoming signaling message (Offer, Answer, ICE Candidate)
  public async handleSignal(from: string, signal: any) {
    if (!this.inVoice || !this.localStream) return;

    let pc = this.peerConnections.get(from);
    if (!pc) {
      pc = this.createPeerConnection(from);
    }

    try {
      if (signal.type === 'offer') {
        await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: signal.sdp }));

        // Drain queued ICE candidates
        const queued = this.iceQueues.get(from) || [];
        for (const candidate of queued) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        }
        this.iceQueues.delete(from);

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        this.sendSignal(from, {
          type: 'answer',
          sdp: answer.sdp,
        });
      } else if (signal.type === 'answer') {
        if (pc.signalingState !== 'stable') {
          await pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: signal.sdp }));

          // Drain queued ICE candidates
          const queued = this.iceQueues.get(from) || [];
          for (const candidate of queued) {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
          }
          this.iceQueues.delete(from);
        }
      } else if (signal.candidate) {
        if (pc.remoteDescription && pc.remoteDescription.type) {
          await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        } else {
          // Queue candidate until remote description is set
          let queue = this.iceQueues.get(from);
          if (!queue) {
            queue = [];
            this.iceQueues.set(from, queue);
          }
          queue.push(signal.candidate);
        }
      }
    } catch (err) {
      console.warn(`Signaling error with peer ${from}:`, err);
    }
  }

  // Create RTCPeerConnection and bind audio events
  private createPeerConnection(peerId: string): RTCPeerConnection {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.peerConnections.set(peerId, pc);

    // Add local audio tracks to peer connection
    if (this.localStream) {
      this.localStream.getAudioTracks().forEach((track) => {
        pc.addTrack(track, this.localStream!);
      });
    }

    // ICE Candidate handler
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.sendSignal(peerId, {
          candidate: event.candidate.toJSON(),
        });
      }
    };

    // Remote Audio Stream Arrival (iOS Safari & Android compatible)
    pc.ontrack = (event) => {
      if (event.streams && event.streams[0]) {
        let audio = this.remoteAudioElements.get(peerId);
        if (!audio) {
          audio = document.createElement('audio');
          audio.autoplay = true;
          // Crucial for iOS Safari inline playback:
          audio.setAttribute('playsinline', 'true');
          (audio as any).playsInline = true;
          audio.muted = this.isDeafened;
          document.body.appendChild(audio);
          this.remoteAudioElements.set(peerId, audio);
        }
        audio.srcObject = event.streams[0];
        audio.play().catch((e) => {
          console.warn('Remote audio autoplay waiting for user interaction:', e);
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
        // retry or cleanup
      }
    };

    return pc;
  }

  // Voice Activity Detection (Speaking Indicator)
  private startVAD(stream: MediaStream) {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.vadAudioContext = new AudioCtx();
      const source = this.vadAudioContext.createMediaStreamSource(stream);
      this.vadAnalyser = this.vadAudioContext.createAnalyser();
      this.vadAnalyser.fftSize = 256;
      this.vadAnalyser.smoothingTimeConstant = 0.4;
      source.connect(this.vadAnalyser);

      const bufferLength = this.vadAnalyser.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);

      this.vadInterval = setInterval(() => {
        if (!this.vadAnalyser || this.isMuted) {
          if (this.isSpeaking) {
            this.isSpeaking = false;
            this.callbacks.onSpeakingChange?.(false);
            this.sendState(this.isMuted, this.isDeafened, false);
          }
          return;
        }

        this.vadAnalyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < bufferLength; i++) {
          sum += dataArray[i];
        }
        const average = sum / bufferLength;

        // Threshold for speaking
        if (average > 18) {
          this.speakingSilenceCounter = 0;
          if (!this.isSpeaking) {
            this.isSpeaking = true;
            this.callbacks.onSpeakingChange?.(true);
            this.sendState(this.isMuted, this.isDeafened, true);
          }
        } else {
          this.speakingSilenceCounter++;
          // Give 300ms hangover before turning off speaking indicator
          if (this.speakingSilenceCounter > 4 && this.isSpeaking) {
            this.isSpeaking = false;
            this.callbacks.onSpeakingChange?.(false);
            this.sendState(this.isMuted, this.isDeafened, false);
          }
        }
      }, 70);
    } catch (e) {
      console.warn('VAD initialization failed:', e);
    }
  }

  private stopVAD() {
    if (this.vadInterval) {
      clearInterval(this.vadInterval);
      this.vadInterval = null;
    }
    if (this.vadAudioContext) {
      try {
        this.vadAudioContext.close();
      } catch (e) {
        // ignore
      }
      this.vadAudioContext = null;
    }
  }
}
