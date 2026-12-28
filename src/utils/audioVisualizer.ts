export class VisualizerEngine {
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaElementAudioSourceNode | null = null;
  private gainNode: GainNode | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private animationId: number | null = null;
  private isConnected = false;
  private currentVolume = 0.85;
  private nativeVolumeSupported = true;
  private mode: 'wave' | 'spectrum' | 'psychedelic' | 'radial' = 'wave';
  private externalPlaying = false;
  private externalSource = false;
  private analysisEnabled = true;
  private graphPending: Promise<void> | null = null;
  private peaks: number[] = new Array(64).fill(0);
  private peakHoldFrames: number[] = new Array(64).fill(0);
  private onPlayingTapBound: (() => void) | null = null;
  private onUserGestureBound: (() => void) | null = null;
  private currentTime = 0;

  constructor() {
    this.nativeVolumeSupported = VisualizerEngine.checkNativeVolumeWritable();
    this.currentVolume = this.nativeVolumeSupported ? 0.85 : 1.0;
  }

  public static checkNativeVolumeWritable(): boolean {
    try {
      const probe = document.createElement('audio');
      probe.volume = 0.5;
      return Math.abs(probe.volume - 0.5) < 0.02;
    } catch {
      return true;
    }
  }

  public isNativeVolumeSupported(): boolean {
    return this.nativeVolumeSupported;
  }

  private async ensureAudioGraph() {
    if (this.isConnected || !this.audioEl || !this.analysisEnabled || this.externalSource) return;
    if (this.graphPending) return this.graphPending;
    const audio = this.audioEl;
    this.graphPending = (async () => {
    try {
      if (!this.audioContext) {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        this.audioContext = new AudioContextClass();
      }
      if (this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
      }
      // Creating a media source redirects audio into the context. Keep native
      // playback intact until the context is actually running.
      if (this.audioContext.state !== 'running' || this.audioEl !== audio || this.externalSource) return;

      this.gainNode = this.audioContext.createGain();
      this.gainNode.gain.value = this.currentVolume;

      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.82;

      this.source = this.audioContext.createMediaElementSource(audio);
      this.source.connect(this.gainNode);
      this.gainNode.connect(this.analyser);
      this.analyser.connect(this.audioContext.destination);

      this.isConnected = true;
    } catch (e) {
      console.warn('Web Audio single AudioContext / AnalyserNode graph setup error:', e);
    }
    })().finally(() => { this.graphPending = null; });
    return this.graphPending;
  }

  public init(audioEl: HTMLAudioElement, canvasEl: HTMLCanvasElement, analysisEnabled = true) {
    this.audioEl = audioEl;
    this.analysisEnabled = analysisEnabled;
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');

    const tryTapStream = () => {
      void this.ensureAudioGraph();
    };

    if (this.onPlayingTapBound) {
      audioEl.removeEventListener('playing', this.onPlayingTapBound);
    }
    this.onPlayingTapBound = tryTapStream;
    audioEl.addEventListener('playing', tryTapStream);

    const resumeAudio = () => {
      if (this.audioContext && this.audioContext.state === 'suspended') {
        this.audioContext.resume().catch(() => {});
      }
      if (!this.isConnected && this.audioEl) {
        tryTapStream();
      }
    };

    this.onUserGestureBound = resumeAudio;
    window.addEventListener('click', resumeAudio, { passive: true });
    window.addEventListener('pointerdown', resumeAudio, { passive: true });
    window.addEventListener('keydown', resumeAudio);
    window.addEventListener('touchstart', resumeAudio, { passive: true });
    window.addEventListener('touchend', resumeAudio, { passive: true });

    this.startRender();
  }

  public setVolume(volume: number) {
    const clamped = Math.max(0, Math.min(1, volume));
    this.currentVolume = clamped;

    if (this.audioEl) {
      this.audioEl.muted = clamped <= 0.001;
      if (this.nativeVolumeSupported && !this.isConnected) {
        this.audioEl.volume = clamped;
      }
    }

    if (this.gainNode && this.audioContext) {
      if (this.audioContext.state === 'suspended') {
        this.audioContext.resume().catch(() => {});
      }
      try {
        this.gainNode.gain.setTargetAtTime(clamped, this.audioContext.currentTime, 0.015);
      } catch {
        this.gainNode.gain.value = clamped;
      }
    }
  }

  public setMode(mode: 'wave' | 'spectrum' | 'psychedelic' | 'radial') {
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
    this.mode = mode;
    this.startRender();
  }

  public setExternalPlaying(playing: boolean) {
    this.externalPlaying = playing;
  }

  public setExternalSource(external: boolean) {
    this.externalSource = external;
  }

  public setCurrentTime(time: number) {
    this.currentTime = time;
  }

  public getMode(): 'wave' | 'spectrum' | 'psychedelic' | 'radial' {
    return this.mode;
  }

  public startRender() {
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }

    const render = () => {
      this.animationId = requestAnimationFrame(render);
      if (!this.canvas || !this.ctx) return;

      const width = this.canvas.width;
      const height = this.canvas.height;
      const ctx = this.ctx;
      const isElPlaying = Boolean((this.audioEl && !this.audioEl.paused && !this.audioEl.ended) || this.externalPlaying);
      const analyser = this.externalSource ? null : this.analyser;
      const animationTime = performance.now() * 0.006;
      // Embedded players do not expose PCM. Animate their visualizer using
      // playback state and time, without presenting it as measured audio.
      const animatedBin = (i: number) => isElPlaying
        ? Math.max(0, Math.min(255, 115 + 65 * Math.sin(i * 0.37 + animationTime * 2)
          + 45 * Math.sin(i * 0.13 - animationTime * 1.4)))
        : 0;

      // Dark gritty clear with motion trail
      ctx.fillStyle = 'rgba(6, 7, 9, 0.45)';
      ctx.fillRect(0, 0, width, height);

      // 1. WAVEFORM MODE (Default)
      if (this.mode === 'wave') {
        // Grid background
        ctx.strokeStyle = 'rgba(0, 255, 102, 0.04)';
        ctx.lineWidth = 1;
        const gridSize = 24;
        for (let y = 0; y < height; y += gridSize) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
          ctx.stroke();
        }
        for (let x = 0; x < width; x += gridSize) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, height);
          ctx.stroke();
        }

        ctx.strokeStyle = 'rgba(0, 255, 102, 0.12)';
        ctx.beginPath();
        ctx.moveTo(0, height / 2);
        ctx.lineTo(width, height / 2);
        ctx.stroke();

        const baseTime = this.currentTime > 0 ? this.currentTime * 6 : Date.now() * 0.008;

        if (!analyser) {
          const amp = isElPlaying ? 0.38 : 0.08;
          const beat = isElPlaying ? (0.75 + 0.25 * Math.sin(baseTime * 3)) : 1.0;
          ctx.beginPath();
          for (let x = 0; x < width; x += 3) {
            const normX = x / width;
            const wave =
              Math.sin(normX * 14 + baseTime) * (height * amp * 0.6 * beat) +
              Math.sin(normX * 28 - baseTime * 1.5) * (height * amp * 0.3);
            const y = height / 2 + wave;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = '#00ff66';
          ctx.shadowColor = '#00ff66';
          ctx.shadowBlur = 12;
          ctx.stroke();
          ctx.shadowBlur = 0;
          return;
        }

        const bufferLength = analyser.fftSize;
        const dataArray = new Uint8Array(bufferLength);
        analyser.getByteTimeDomainData(dataArray);

        ctx.beginPath();
        const sliceWidth = (width * 1.0) / bufferLength;
        let x = 0;

        for (let i = 0; i < bufferLength; i++) {
          const v = (dataArray[i] - 128) / 128.0;
          const y = height / 2 + v * (height * 0.45);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
          x += sliceWidth;
        }

        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(0, 255, 102, 0.3)';
        ctx.shadowColor = '#00ff66';
        ctx.shadowBlur = 18;
        ctx.stroke();

        ctx.lineWidth = 2.2;
        ctx.strokeStyle = '#00ff66';
        ctx.shadowColor = '#b3ffcc';
        ctx.shadowBlur = 8;
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
      // 2. SPECTRUM MODE (FFT Frequency Bars)
      else if (this.mode === 'spectrum') {
        const barCount = 56;
        const barWidth = Math.floor(width / barCount) - 2;

        if (!analyser) {
          for (let i = 0; i < barCount; i++) {
            const h = Math.max(4, animatedBin(i) / 255 * (height - 12));
            const x = i * (barWidth + 2);
            ctx.fillStyle = 'rgba(0, 255, 102, 0.5)';
            ctx.fillRect(x, height - h, barWidth, h);
          }
          return;
        }

        const bufferLength = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);
        analyser.getByteFrequencyData(dataArray);

        for (let i = 0; i < barCount; i++) {
          const idx = Math.floor((i / barCount) * (bufferLength * 0.8));
          const val = dataArray[idx] || 0;
          const barHeight = Math.max(4, (val / 255) * (height - 12));
          const x = i * (barWidth + 2);
          const y = height - barHeight;

          if (barHeight >= this.peaks[i]) {
            this.peaks[i] = barHeight;
            this.peakHoldFrames[i] = 12;
          } else if (this.peakHoldFrames[i] > 0) {
            this.peakHoldFrames[i]--;
          } else {
            this.peaks[i] = Math.max(0, this.peaks[i] - 2);
          }

          const grad = ctx.createLinearGradient(0, height, 0, y);
          grad.addColorStop(0, '#003311');
          grad.addColorStop(0.6, '#00b344');
          grad.addColorStop(1, '#00ff66');

          ctx.fillStyle = grad;
          ctx.fillRect(x, y, barWidth, barHeight);

          if (this.peaks[i] > 6) {
            ctx.fillStyle = '#ffffff';
            ctx.shadowColor = '#00ff66';
            ctx.shadowBlur = 10;
            ctx.fillRect(x, Math.max(0, height - this.peaks[i] - 3), barWidth, 2);
            ctx.shadowBlur = 0;
          }
        }
      }
      // 3. PSYCHEDELIC MODE (Bass-reactive color-shifting geometry)
      else if (this.mode === 'psychedelic') {
        const time = Date.now() * 0.003;
        let bass = 50;
        if (analyser) {
          const freqData = new Uint8Array(analyser.frequencyBinCount);
          analyser.getByteFrequencyData(freqData);
          let sum = 0;
          for (let i = 0; i < 10; i++) sum += freqData[i];
          bass = sum / 10;
        } else bass = animatedBin(2);

        const cx = width / 2;
        const cy = height / 2;
        const radius = Math.min(width, height) * 0.28 + (bass * 0.35);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(time * 0.5);

        const petals = 8;
        for (let i = 0; i < petals; i++) {
          ctx.rotate((Math.PI * 2) / petals);
          ctx.beginPath();
          const hue = (Date.now() * 0.05 + i * 45) % 360;
          ctx.strokeStyle = `hsl(${hue}, 100%, 65%)`;
          ctx.lineWidth = 2.5;
          ctx.shadowColor = `hsl(${hue}, 100%, 50%)`;
          ctx.shadowBlur = 15;
          ctx.ellipse(0, radius * 0.5, radius * 0.35, radius * 0.75, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
        ctx.shadowBlur = 0;
      }
      // 4. RADIAL MODE (Circular frequency ring)
      else if (this.mode === 'radial') {
        const cx = width / 2;
        const cy = height / 2;
        const innerRadius = Math.min(width, height) * 0.22;

        const bufferLength = analyser?.frequencyBinCount ?? 64;
        const dataArray = new Uint8Array(bufferLength);
        if (analyser) analyser.getByteFrequencyData(dataArray);
        else for (let i = 0; i < bufferLength; i++) dataArray[i] = animatedBin(i);

        const bins = 64;
        const angleStep = (Math.PI * 2) / bins;

        ctx.save();
        ctx.translate(cx, cy);

        for (let i = 0; i < bins; i++) {
          const val = dataArray[Math.floor((i / bins) * (bufferLength * 0.75))] || 0;
          const barLen = (val / 255) * (Math.min(width, height) * 0.26);
          const angle = i * angleStep;

          const x1 = Math.cos(angle) * innerRadius;
          const y1 = Math.sin(angle) * innerRadius;
          const x2 = Math.cos(angle) * (innerRadius + barLen);
          const y2 = Math.sin(angle) * (innerRadius + barLen);

          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#00ff66';
          ctx.shadowColor = '#00ff66';
          ctx.shadowBlur = 10;
          ctx.stroke();
        }

        // Center pulsing core
        ctx.beginPath();
        const coreRadius = innerRadius * (0.8 + 0.2 * Math.sin(Date.now() * 0.01));
        ctx.arc(0, 0, coreRadius, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 255, 102, 0.15)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#00ff66';
        ctx.stroke();

        ctx.restore();
        ctx.shadowBlur = 0;
      }
    };

    render();
  }

  public stop() {
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
    if (this.audioEl && this.onPlayingTapBound) {
      this.audioEl.removeEventListener('playing', this.onPlayingTapBound);
    }
    if (this.onUserGestureBound) {
      window.removeEventListener('click', this.onUserGestureBound);
      window.removeEventListener('pointerdown', this.onUserGestureBound);
      window.removeEventListener('keydown', this.onUserGestureBound);
      window.removeEventListener('touchstart', this.onUserGestureBound);
      window.removeEventListener('touchend', this.onUserGestureBound);
    }
    this.source?.disconnect();
    this.gainNode?.disconnect();
    this.analyser?.disconnect();
    void this.audioContext?.close().catch(() => {});
    this.source = null;
    this.gainNode = null;
    this.analyser = null;
    this.audioContext = null;
    this.isConnected = false;
    this.graphPending = null;
  }

  public async unlockContext(): Promise<void> {
    await this.ensureAudioGraph();
  }
}
