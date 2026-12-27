import express from 'express';
import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import multer from 'multer';
import { Readable } from 'stream';
import { randomUUID } from 'crypto';
import { spawn } from 'child_process';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import { RoomState, Track, SongSuggestion, ChatMessage, WSClientMessage, WSServerMessage, VoicePeer, PlaylistSearchResult, RoomUser } from './src/types/index.ts';

const roomVoicePeers = new Map<string, Map<string, VoicePeer>>();
const hostDisconnectTimers = new Map<string, NodeJS.Timeout>();
const roomUploadRevokedMap = new Map<string, Set<string>>();
// Credentials stay private to the server and are never included in room state.
const roomSessions = new Map<string, Map<string, string>>();

function getUploadRevokedSet(roomCode: string): Set<string> {
  const key = roomCode.toUpperCase();
  let set = roomUploadRevokedMap.get(key);
  if (!set) {
    set = new Set<string>();
    roomUploadRevokedMap.set(key, set);
  }
  return set;
}

function isUserHost(room: RoomState, userId?: string | null): boolean {
  return Boolean(userId && room.hostId === userId);
}

function canUserControlPlayback(room: RoomState, userId?: string | null): boolean {
  if (!userId) return false;
  if (room.hostId === userId) return true;
  const user = room.users.find(u => u.id === userId);
  return user?.accessTier === 'full';
}

function canUserManageQueue(room: RoomState, userId?: string | null): boolean {
  return canUserControlPlayback(room, userId);
}

function canUserUpload(room: RoomState, userId?: string | null): boolean {
  if (!userId) return false;
  if (room.hostId === userId) return true;
  if (getUploadRevokedSet(room.code).has(userId)) return false;
  const user = room.users.find(u => u.id === userId);
  if (user) {
    return user.accessTier === 'partial' || user.accessTier === 'full' || Boolean(user.isHost) || Boolean(user.canUpload);
  }
  return room.uploadAllowedUserIds.includes(userId);
}

function syncRoomUserPermissions(room: RoomState) {
  const revokedSet = getUploadRevokedSet(room.code);
  room.users = room.users.map((u) => {
    const isHost = u.id === room.hostId;
    const accessTier = isHost ? 'full' : (u.accessTier || 'partial');
    const canUpload = isHost ? true : !revokedSet.has(u.id);
    return {
      ...u,
      isHost,
      accessTier,
      canUpload,
    };
  });
}

function isPlaylistTrack(track?: Track | null): boolean {
  if (!track) return false;
  if (track.isQueued) return false;
  return true;
}

function findNextPlaylistTrack(queue: Track[], currentTrackId: string | null): Track | null {
  if (queue.length === 0) return null;
  const currentIndex = queue.findIndex(t => t.id === currentTrackId);

  for (let offset = 1; offset < queue.length; offset++) {
    const idx = (currentIndex + offset) % queue.length;
    const candidate = queue[idx];
    if (candidate.id !== currentTrackId && isPlaylistTrack(candidate)) {
      return candidate;
    }
  }

  const anyPlaylist = queue.find(t => isPlaylistTrack(t));
  if (anyPlaylist && anyPlaylist.id !== currentTrackId) {
    return anyPlaylist;
  }

  const fallbackIndex = (currentIndex + 1 + queue.length) % queue.length;
  return queue[fallbackIndex] || queue[0] || null;
}

function findPrevPlaylistTrack(queue: Track[], currentTrackId: string | null): Track | null {
  if (queue.length === 0) return null;
  const currentIndex = queue.findIndex(t => t.id === currentTrackId);

  for (let offset = 1; offset < queue.length; offset++) {
    const idx = (currentIndex - offset + queue.length) % queue.length;
    const candidate = queue[idx];
    if (candidate.id !== currentTrackId && isPlaylistTrack(candidate)) {
      return candidate;
    }
  }

  const anyPlaylist = queue.find(t => isPlaylistTrack(t));
  if (anyPlaylist && anyPlaylist.id !== currentTrackId) {
    return anyPlaylist;
  }

  const fallbackIndex = (currentIndex - 1 + queue.length) % queue.length;
  return queue[fallbackIndex] || queue[0] || null;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json());
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

// Audio upload directories
const UPLOADS_DIR = process.env.UPLOADS_DIR ? path.resolve(process.env.UPLOADS_DIR) : path.resolve(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Multer storage configuration
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `track-${randomUUID()}${ext}`);
  },
});

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024; // 500MB per song
// Opus at 160 kbps VBR keeps stereo music at a high listening quality.
// Existing lossy files are served unchanged to avoid generation loss.
const opusOptions = ['-vn', '-ac', '2', '-ar', '48000', '-c:a', 'libopus',
  '-b:a', '160k', '-vbr', 'on', '-compression_level', '10', '-f', 'opus'];
let activeEncodes = 0;

function encodeOpus(input: string | Buffer, outputPath?: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const format = Buffer.isBuffer(input) ? 'wav' : path.extname(input).slice(1).toLowerCase();
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
      '-protocol_whitelist', 'file,pipe', '-f', format,
      '-i', typeof input === 'string' ? input : 'pipe:0', ...opusOptions, outputPath || 'pipe:1'];
    const child = spawn(process.env.FFMPEG_PATH || ffmpeg.path, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const chunks: Buffer[] = [];
    let size = 0;
    const timeout = setTimeout(() => child.kill(), 180_000);
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > 8 * 1024 * 1024) child.kill();
      else chunks.push(chunk);
    });
    // Drain stderr and tolerate a closed input pipe if decoding fails.
    child.stderr.resume();
    child.stdin.on('error', () => {});
    child.on('error', err => { clearTimeout(timeout); reject(err); });
    child.on('close', code => {
      clearTimeout(timeout);
      if (code === 0 && size <= 8 * 1024 * 1024) resolve(Buffer.concat(chunks));
      else reject(new Error('Audio encoding failed'));
    });
    child.stdin.end(Buffer.isBuffer(input) ? input : undefined);
  });
}
const audioMimeTypes: Record<string, string> = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
  '.opus': 'audio/ogg', '.wma': 'audio/x-ms-wma', '.aiff': 'audio/aiff',
};

const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    // Allow audio mime types or common audio file extensions (supports mobile file folder MIME quirks)
    if (/\.(mp3|wav|ogg|flac|m4a|aac|opus|wma|aiff)$/i.test(file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error('Only audio files (MP3, WAV, FLAC, OGG, M4A, AAC, OPUS) are allowed!'));
    }
  },
});

// Helper: Generate simple, high-energy synthetic PCM WAV buffers for built-in demo tracks
function generateSynthWav(durationSec: number, bpm: number, style: 'cyber' | 'acid' | 'darkwave'): Buffer {
  const sampleRate = 44100;
  const numChannels = 1;
  const bitsPerSample = 16;
  const totalSamples = Math.floor(sampleRate * durationSec);
  const dataSize = totalSamples * numChannels * (bitsPerSample / 8);
  const buffer = Buffer.alloc(44 + dataSize);

  // WAV Header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // subchunk1size (16 for PCM)
  buffer.writeUInt16LE(1, 20); // audioFormat 1 (PCM)
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * (bitsPerSample / 8), 28); // byteRate
  buffer.writeUInt16LE(numChannels * (bitsPerSample / 8), 32); // blockAlign
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  // Synthesize musical audio
  const beatSec = 60 / bpm;
  let offset = 44;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const beatPos = (t % beatSec) / beatSec;
    const barPos = (t % (beatSec * 4)) / (beatSec * 4);
    const measureIndex = Math.floor(t / beatSec);

    let sample = 0;

    // Kick drum on every beat
    const kickEnv = Math.max(0, 1 - beatPos * 4);
    const kickFreq = 150 * Math.max(0.1, 1 - beatPos * 3);
    const kick = Math.sin(2 * Math.PI * kickFreq * t) * kickEnv * 0.45;

    // Hi-hat on offbeats
    const hatEnv = Math.max(0, 1 - ((beatPos + 0.5) % 1) * 8);
    const hat = (Math.random() * 2 - 1) * hatEnv * 0.15;

    if (style === 'cyber') {
      // 80s Cyberpunk Bass arpeggio
      const notes = [55, 65.41, 73.42, 82.41, 55, 73.42, 98.0, 110.0]; // A1, C2, D2, E2...
      const note = notes[Math.floor(t * 8) % notes.length];
      const bassEnv = Math.max(0, 1 - (t * 8 % 1) * 1.5);
      const saw = ((2 * (t * note % 1)) - 1) * bassEnv * 0.3;

      // Lead melodic pulse
      const leadNotes = [220, 261.63, 329.63, 392, 440, 523.25];
      const leadNote = leadNotes[Math.floor(t * 4 + barPos * 2) % leadNotes.length];
      const lead = Math.sin(2 * Math.PI * leadNote * t) * 0.15 * (1 + Math.sin(2 * Math.PI * 4 * t) * 0.2);

      sample = kick + hat + saw + lead;
    } else if (style === 'acid') {
      // Acid 303 Resonance pattern
      const acidNotes = [65.4, 65.4, 130.8, 77.78, 65.4, 98.0, 116.54, 87.31];
      const note = acidNotes[Math.floor(t * 8) % acidNotes.length];
      const cutoff = 400 + 1200 * (1 - (t * 8 % 1));
      const rawSaw = ((2 * (t * note % 1)) - 1);
      // Resonance resonance buzz
      const res = Math.sin(2 * Math.PI * cutoff * (t * 8 % 1) * 0.005) * 0.2;
      const acidBass = (rawSaw + res) * Math.max(0, 1 - (t * 8 % 1) * 1.2) * 0.35;

      sample = kick + hat + acidBass;
    } else {
      // Darkwave Syndicate
      const darkNotes = [58.27, 58.27, 87.31, 65.41, 77.78];
      const note = darkNotes[Math.floor(t * 4) % darkNotes.length];
      const bass = Math.sin(2 * Math.PI * note * t) * 0.4;
      const noiseSnare = (measureIndex % 2 === 1 && beatPos < 0.25) ? (Math.random() * 2 - 1) * (1 - beatPos * 4) * 0.25 : 0;
      const pad = Math.sin(2 * Math.PI * 174.61 * t) * 0.1 + Math.sin(2 * Math.PI * 261.63 * t) * 0.08;

      sample = kick + hat + bass + noiseSnare + pad;
    }

    // Soft clip limiter
    const clamped = Math.max(-1, Math.min(1, sample));
    const intSample = Math.floor(clamped * 32767);
    buffer.writeInt16LE(intSample, offset);
    offset += 2;
  }

  return buffer;
}

// Generate demo tracks on startup and save to uploads/
const demoTracksList: Track[] = [
  {
    id: 'demo-1-neon-overdrive',
    title: 'Neon Overdrive (128 BPM)',
    artist: 'Cyber Syndicate',
    duration: 32,
    url: '/api/audio/demo-1-neon-overdrive',
    uploaderName: 'NEONSYNC_HQ',
    uploadedAt: Date.now(),
    isDemo: true,
    isPlaylistTrack: true,
    isQueued: false,
  },
  {
    id: 'demo-2-acid-underground',
    title: 'Acid Underground 303 (135 BPM)',
    artist: 'Resonance 01',
    duration: 30,
    url: '/api/audio/demo-2-acid-underground',
    uploaderName: 'NEONSYNC_HQ',
    uploadedAt: Date.now(),
    isDemo: true,
    isPlaylistTrack: true,
    isQueued: false,
  },
  {
    id: 'demo-3-darkwave-district',
    title: 'Darkwave District (115 BPM)',
    artist: 'Hex Protocol',
    duration: 34,
    url: '/api/audio/demo-3-darkwave-district',
    uploaderName: 'NEONSYNC_HQ',
    uploadedAt: Date.now(),
    isDemo: true,
    isPlaylistTrack: true,
    isQueued: false,
  },
];

const demoTrackFiles: Record<string, Buffer> = {
  'demo-1-neon-overdrive': generateSynthWav(32, 128, 'cyber'),
  'demo-2-acid-underground': generateSynthWav(30, 135, 'acid'),
  'demo-3-darkwave-district': generateSynthWav(34, 115, 'darkwave'),
};
const demoOpusCache = new Map<string, Promise<{ buffer: Buffer; mime: string }>>();

function getDemoAudio(id: string): Promise<{ buffer: Buffer; mime: string }> {
  let audio = demoOpusCache.get(id);
  if (!audio) {
    audio = encodeOpus(demoTrackFiles[id])
      .then(buffer => ({ buffer, mime: 'audio/ogg' }))
      .catch(() => {
        console.warn('Demo audio compression unavailable; serving WAV.');
        return { buffer: demoTrackFiles[id], mime: 'audio/wav' };
      });
    demoOpusCache.set(id, audio);
  }
  return audio;
}

// In-Memory Track registry for uploaded tracks metadata
const uploadedTracksMeta = new Map<string, Track>();

// Prepopulate with demo tracks
demoTracksList.forEach(t => uploadedTracksMeta.set(t.id, t));

// Rooms State
const rooms = new Map<string, RoomState>();

function getOrCreateRoom(code: string, hostName = 'Host DJ'): RoomState {
  const normalizedCode = code.trim().toUpperCase();
  let room = rooms.get(normalizedCode);
  if (!room) {
    let hash = 0;
    for (let i = 0; i < normalizedCode.length; i++) {
      hash = (hash * 31 + normalizedCode.charCodeAt(i)) >>> 0;
    }
    const defaultTrack: Track = {
      ...demoTracksList[hash % demoTracksList.length],
      isPlaylistTrack: true,
      isQueued: false,
    };

    room = {
      code: normalizedCode,
      name: `SESSION [${normalizedCode}]`,
      createdAt: Date.now(),
      hostId: 'system',
      uploadAllowedUserIds: [],
      uploadRequests: [],
      users: [],
      playback: {
        currentTrackId: defaultTrack.id,
        isPlaying: false,
        positionSec: 0,
        lastUpdated: Date.now(),
        playbackRate: 1.0,
      },
      queue: [defaultTrack],
      suggestions: [
        {
          id: 'sug-1',
          title: 'Electric Dystopia',
          artist: 'Subverter',
          note: 'Heavy drop at 0:45, perfect for the room vibe',
          suggestedBy: { id: 'bot-1', name: 'CyberResident' },
          votes: ['bot-1', 'bot-2'],
          createdAt: Date.now() - 360000,
        },
        {
          id: 'sug-2',
          title: 'Vektor Pulse',
          artist: 'Kavinsky Clone',
          note: 'Great 80s analog synth arps',
          suggestedBy: { id: 'bot-2', name: 'BassGlitcher' },
          votes: ['bot-2'],
          createdAt: Date.now() - 120000,
        },
      ],
      messages: [
        {
          id: 'msg-init',
          senderId: 'system',
          senderName: 'SYSTEM',
          text: `Room ${normalizedCode} initialized with default track "${defaultTrack.title}".`,
          timestamp: Date.now(),
          type: 'system',
        },
      ],
      history: [],
      previousTrackVotes: null,
    };
    rooms.set(normalizedCode, room);
  }
  return room;
}

// Pre-create standard default room
getOrCreateRoom('NEON-808');

// ================= API ENDPOINTS =================

// Audio Streaming Endpoint with full HTTP Range request support
app.get('/api/audio/:id', async (req, res) => {
  const trackId = req.params.id;
  if (!/^[a-zA-Z0-9._-]+$/.test(trackId) || trackId === '.' || trackId === '..') {
    res.status(400).json({ error: 'Invalid audio ID' });
    return;
  }

  // 1. Check if it's a demo track buffer
  if (Object.hasOwn(demoTrackFiles, trackId)) {
    const { buffer, mime } = await getDemoAudio(trackId);
    const totalSize = buffer.length;
    const range = req.headers.range;

    if (range) {
      const bounds = parseByteRange(range, totalSize);
      if (!bounds) {
        res.status(416).set('Content-Range', `bytes */${totalSize}`).end();
        return;
      }
      const { start, end } = bounds;
      const chunkSize = end - start + 1;

      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': mime,
      });
      res.end(buffer.subarray(start, end + 1));
      return;
    }

    res.writeHead(200, {
      'Content-Length': totalSize,
      'Content-Type': mime,
      'Accept-Ranges': 'bytes',
    });
    res.end(buffer);
    return;
  }

  // 2. Check if it's an uploaded file on disk
  const trackMeta = uploadedTracksMeta.get(trackId);
  const filePath = path.join(UPLOADS_DIR, trackId);

  if (!fs.existsSync(filePath)) {
    // If not direct filename match, look for filename starting with trackId
    const files = fs.readdirSync(UPLOADS_DIR);
    const matched = files.find(f => f.startsWith(trackId) || f === trackId);
    if (!matched) {
      res.status(404).json({ error: 'Audio track not found' });
      return;
    }
    serveFileWithRanges(path.join(UPLOADS_DIR, matched), audioMimeTypes[path.extname(matched).toLowerCase()] || 'audio/mpeg', req, res);
    return;
  }

  serveFileWithRanges(filePath, audioMimeTypes[path.extname(trackId).toLowerCase()] || 'audio/mpeg', req, res);
});

function parseByteRange(range: string, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2]) || size <= 0) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && start <= end && start < size
    ? { start, end } : null;
}

function serveFileWithRanges(filePath: string, contentType: string, req: express.Request, res: express.Response) {
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const bounds = parseByteRange(range, fileSize);
    if (!bounds) {
      res.status(416).set('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const { start, end } = bounds;
    const chunkSize = end - start + 1;

    const fileStream = fs.createReadStream(filePath, { start, end });
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
    });
    fileStream.pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
    });
    fs.createReadStream(filePath).pipe(res);
  }
}

// Upload Audio Route (supports up to 500MB per song)
app.post('/api/upload', (req, res) => {
  const secret = req.get('X-Party-Session');
  if (!secret || !Array.from(clients.values()).some(c => c.sessionSecret === secret && c.ws.readyState === WebSocket.OPEN)) {
    res.status(401).json({ error: 'Join a room before uploading.' });
    return;
  }
  upload.single('audio')(req, res, async (uploadErr: any) => {
    if (uploadErr) {
      if (uploadErr.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'File exceeds the 500MB per song upload limit.' });
        return;
      }
      res.status(400).json({ error: uploadErr.message || 'Upload rejected' });
      return;
    }

    try {
      if (!req.file) {
        res.status(400).json({ error: 'No audio file uploaded' });
        return;
      }

      const file = req.file;
      const field = (name: string, fallback = '') => typeof req.body[name] === 'string' ? req.body[name].slice(0, 256) : fallback;
      const title = field('title') || file.originalname.replace(/\.[^/.]+$/, '');
      const artist = field('artist') || 'Local Uploader';
      const parsedDuration = Number(field('duration'));
      const duration = Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : 180;
      const roomCode = field('roomCode');
      const targetRoom = rooms.get(roomCode.trim().toUpperCase());
      const uploader = Array.from(clients.values()).find(c =>
        c.sessionSecret === secret && c.roomCode === targetRoom?.code && c.ws.readyState === WebSocket.OPEN);
      const uploaderId = uploader?.userId || '';
      const uploaderName = uploader?.userName || 'Listener';
      if (!targetRoom || !uploaderId || !canUserUpload(targetRoom, uploaderId)) {
        // Delete rejected temp file
        fs.unlink(file.path, () => {});
        res.status(403).json({
          error: 'Upload access denied. Ask the Admin Host to grant you upload permission.',
        });
        return;
      }

    let storedName = file.filename;
    let storedSize = file.size;
    if (/\.(wav|flac|aiff)$/i.test(storedName)) {
      if (activeEncodes >= 2) {
        await fs.promises.unlink(file.path).catch(() => {});
        res.status(503).json({ error: 'Audio conversion is busy. Please try again shortly.' });
        return;
      }
      const outputPath = file.path + '.opus';
      activeEncodes++;
      try {
        await encodeOpus(file.path, outputPath);
        storedSize = (await fs.promises.stat(outputPath)).size;
        if (!storedSize) throw new Error('Empty audio output');
        storedName += '.opus';
        await fs.promises.unlink(file.path).catch(() => {});
      } catch {
        await Promise.all([file.path, outputPath].map(p => fs.promises.unlink(p).catch(() => {})));
        res.status(422).json({ error: 'Could not convert this audio file. Try a valid MP3 or Opus file.' });
        return;
      } finally {
        activeEncodes--;
      }
    }

    const trackId = path.basename(storedName);
    const track: Track = {
      id: trackId,
      title,
      artist,
      duration,
      url: `/api/audio/${trackId}`,
      uploaderName,
      uploaderId,
      uploadedAt: Date.now(),
      sizeBytes: storedSize,
      mimeType: audioMimeTypes[path.extname(storedName).toLowerCase()] || 'audio/mpeg',
      isDemo: false,
      isQueued: true,
      isPlaylistTrack: false,
    };

    uploadedTracksMeta.set(trackId, track);

    // If uploaded from within a room, optionally auto-add to room queue & broadcast
    if (roomCode && req.body.autoQueue === 'true') {
      const room = rooms.get(roomCode.trim().toUpperCase());
      if (room) {
        room.queue.push(track);
        // If nothing is playing, select it
        if (!room.playback.currentTrackId) {
          room.playback.currentTrackId = track.id;
          room.playback.positionSec = 0;
          room.playback.lastUpdated = Date.now();
        }

        const msg: ChatMessage = {
          id: 'msg-' + Date.now(),
          senderId: 'system',
          senderName: 'SYSTEM',
          text: `${uploaderName} uploaded and queued "${title}" by ${artist}`,
          timestamp: Date.now(),
          type: 'system',
        };
        room.messages.push(msg);

        broadcastToRoom(room.code, {
          type: 'queue:updated',
          queue: room.queue,
          currentTrackId: room.playback.currentTrackId,
          message: msg,
        });
      }
    }

      res.json({ success: true, track });
    } catch (err: any) {
      console.error('Upload error:', err);
      res.status(500).json({ error: err.message || 'Upload failed' });
    }
  });
});

// Demo tracks endpoint
app.get('/api/demo-tracks', (_req, res) => {
  res.json({ tracks: demoTracksList });
});

// Room Info API
app.get('/api/rooms/:code', (req, res) => {
  const room = getOrCreateRoom(req.params.code);
  res.json({
    code: room.code,
    name: room.name,
    userCount: room.users.length,
    currentTrackId: room.playback.currentTrackId,
    isPlaying: room.playback.isPlaying,
    queueLength: room.queue.length,
  });
});

// Create Room API
app.post('/api/rooms', (req, res) => {
  const requestedCode = req.body.code as string;
  const roomName = req.body.name as string;
  let code = requestedCode ? requestedCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') : '';
  if (!code) {
    const prefixes = ['GRID', 'NEON', 'ACID', 'CYBER', 'PULSE', 'VOID', 'SYNTH', 'WAVE'];
    const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
    const num = Math.floor(100 + Math.random() * 900);
    code = `${prefix}-${num}`;
  }

  const room = getOrCreateRoom(code);
  if (roomName) {
    room.name = roomName;
  }
  res.json({ code: room.code, name: room.name });
});

// ================= MUSIC SEARCH, PLAYLISTS & OPEN-SOURCE STREAM PROXIES =================

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const musicSearchCache = new Map<string, { expiresAt: number; data: any }>();

function getCachedMusicData(key: string) {
  const entry = musicSearchCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    musicSearchCache.delete(key);
    return null;
  }
  return entry.data;
}

function setCachedMusicData(key: string, data: any, ttlMs = 5 * 60 * 1000) {
  if (musicSearchCache.size > 150) {
    const firstKey = musicSearchCache.keys().next().value;
    if (firstKey) musicSearchCache.delete(firstKey);
  }
  musicSearchCache.set(key, { expiresAt: Date.now() + ttlMs, data });
}

function parseDurationText(str?: string): number {
  if (!str) return 0;
  const match = str.match(/(\d+):(\d{2})(?::(\d{2}))?/);
  if (!match) return 0;
  if (match[3]) {
    return parseInt(match[1], 10) * 3600 + parseInt(match[2], 10) * 60 + parseInt(match[3], 10);
  }
  return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
}

function pickBestThumb(thumbs?: Array<{ url: string; width?: number }>): string | undefined {
  if (!thumbs || thumbs.length === 0) return undefined;
  return thumbs[thumbs.length - 1]?.url || thumbs[0]?.url;
}

function collectNodesByKey(root: any, targetKey: string, out: any[] = []): any[] {
  if (!root || typeof root !== 'object') return out;
  if (Array.isArray(root)) {
    for (const item of root) collectNodesByKey(item, targetKey, out);
    return out;
  }
  if (Object.prototype.hasOwnProperty.call(root, targetKey)) {
    out.push(root[targetKey]);
  }
  for (const val of Object.values(root)) {
    if (val && typeof val === 'object') collectNodesByKey(val, targetKey, out);
  }
  return out;
}

async function ytmPost(endpoint: 'search' | 'browse', body: Record<string, any>) {
  const res = await fetch(`https://music.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': BROWSER_UA,
      'Accept-Language': 'en-US,en;q=0.9',
      'Origin': 'https://music.youtube.com',
      'Referer': 'https://music.youtube.com/',
    },
    body: JSON.stringify({
      context: {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion: '1.20240701.01.00',
          hl: 'en',
          gl: 'US',
        },
      },
      ...body,
    }),
    signal: AbortSignal.timeout(7000),
  });
  const ct = res.headers.get('content-type') || '';
  if (!res.ok || !ct.includes('json')) {
    throw new Error(`YTM returned ${res.status} (${ct})`);
  }
  return res.json();
}

function parseYtmRendererToTrack(it: any): Track | null {
  const videoId =
    it?.playlistItemData?.videoId ||
    it?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId ||
    it?.navigationEndpoint?.watchEndpoint?.videoId;
  if (!videoId) return null;

  const cols: string[] = (it.flexColumns || []).map((c: any) =>
    (c?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []).map((r: any) => r.text).join('')
  );
  const title = cols[0]?.trim() || 'YouTube Music Track';
  const metaParts = (cols[1] || '')
    .split('•')
    .map((p) => p.trim())
    .filter((p) => p && !/^(song|video|episode)$/i.test(p) && !/plays$/i.test(p) && !/^\d[\d,.]*[KMB]?\s*views$/i.test(p));

  let duration = 0;
  for (const part of [...metaParts, cols[2] || '']) {
    const parsed = parseDurationText(part);
    if (parsed > 0) {
      duration = parsed;
      break;
    }
  }
  const artistCandidates = metaParts.filter((p) => !/^\d+:\d{2}/.test(p) && !/^\d{4}$/.test(p));
  const artist = artistCandidates[0] || 'YouTube Music';
  const artworkUrl =
    pickBestThumb(it?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails) ||
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  return {
    id: `yt-${videoId}`,
    title,
    artist,
    duration: duration || 180,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    uploaderName: 'YouTube Music',
    uploadedAt: Date.now(),
    source: 'youtube',
    externalId: videoId,
    artworkUrl,
  };
}

function parseYtmRendererToPlaylist(it: any): PlaylistSearchResult | null {
  const browseId: string | undefined = it?.navigationEndpoint?.browseEndpoint?.browseId;
  const playlistId: string | undefined =
    it?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchPlaylistEndpoint?.playlistId;

  if (!browseId && !playlistId) return null;
  if (browseId && !browseId.startsWith('VL') && !browseId.startsWith('MPRE') && !playlistId) return null;

  const cols: string[] = (it.flexColumns || []).map((c: any) =>
    (c?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []).map((r: any) => r.text).join('')
  );
  const title = cols[0]?.trim();
  if (!title) return null;

  const metaParts = (cols[1] || '')
    .split('•')
    .map((p) => p.trim())
    .filter((p) => p && !/^(playlist|album|ep|single)$/i.test(p));
  const creator = metaParts[0] || 'YouTube Music';
  const artworkUrl = pickBestThumb(it?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails);
  const resolvedBrowseId = browseId || (playlistId ? `VL${playlistId}` : undefined);
  if (!resolvedBrowseId) return null;

  return {
    id: resolvedBrowseId,
    browseId: resolvedBrowseId,
    title,
    creator,
    artworkUrl,
    source: 'youtube',
  };
}

async function searchYouTubeWebFallback(query: string, type: 'songs' | 'playlists'): Promise<{ tracks: Track[]; playlists: PlaylistSearchResult[] }> {
  const sp = type === 'playlists' ? '&sp=EgIQAw%253D%253D' : '';
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}${sp}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9' },
    signal: AbortSignal.timeout(7000),
  });
  const html = await res.text();
  const marker = 'var ytInitialData = ';
  const idx = html.indexOf(marker);
  if (idx < 0) return { tracks: [], playlists: [] };
  const after = html.slice(idx + marker.length);
  const endIdx = after.indexOf(';</script>');
  if (endIdx < 0) return { tracks: [], playlists: [] };
  const json = JSON.parse(after.slice(0, endIdx));

  const tracks: Track[] = [];
  const playlists: PlaylistSearchResult[] = [];
  const seen = new Set<string>();

  if (type === 'songs') {
    const videos = collectNodesByKey(json, 'videoRenderer');
    for (const v of videos) {
      if (!v?.videoId || seen.has(v.videoId)) continue;
      seen.add(v.videoId);
      const title = v.title?.runs?.map((r: any) => r.text).join('') || 'YouTube Track';
      const artist = v.ownerText?.runs?.map((r: any) => r.text).join('') || 'YouTube';
      const duration = parseDurationText(v.lengthText?.simpleText) || 180;
      const artworkUrl = pickBestThumb(v.thumbnail?.thumbnails) || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;
      tracks.push({
        id: `yt-${v.videoId}`,
        title,
        artist,
        duration,
        url: `https://www.youtube.com/watch?v=${v.videoId}`,
        uploaderName: 'YouTube Music',
        uploadedAt: Date.now(),
        source: 'youtube',
        externalId: v.videoId,
        artworkUrl,
      });
      if (tracks.length >= 12) break;
    }
  } else {
    const pls = collectNodesByKey(json, 'playlistRenderer');
    for (const p of pls) {
      if (!p?.playlistId || seen.has(p.playlistId)) continue;
      seen.add(p.playlistId);
      const title = p.title?.simpleText || p.title?.runs?.map((r: any) => r.text).join('') || 'YouTube Playlist';
      const creator = p.shortBylineText?.runs?.map((r: any) => r.text).join('') || 'YouTube';
      const countNum = parseInt(p.videoCount || '0', 10) || undefined;
      const artworkUrl = pickBestThumb(p.thumbnails?.[0]?.thumbnails || p.thumbnailRenderer?.playlistVideoThumbnailRenderer?.thumbnail?.thumbnails);
      playlists.push({
        id: `VL${p.playlistId}`,
        browseId: `VL${p.playlistId}`,
        title,
        creator,
        trackCount: countNum,
        artworkUrl,
        source: 'youtube',
      });
      if (playlists.length >= 10) break;
    }
  }
  return { tracks, playlists };
}

async function searchYouTubeMusic(query: string, type: 'songs' | 'playlists'): Promise<{ tracks: Track[]; playlists: PlaylistSearchResult[] }> {
  try {
    const effectiveQuery =
      type === 'playlists' && !/\b(playlist|album|mix)\b/i.test(query) ? `${query} playlist` : query;
    const data = await ytmPost('search', { query: effectiveQuery });
    const renderers = collectNodesByKey(data, 'musicResponsiveListItemRenderer');

    const tracks: Track[] = [];
    const playlists: PlaylistSearchResult[] = [];
    const seenTrackIds = new Set<string>();
    const seenPlIds = new Set<string>();

    for (const r of renderers) {
      if (type === 'songs') {
        const tr = parseYtmRendererToTrack(r);
        if (tr && !seenTrackIds.has(tr.id)) {
          seenTrackIds.add(tr.id);
          tracks.push(tr);
        }
      } else {
        const pl = parseYtmRendererToPlaylist(r);
        if (pl && !seenPlIds.has(pl.id)) {
          seenPlIds.add(pl.id);
          playlists.push(pl);
        }
      }
    }

    if ((type === 'songs' && tracks.length === 0) || (type === 'playlists' && playlists.length === 0)) {
      return await searchYouTubeWebFallback(query, type);
    }

    return { tracks: tracks.slice(0, 14), playlists: playlists.slice(0, 10) };
  } catch (err) {
    console.warn('YTM primary search fallback to web:', (err as Error).message);
    return await searchYouTubeWebFallback(query, type);
  }
}

async function getYouTubePlaylistTracks(browseId: string): Promise<Track[]> {
  try {
    const normalizedBrowse = browseId.startsWith('VL') || browseId.startsWith('MPRE') ? browseId : `VL${browseId}`;
    const data = await ytmPost('browse', { browseId: normalizedBrowse });
    const renderers = collectNodesByKey(data, 'musicResponsiveListItemRenderer');
    const tracks: Track[] = [];
    const seen = new Set<string>();
    for (const r of renderers) {
      const tr = parseYtmRendererToTrack(r);
      if (tr && !seen.has(tr.id)) {
        seen.add(tr.id);
        tracks.push(tr);
      }
      if (tracks.length >= 30) break;
    }
    return tracks;
  } catch (err) {
    console.warn('YTM playlist browse failed:', (err as Error).message);
    return [];
  }
}

async function searchAudius(query: string, type: 'songs' | 'playlists'): Promise<{ tracks: Track[]; playlists: PlaylistSearchResult[] }> {
  if (type === 'songs') {
    const res = await fetch(
      `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(query)}&limit=12&app_name=DOPAMINE_TUNES`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (!res.ok) return { tracks: [], playlists: [] };
    const json = await res.json();
    const tracks: Track[] = (json.data || [])
      .filter((t: any) => t?.id && t?.is_streamable !== false)
      .map((t: any) => ({
        id: `aud-${t.id}`,
        title: t.title || 'Audius Track',
        artist: t.user?.name || 'Audius Artist',
        duration: Number(t.duration) || 180,
        url: `/api/stream/audius/${encodeURIComponent(t.id)}`,
        uploaderName: 'Audius',
        uploadedAt: Date.now(),
        source: 'audius' as const,
        externalId: String(t.id),
        artworkUrl: t.artwork?.['150x150'] || t.artwork?.['480x480'],
      }));
    return { tracks, playlists: [] };
  }

  const res = await fetch(
    `https://api.audius.co/v1/playlists/search?query=${encodeURIComponent(query)}&limit=10&app_name=DOPAMINE_TUNES`,
    { signal: AbortSignal.timeout(6000) }
  );
  if (!res.ok) return { tracks: [], playlists: [] };
  const json = await res.json();
  const playlists: PlaylistSearchResult[] = (json.data || [])
    .filter((p: any) => p?.id && p?.playlist_name)
    .map((p: any) => ({
      id: String(p.id),
      title: p.playlist_name,
      creator: p.user?.name || 'Audius Curator',
      trackCount: p.playlist_contents?.length || p.tracks?.length || undefined,
      artworkUrl: p.artwork?.['150x150'] || p.artwork?.['480x480'],
      source: 'audius' as const,
    }));
  return { tracks: [], playlists };
}

async function getAudiusPlaylistTracks(playlistId: string): Promise<Track[]> {
  const res = await fetch(
    `https://api.audius.co/v1/playlists/${encodeURIComponent(playlistId)}/tracks?app_name=DOPAMINE_TUNES`,
    { signal: AbortSignal.timeout(6000) }
  );
  if (!res.ok) return [];
  const json = await res.json();
  return (json.data || [])
    .filter((t: any) => t?.id && t?.is_streamable !== false)
    .slice(0, 30)
    .map((t: any) => ({
      id: `aud-${t.id}`,
      title: t.title || 'Audius Track',
      artist: t.user?.name || 'Audius Artist',
      duration: Number(t.duration) || 180,
      url: `/api/stream/audius/${encodeURIComponent(t.id)}`,
      uploaderName: 'Audius',
      uploadedAt: Date.now(),
      source: 'audius' as const,
      externalId: String(t.id),
      artworkUrl: t.artwork?.['150x150'] || t.artwork?.['480x480'],
    }));
}

async function searchArchiveOrg(query: string, type: 'songs' | 'playlists'): Promise<{ tracks: Track[]; playlists: PlaylistSearchResult[] }> {
  const cleanQ = query.replace(/["()]/g, ' ').trim();
  const searchUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
    `mediatype:audio AND format:"VBR MP3" AND (${cleanQ})`
  )}&fl[]=identifier,title,creator&rows=6&output=json`;
  const res = await fetch(searchUrl, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) return { tracks: [], playlists: [] };
  const json = await res.json();
  const docs = json?.response?.docs || [];

  if (type === 'playlists') {
    const playlists: PlaylistSearchResult[] = docs.map((d: any) => ({
      id: d.identifier,
      title: Array.isArray(d.title) ? d.title[0] : d.title || d.identifier,
      creator: Array.isArray(d.creator) ? d.creator[0] : d.creator || 'Internet Archive',
      artworkUrl: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`,
      source: 'archive' as const,
    }));
    return { tracks: [], playlists };
  }

  const resolved = await Promise.allSettled(
    docs.slice(0, 5).map(async (d: any): Promise<Track[]> => {
      const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(d.identifier)}/files`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!metaRes.ok) return [];
      const metaJson = await metaRes.json();
      const mp3s = (metaJson.result || []).filter((f: any) => typeof f.name === 'string' && f.name.toLowerCase().endsWith('.mp3'));
      const itemTitle = Array.isArray(d.title) ? d.title[0] : d.title || d.identifier;
      const itemCreator = Array.isArray(d.creator) ? d.creator[0] : d.creator || 'Internet Archive';
      return mp3s.slice(0, 2).map((f: any, idx: number) => ({
        id: `arc-${d.identifier}-${idx}`,
        title: f.title || (mp3s.length === 1 ? itemTitle : f.name.replace(/\.mp3$/i, '')),
        artist: f.creator || itemCreator,
        duration: Math.round(parseFloat(f.length || '180')) || 180,
        url: `/api/stream/archive/${encodeURIComponent(d.identifier)}?file=${encodeURIComponent(f.name)}`,
        uploaderName: 'Internet Archive',
        uploadedAt: Date.now(),
        source: 'archive' as const,
        externalId: d.identifier,
        artworkUrl: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`,
      }));
    })
  );

  const tracks: Track[] = [];
  for (const r of resolved) {
    if (r.status === 'fulfilled') tracks.push(...r.value);
  }
  return { tracks: tracks.slice(0, 10), playlists: [] };
}

async function getArchivePlaylistTracks(identifier: string): Promise<Track[]> {
  const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, {
    signal: AbortSignal.timeout(6000),
  });
  if (!metaRes.ok) return [];
  const metaJson = await metaRes.json();
  const creator = metaJson?.metadata?.creator || 'Internet Archive';
  const albumTitle = metaJson?.metadata?.title || identifier;
  const mp3s = (metaJson?.files || []).filter((f: any) => typeof f.name === 'string' && f.name.toLowerCase().endsWith('.mp3'));
  return mp3s.slice(0, 30).map((f: any, idx: number) => ({
    id: `arc-${identifier}-${idx}`,
    title: f.title || f.name.replace(/\.mp3$/i, '') || `${albumTitle} #${idx + 1}`,
    artist: f.creator || (Array.isArray(creator) ? creator[0] : creator),
    duration: Math.round(parseFloat(f.length || '180')) || 180,
    url: `/api/stream/archive/${encodeURIComponent(identifier)}?file=${encodeURIComponent(f.name)}`,
    uploaderName: 'Internet Archive',
    uploadedAt: Date.now(),
    source: 'archive' as const,
    externalId: identifier,
    artworkUrl: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
  }));
}

async function proxyRemoteAudioStream(remoteUrl: string, req: express.Request, res: express.Response) {
  try {
    const headers: Record<string, string> = { 'User-Agent': BROWSER_UA };
    if (req.headers.range) {
      headers['Range'] = String(req.headers.range);
    }
    const upstream = await fetch(remoteUrl, { headers, signal: AbortSignal.timeout(15000) });
    if (!upstream.ok && upstream.status !== 206) {
      res.status(upstream.status || 502).json({ error: 'Upstream audio stream unavailable' });
      return;
    }

    const outHeaders: Record<string, string> = {
      'Content-Type': upstream.headers.get('content-type') || 'audio/mpeg',
      'Accept-Ranges': upstream.headers.get('accept-ranges') || 'bytes',
      'Cache-Control': 'public, max-age=3600',
    };
    const contentLength = upstream.headers.get('content-length');
    const contentRange = upstream.headers.get('content-range');
    if (contentLength) outHeaders['Content-Length'] = contentLength;
    if (contentRange) outHeaders['Content-Range'] = contentRange;

    res.writeHead(upstream.status, outHeaders);
    if (upstream.body) {
      Readable.fromWeb(upstream.body as any).pipe(res);
    } else {
      res.end();
    }
  } catch (err: any) {
    if (!res.headersSent) {
      res.status(502).json({ error: err.message || 'Audio stream proxy error' });
    }
  }
}

app.get('/api/stream/audius/:id', async (req, res) => {
  const trackId = req.params.id;
  await proxyRemoteAudioStream(
    `https://api.audius.co/v1/tracks/${encodeURIComponent(trackId)}/stream?app_name=DOPAMINE_TUNES`,
    req,
    res
  );
});

app.get('/api/stream/archive/:identifier', async (req, res) => {
  const identifier = req.params.identifier;
  const file = String(req.query.file || '');
  if (!file) {
    res.status(400).json({ error: 'Missing file parameter' });
    return;
  }
  const encodedPath = file
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  await proxyRemoteAudioStream(`https://archive.org/download/${encodeURIComponent(identifier)}/${encodedPath}`, req, res);
});

app.get('/api/music/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const type = req.query.type === 'playlists' ? 'playlists' : 'songs';
  const source = String(req.query.source || 'all');

  if (!q) {
    res.json({ tracks: [], playlists: [] });
    return;
  }

  const cacheKey = `search:${source}:${type}:${q.toLowerCase()}`;
  const cached = getCachedMusicData(cacheKey);
  if (cached) {
    res.json(cached);
    return;
  }

  const tasks: Array<Promise<{ tracks: Track[]; playlists: PlaylistSearchResult[] }>> = [];
  if (source === 'all' || source === 'youtube') tasks.push(searchYouTubeMusic(q, type));
  if (source === 'all' || source === 'audius') tasks.push(searchAudius(q, type));
  if (source === 'all' || source === 'archive') tasks.push(searchArchiveOrg(q, type));

  const settled = await Promise.allSettled(tasks);
  const tracks: Track[] = [];
  const playlists: PlaylistSearchResult[] = [];
  for (const item of settled) {
    if (item.status === 'fulfilled') {
      tracks.push(...item.value.tracks);
      playlists.push(...item.value.playlists);
    }
  }

  const payload = { tracks, playlists };
  setCachedMusicData(cacheKey, payload);
  res.json(payload);
});

app.get('/api/music/playlist', async (req, res) => {
  const source = String(req.query.source || '');
  const id = String(req.query.id || '').trim();
  if (!source || !id) {
    res.status(400).json({ error: 'Missing source or id' });
    return;
  }

  const cacheKey = `playlist:${source}:${id}`;
  const cached = getCachedMusicData(cacheKey);
  if (cached) {
    res.json(cached);
    return;
  }

  let tracks: Track[] = [];
  try {
    if (source === 'youtube') tracks = await getYouTubePlaylistTracks(id);
    else if (source === 'audius') tracks = await getAudiusPlaylistTracks(id);
    else if (source === 'archive') tracks = await getArchivePlaylistTracks(id);
  } catch (err: any) {
    res.status(502).json({ error: err.message || 'Failed to load playlist tracks' });
    return;
  }

  const payload = { tracks };
  setCachedMusicData(cacheKey, payload);
  res.json(payload);
});

// ================= WEBSOCKET REAL-TIME SERVER =================

const wss = new WebSocketServer({
  server, path: '/ws', maxPayload: 256 * 1024,
  verifyClient: ({ origin, req }: { origin: string; req: http.IncomingMessage }) => {
    if (!origin) return true;
    try {
      const url = new URL(origin);
      return (url.protocol === 'https:' || url.protocol === 'http:') && url.host === req.headers.host;
    } catch { return false; }
  },
});

interface ClientConnection {
  ws: WebSocket;
  roomCode: string | null;
  userId: string | null;
  userName: string | null;
  avatarColor: string | null;
  sessionSecret: string | null;
}

const clients = new Map<WebSocket, ClientConnection>();

function broadcastToRoom(roomCode: string, message: WSServerMessage, excludeWs?: WebSocket) {
  const normalized = roomCode.toUpperCase();
  const serialized = JSON.stringify(message);

  clients.forEach((client, ws) => {
    if (client.roomCode === normalized && ws.readyState === WebSocket.OPEN && ws !== excludeWs) {
      ws.send(serialized);
    }
  });
}

wss.on('connection', (ws) => {
  const client: ClientConnection = {
    ws,
    roomCode: null,
    userId: null,
    userName: null,
    avatarColor: null,
    sessionSecret: null,
  };
  clients.set(ws, client);

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as WSClientMessage;
      if (!msg || typeof msg.type !== 'string') return;
      if ('positionSec' in msg && (!Number.isFinite(msg.positionSec) || msg.positionSec < 0)) return;
      if (msg.type === 'chat:send' && (typeof msg.text !== 'string' || !msg.text.trim() || msg.text.length > 2000)) return;

      switch (msg.type) {
        case 'join': {
          if (client.roomCode || typeof msg.roomCode !== 'string' || !/^[A-Za-z0-9-]{1,48}$/.test(msg.roomCode) ||
              !msg.user || typeof msg.user.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(msg.user.id) ||
              typeof msg.user.name !== 'string' || typeof msg.user.avatarColor !== 'string' ||
              typeof msg.sessionSecret !== 'string' || !/^[a-f0-9]{64}$/.test(msg.sessionSecret)) {
            ws.close(1008, 'Invalid join');
            return;
          }
          const roomKey = msg.roomCode.toUpperCase();
          let sessions = roomSessions.get(roomKey);
          if (!sessions) {
            sessions = new Map();
            roomSessions.set(roomKey, sessions);
          }
          const existingSecret = sessions.get(msg.user.id);
          if (existingSecret && existingSecret !== msg.sessionSecret) {
            ws.close(1008, 'User identity already in use');
            return;
          }
          sessions.set(msg.user.id, msg.sessionSecret);
          for (const other of clients.values()) {
            if (other !== client && other.roomCode === roomKey && other.userId === msg.user.id) other.ws.close(4001, 'Reconnected');
          }
          const room = getOrCreateRoom(msg.roomCode);
          client.roomCode = room.code;
          client.userId = msg.user.id;
          client.sessionSecret = msg.sessionSecret;
          client.userName = msg.user.name;
          client.avatarColor = msg.user.avatarColor;

          // Cancel pending host-transfer timer if the Admin Host just reconnected
          const existingTimer = hostDisconnectTimers.get(room.code);
          if (existingTimer && (room.hostId === msg.user.id || room.hostId === 'system')) {
            clearTimeout(existingTimer);
            hostDisconnectTimers.delete(room.code);
          }

          // Assign Admin Host if room has no active host yet
          if (room.hostId === 'system' || (!room.users.some(u => u.id === room.hostId) && room.hostId !== msg.user.id && !existingTimer)) {
            room.hostId = msg.user.id;
          }

          const existingUserIdx = room.users.findIndex(u => u.id === msg.user.id);
          const isHost = room.hostId === msg.user.id;
          const assignedTier: 'partial' | 'full' = isHost ? 'full' : 'partial';
          const isUploadAllowed = isHost || !getUploadRevokedSet(room.code).has(msg.user.id);
          const roomUser: RoomUser = {
            id: msg.user.id,
            name: msg.user.name,
            avatarColor: msg.user.avatarColor,
            joinedAt: existingUserIdx >= 0 ? room.users[existingUserIdx].joinedAt : Date.now(),
            isHost,
            canUpload: isUploadAllowed,
            accessTier: existingUserIdx >= 0 ? (room.users[existingUserIdx].accessTier || assignedTier) : assignedTier,
          };

          if (existingUserIdx >= 0) {
            room.users[existingUserIdx] = roomUser;
          } else {
            room.users.push(roomUser);
          }
          syncRoomUserPermissions(room);
          const syncedUser = room.users.find(u => u.id === msg.user.id) || roomUser;

          // Initial state response to joining client
          const initMsg: WSServerMessage = {
            type: 'room:init',
            state: room,
            yourId: msg.user.id,
          };
          ws.send(JSON.stringify(initMsg));

          // Announce join to room (or permission sync if rejoining)
          const joinChatMsg: ChatMessage = {
            id: 'join-' + Date.now() + '-' + Math.random(),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: `${msg.user.name} jacked into the stream${isHost ? ' as Admin Host' : ` (${syncedUser.accessTier === 'full' ? 'Full Access' : 'Partial Access'})`}`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(joinChatMsg);

          broadcastToRoom(room.code, {
            type: 'user:joined',
            user: syncedUser,
            message: joinChatMsg,
          }, ws);
          break;
        }

        case 'user:update_name': {
          if (!client.roomCode || !client.userId) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;

          const cleanName = String(msg.name || '').trim().replace(/[\r\n\t]+/g, ' ').slice(0, 24);
          if (!cleanName) return;

          const previousName = client.userName || 'Listener';
          if (cleanName === previousName) return;

          client.userName = cleanName;
          const userEntry = room.users.find(u => u.id === client.userId);
          if (userEntry) {
            userEntry.name = cleanName;
          }

          room.uploadRequests.forEach((req) => {
            if (req.userId === client.userId) {
              req.userName = cleanName;
            }
          });

          const peersMap = roomVoicePeers.get(client.roomCode);
          if (peersMap && peersMap.has(client.userId)) {
            peersMap.get(client.userId)!.name = cleanName;
          }

          const renameMsg: ChatMessage = {
            id: 'rename-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: `${previousName} updated username to ${cleanName}`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(renameMsg);
          if (room.messages.length > 200) {
            room.messages = room.messages.slice(-200);
          }

          if (userEntry) {
            broadcastToRoom(room.code, {
              type: 'user:updated',
              user: userEntry,
              users: room.users,
              message: renameMsg,
            });
          }
          break;
        }

        case 'host:set_upload_access': {
          if (!client.roomCode || !client.userId) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;

          if (!isUserHost(room, client.userId)) {
            ws.send(JSON.stringify({
              type: 'error',
              message: 'Only the Admin Host can grant or revoke upload access.',
            }));
            return;
          }

          if (msg.targetUserId === room.hostId) return;

          const revokedSet = getUploadRevokedSet(room.code);
          if (msg.allowed) {
            revokedSet.delete(msg.targetUserId);
            if (!room.uploadAllowedUserIds.includes(msg.targetUserId)) {
              room.uploadAllowedUserIds.push(msg.targetUserId);
            }
          } else {
            revokedSet.add(msg.targetUserId);
            room.uploadAllowedUserIds = room.uploadAllowedUserIds.filter(id => id !== msg.targetUserId);
          }

          room.uploadRequests = room.uploadRequests.filter(r => r.userId !== msg.targetUserId);
          syncRoomUserPermissions(room);
          const targetUser = room.users.find(u => u.id === msg.targetUserId);
          const permMsg: ChatMessage = {
            id: 'perm-' + Date.now(),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: msg.allowed
              ? `Admin Host granted upload access to ${targetUser?.name || 'Listener'}`
              : `Admin Host revoked upload access from ${targetUser?.name || 'Listener'}`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(permMsg);

          broadcastToRoom(room.code, {
            type: 'room:permissions',
            hostId: room.hostId,
            uploadAllowedUserIds: room.uploadAllowedUserIds,
            uploadRequests: room.uploadRequests,
            users: room.users,
            message: permMsg,
          });
          break;
        }

        case 'host:set_user_access_tier': {
          if (!client.roomCode || !client.userId) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          if (msg.accessTier !== 'full' && msg.accessTier !== 'partial') return;

          const targetUser = room.users.find(u => u.id === msg.targetUserId);
          if (!targetUser) return;

          const isSelf = client.userId === targetUser.id;
          if (!isSelf && !canUserControlPlayback(room, client.userId)) {
            ws.send(JSON.stringify({
              type: 'error',
              message: 'Only Full Access members or the Admin Host can assign access tiers for other users.',
            }));
            return;
          }

          if (targetUser.id === room.hostId && msg.accessTier !== 'full') {
            return;
          }

          targetUser.accessTier = msg.accessTier;
          syncRoomUserPermissions(room);

          const tierLabel = msg.accessTier === 'full' ? 'Full Access (DJ & Playback Controls)' : 'Partial Access (Search, Upload & Queue Only)';
          const tierChatMsg: ChatMessage = {
            id: 'tier-' + Date.now(),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: isSelf
              ? `${targetUser.name} switched to ${tierLabel}`
              : `${client.userName || 'Admin Host'} set ${targetUser.name} to ${tierLabel}`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(tierChatMsg);

          broadcastToRoom(room.code, {
            type: 'room:permissions',
            hostId: room.hostId,
            uploadAllowedUserIds: room.uploadAllowedUserIds,
            uploadRequests: room.uploadRequests,
            users: room.users,
            message: tierChatMsg,
          });
          break;
        }

        case 'upload:request_access': {
          if (!client.roomCode || !client.userId) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;

          if (canUserUpload(room, client.userId)) return;
          if (room.uploadRequests.some(r => r.userId === client.userId)) return;

          room.uploadRequests.push({
            id: 'ureq-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
            userId: client.userId,
            userName: client.userName || 'Listener',
            avatarColor: client.avatarColor || '#00ff66',
            requestedAt: Date.now(),
          });

          const reqMsg: ChatMessage = {
            id: 'req-' + Date.now(),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: `${client.userName || 'Listener'} requested upload access from the Admin Host`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(reqMsg);

          broadcastToRoom(room.code, {
            type: 'room:permissions',
            hostId: room.hostId,
            uploadAllowedUserIds: room.uploadAllowedUserIds,
            uploadRequests: room.uploadRequests,
            users: room.users,
            message: reqMsg,
          });
          break;
        }

        case 'host:respond_upload_request': {
          if (!client.roomCode || !client.userId) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;

          if (!isUserHost(room, client.userId)) {
            ws.send(JSON.stringify({
              type: 'error',
              message: 'Only the Admin Host can approve or deny upload requests.',
            }));
            return;
          }

          const reqEntry = room.uploadRequests.find(r => r.userId === msg.targetUserId);
          room.uploadRequests = room.uploadRequests.filter(r => r.userId !== msg.targetUserId);

          const revokedSet = getUploadRevokedSet(room.code);
          if (msg.approved) {
            revokedSet.delete(msg.targetUserId);
            if (!room.uploadAllowedUserIds.includes(msg.targetUserId)) {
              room.uploadAllowedUserIds.push(msg.targetUserId);
            }
          } else {
            revokedSet.add(msg.targetUserId);
            room.uploadAllowedUserIds = room.uploadAllowedUserIds.filter(id => id !== msg.targetUserId);
          }

          syncRoomUserPermissions(room);
          const targetUser = room.users.find(u => u.id === msg.targetUserId);
          const targetName = targetUser?.name || reqEntry?.userName || 'Listener';
          const respMsg: ChatMessage = {
            id: 'resp-' + Date.now(),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: msg.approved
              ? `Admin Host approved upload access for ${targetName}`
              : `Admin Host denied upload access for ${targetName}`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(respMsg);

          broadcastToRoom(room.code, {
            type: 'room:permissions',
            hostId: room.hostId,
            uploadAllowedUserIds: room.uploadAllowedUserIds,
            uploadRequests: room.uploadRequests,
            users: room.users,
            message: respMsg,
          });
          break;
        }

        case 'playback:play': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          if (!canUserControlPlayback(room, client.userId)) {
            ws.send(JSON.stringify({ type: 'error', message: 'Full Access required to control global room playback.' }));
            return;
          }

          room.playback.isPlaying = true;
          room.playback.positionSec = msg.positionSec;
          room.playback.lastUpdated = Date.now();
          room.playback.triggeredBy = {
            userId: client.userId || undefined,
            name: client.userName || 'DJ',
            action: 'play',
          };

          const sysMsg: ChatMessage = {
            id: 'play-' + Date.now(),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: `${client.userName || 'DJ'} started stream playback`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(sysMsg);

          broadcastToRoom(room.code, {
            type: 'playback:sync',
            playback: room.playback,
            message: sysMsg,
          });
          break;
        }

        case 'playback:pause': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          if (!canUserControlPlayback(room, client.userId)) {
            ws.send(JSON.stringify({ type: 'error', message: 'Full Access required to control global room playback.' }));
            return;
          }

          room.playback.isPlaying = false;
          room.playback.positionSec = msg.positionSec;
          room.playback.lastUpdated = Date.now();
          room.playback.triggeredBy = {
            userId: client.userId || undefined,
            name: client.userName || 'DJ',
            action: 'pause',
          };

          const sysMsg: ChatMessage = {
            id: 'pause-' + Date.now(),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: `${client.userName || 'DJ'} paused stream playback`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(sysMsg);

          broadcastToRoom(room.code, {
            type: 'playback:sync',
            playback: room.playback,
            message: sysMsg,
          });
          break;
        }

        case 'playback:seek': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          if (!canUserControlPlayback(room, client.userId)) {
            ws.send(JSON.stringify({ type: 'error', message: 'Full Access required to seek stream playback.' }));
            return;
          }

          room.playback.positionSec = Math.max(0, msg.positionSec);
          room.playback.lastUpdated = Date.now();
          room.playback.triggeredBy = {
            userId: client.userId || undefined,
            name: client.userName || 'DJ',
            action: 'seek',
          };

          broadcastToRoom(room.code, {
            type: 'playback:sync',
            playback: room.playback,
          });
          break;
        }

        case 'playback:set_track': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          if (!canUserControlPlayback(room, client.userId)) {
            ws.send(JSON.stringify({ type: 'error', message: 'Full Access required to switch tracks.' }));
            return;
          }

          // Record outgoing previous track for rating / voting
          const outgoingTrack = room.queue.find(t => t.id === room.playback.currentTrackId);
          if (outgoingTrack && outgoingTrack.id !== msg.trackId) {
            room.history.push(outgoingTrack);
            room.previousTrackVotes = {
              track: outgoingTrack,
              playedAt: Date.now(),
              votes: { fire: [], vibe: [], heavy: [], encore: [] },
            };
            broadcastToRoom(room.code, {
              type: 'history:updated',
              previousTrackVotes: room.previousTrackVotes,
            });
          }

          const track = room.queue.find(t => t.id === msg.trackId) || uploadedTracksMeta.get(msg.trackId);
          room.playback.currentTrackId = msg.trackId;
          room.playback.positionSec = 0;
          room.playback.isPlaying = true;
          room.playback.lastUpdated = Date.now();
          room.playback.triggeredBy = {
            userId: client.userId || undefined,
            name: client.userName || 'Anonymous',
            action: 'track_change',
          };

          const sysMsg: ChatMessage = {
            id: 'track-' + Date.now(),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: `${client.userName || 'DJ'} switched track to "${track ? track.title : 'Track'}"`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(sysMsg);

          broadcastToRoom(room.code, {
            type: 'playback:sync',
            playback: room.playback,
            message: sysMsg,
          });
          break;
        }

        case 'playback:next': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room || room.queue.length === 0) return;
          if (!canUserControlPlayback(room, client.userId)) {
            ws.send(JSON.stringify({ type: 'error', message: 'Full Access required to skip tracks.' }));
            return;
          }

          // Ignore stale auto-end skip from another client if track already advanced
          if (msg.expectedTrackId && room.playback.currentTrackId !== msg.expectedTrackId) {
            return;
          }

          const reason = msg.reason || (msg.expectedTrackId ? 'track_end' : 'manual');

          // Record outgoing previous track
          const outgoingTrack = room.queue.find(t => t.id === room.playback.currentTrackId);
          if (outgoingTrack) {
            room.history.push(outgoingTrack);
            room.previousTrackVotes = {
              track: outgoingTrack,
              playedAt: Date.now(),
              votes: { fire: [], vibe: [], heavy: [], encore: [] },
            };
            broadcastToRoom(room.code, {
              type: 'history:updated',
              previousTrackVotes: room.previousTrackVotes,
            });
          }

          let nextTrack: Track | null = null;
          let queueChanged = false;

          if (reason === 'track_end') {
            // Natural track completion (queue logic):
            // 1. If the outgoing track was an explicitly queued song, it has finished its run
            if (outgoingTrack && outgoingTrack.isQueued) {
              room.queue = room.queue.filter(t => t.id !== outgoingTrack.id);
              queueChanged = true;
            }

            // 2. If there are other user-queued songs waiting, play the next queued song
            const nextQueuedTrack = room.queue.find(t => t.isQueued && t.id !== outgoingTrack?.id);
            if (nextQueuedTrack) {
              nextTrack = nextQueuedTrack;
            } else {
              // Otherwise, continue to next playlist track in sequence
              nextTrack = findNextPlaylistTrack(room.queue, outgoingTrack?.id || room.playback.currentTrackId);
            }
          } else {
            // Manual Skip Forward:
            // Advance to the next playlist track without jumping to a queued song.
            // Queued songs remain preserved in the queue waiting for their natural playback.
            if (outgoingTrack && outgoingTrack.isQueued) {
              room.queue = room.queue.filter(t => t.id !== outgoingTrack.id);
              queueChanged = true;
            }
            nextTrack = findNextPlaylistTrack(room.queue, outgoingTrack?.id || room.playback.currentTrackId);
          }

          if (!nextTrack) {
            nextTrack = room.queue[0] || null;
          }
          if (!nextTrack) return;

          // Preserve player state (playing or paused)
          const wasPlaying = room.playback.isPlaying;
          room.playback.currentTrackId = nextTrack.id;
          room.playback.positionSec = 0;
          room.playback.isPlaying = wasPlaying;
          room.playback.lastUpdated = Date.now();
          room.playback.triggeredBy = {
            userId: client.userId || undefined,
            name: client.userName || 'DJ',
            action: 'track_change',
          };

          const sysMsg: ChatMessage = {
            id: 'next-' + Date.now(),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: `${client.userName || 'DJ'} skipped to "${nextTrack.title}"`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(sysMsg);

          if (queueChanged) {
            broadcastToRoom(room.code, {
              type: 'queue:updated',
              queue: room.queue,
              currentTrackId: room.playback.currentTrackId,
            });
          }

          broadcastToRoom(room.code, {
            type: 'playback:sync',
            playback: room.playback,
            message: sysMsg,
          });
          break;
        }

        case 'playback:prev': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room || room.queue.length === 0) return;
          if (!canUserControlPlayback(room, client.userId)) {
            ws.send(JSON.stringify({ type: 'error', message: 'Full Access required to change tracks.' }));
            return;
          }

          const prevTrack = findPrevPlaylistTrack(room.queue, room.playback.currentTrackId);
          if (!prevTrack) return;

          const wasPlaying = room.playback.isPlaying;
          room.playback.currentTrackId = prevTrack.id;
          room.playback.positionSec = 0;
          room.playback.isPlaying = wasPlaying;
          room.playback.lastUpdated = Date.now();
          room.playback.triggeredBy = {
            userId: client.userId || undefined,
            name: client.userName || 'DJ',
            action: 'track_change',
          };

          broadcastToRoom(room.code, {
            type: 'playback:sync',
            playback: room.playback,
          });
          break;
        }

        case 'queue:add': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          if (!canUserUpload(room, client.userId)) {
            ws.send(JSON.stringify({ type: 'error', message: 'Ask the Admin Host for upload access before adding tracks to the queue.' }));
            return;
          }

          const track: Track = {
            ...msg.track,
            isQueued: true,
            isPlaylistTrack: false,
          };
          uploadedTracksMeta.set(track.id, track);

          // Check duplicate
          const existingIdx = room.queue.findIndex(t => t.id === track.id);
          if (existingIdx === -1) {
            room.queue.push(track);
          } else {
            room.queue[existingIdx] = { ...room.queue[existingIdx], isQueued: true, isPlaylistTrack: false };
          }

          if (!room.playback.currentTrackId) {
            room.playback.currentTrackId = track.id;
            room.playback.positionSec = 0;
          }

          const sysMsg: ChatMessage = {
            id: 'qadd-' + Date.now(),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: `${client.userName || 'Listener'} queued "${track.title}"`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(sysMsg);

          broadcastToRoom(room.code, {
            type: 'queue:updated',
            queue: room.queue,
            currentTrackId: room.playback.currentTrackId,
            message: sysMsg,
          });
          break;
        }

        case 'queue:add_many': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          if (!canUserUpload(room, client.userId)) {
            ws.send(JSON.stringify({ type: 'error', message: 'Ask the Admin Host for upload access before adding playlists to the queue.' }));
            return;
          }

          const incoming: Track[] = (msg.tracks || []).slice(0, 50).map(tr => ({
            ...tr,
            isPlaylistTrack: true,
            isQueued: false,
            playlistTitle: msg.playlistTitle || tr.playlistTitle,
          }));
          let addedCount = 0;
          for (const tr of incoming) {
            uploadedTracksMeta.set(tr.id, tr);
            const existingIdx = room.queue.findIndex((existing) => existing.id === tr.id);
            if (existingIdx === -1) {
              room.queue.push(tr);
              addedCount++;
            } else {
              room.queue[existingIdx] = { ...room.queue[existingIdx], isPlaylistTrack: true, isQueued: false };
            }
          }

          if (!room.playback.currentTrackId && room.queue.length > 0) {
            room.playback.currentTrackId = room.queue[0].id;
            room.playback.positionSec = 0;
          }

          const label = msg.playlistTitle ? ` from "${msg.playlistTitle}"` : '';
          const sysMsg: ChatMessage = {
            id: 'qmany-' + Date.now(),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: `${client.userName || 'Listener'} queued ${addedCount || incoming.length} track(s)${label}`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(sysMsg);

          if (msg.playFirst && canUserControlPlayback(room, client.userId) && incoming.length > 0) {
            const first = incoming[0];
            const outgoingTrack = room.queue.find((t) => t.id === room.playback.currentTrackId);
            if (outgoingTrack && outgoingTrack.id !== first.id) {
              room.history.push(outgoingTrack);
              room.previousTrackVotes = {
                track: outgoingTrack,
                playedAt: Date.now(),
                votes: { fire: [], vibe: [], heavy: [], encore: [] },
              };
              broadcastToRoom(room.code, {
                type: 'history:updated',
                previousTrackVotes: room.previousTrackVotes,
              });
            }
            room.playback.currentTrackId = first.id;
            room.playback.positionSec = 0;
            room.playback.isPlaying = true;
            room.playback.lastUpdated = Date.now();
            room.playback.triggeredBy = {
              userId: client.userId || undefined,
              name: client.userName || 'DJ',
              action: 'track_change',
            };
            broadcastToRoom(room.code, {
              type: 'queue:updated',
              queue: room.queue,
              currentTrackId: room.playback.currentTrackId,
              message: sysMsg,
            });
            broadcastToRoom(room.code, {
              type: 'playback:sync',
              playback: room.playback,
            });
          } else {
            broadcastToRoom(room.code, {
              type: 'queue:updated',
              queue: room.queue,
              currentTrackId: room.playback.currentTrackId,
              message: sysMsg,
            });
          }
          break;
        }

        case 'playback:play_track_now': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          if (!canUserControlPlayback(room, client.userId)) {
            ws.send(JSON.stringify({ type: 'error', message: 'Full Access required to start or switch tracks.' }));
            return;
          }

          const track = msg.track;
          uploadedTracksMeta.set(track.id, track);

          const outgoingTrack = room.queue.find((t) => t.id === room.playback.currentTrackId);
          if (outgoingTrack && outgoingTrack.id !== track.id) {
            room.history.push(outgoingTrack);
            room.previousTrackVotes = {
              track: outgoingTrack,
              playedAt: Date.now(),
              votes: { fire: [], vibe: [], heavy: [], encore: [] },
            };
            broadcastToRoom(room.code, {
              type: 'history:updated',
              previousTrackVotes: room.previousTrackVotes,
            });
          }

          if (!room.queue.some((t) => t.id === track.id)) {
            room.queue.push(track);
          }

          room.playback.currentTrackId = track.id;
          room.playback.positionSec = 0;
          room.playback.isPlaying = true;
          room.playback.lastUpdated = Date.now();
          room.playback.triggeredBy = {
            userId: client.userId || undefined,
            name: client.userName || 'DJ',
            action: 'track_change',
          };

          const sysMsg: ChatMessage = {
            id: 'pnow-' + Date.now(),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: `${client.userName || 'DJ'} started playing "${track.title}" by ${track.artist}`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(sysMsg);

          broadcastToRoom(room.code, {
            type: 'queue:updated',
            queue: room.queue,
            currentTrackId: room.playback.currentTrackId,
          });
          broadcastToRoom(room.code, {
            type: 'playback:sync',
            playback: room.playback,
            message: sysMsg,
          });
          break;
        }

        case 'queue:remove': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          if (!canUserManageQueue(room, client.userId)) {
            ws.send(JSON.stringify({ type: 'error', message: 'Full Access required to remove tracks from the queue.' }));
            return;
          }

          room.queue = room.queue.filter(t => t.id !== msg.trackId);

          // If removed current playing track, advance
          if (room.playback.currentTrackId === msg.trackId) {
            room.playback.currentTrackId = room.queue.length > 0 ? room.queue[0].id : null;
            room.playback.positionSec = 0;
          }

          broadcastToRoom(room.code, {
            type: 'queue:updated',
            queue: room.queue,
            currentTrackId: room.playback.currentTrackId,
          });
          break;
        }

        case 'queue:clear': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          if (!canUserManageQueue(room, client.userId)) {
            ws.send(JSON.stringify({ type: 'error', message: 'Full Access required to clear the queue.' }));
            return;
          }

          const currentTrack = room.queue.find(t => t.id === room.playback.currentTrackId);
          room.queue = currentTrack ? [currentTrack] : [];

          const clearMsg: ChatMessage = {
            id: 'qclear-' + Date.now(),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: `${client.userName || 'Full Access Member'} cleared upcoming tracks from the queue`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(clearMsg);

          broadcastToRoom(room.code, {
            type: 'queue:updated',
            queue: room.queue,
            currentTrackId: room.playback.currentTrackId,
            message: clearMsg,
          });
          break;
        }

        case 'queue:reorder': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          if (!canUserManageQueue(room, client.userId)) {
            ws.send(JSON.stringify({ type: 'error', message: 'Full Access required to reorder the queue.' }));
            return;
          }

          const { fromIndex, toIndex } = msg;
          if (
            typeof fromIndex === 'number' &&
            typeof toIndex === 'number' &&
            fromIndex >= 0 &&
            fromIndex < room.queue.length &&
            toIndex >= 0 &&
            toIndex < room.queue.length &&
            fromIndex !== toIndex
          ) {
            const [movedTrack] = room.queue.splice(fromIndex, 1);
            room.queue.splice(toIndex, 0, movedTrack);

            broadcastToRoom(room.code, {
              type: 'queue:updated',
              queue: room.queue,
              currentTrackId: room.playback.currentTrackId,
            });
          }
          break;
        }

        case 'suggestion:add': {
          if (!client.roomCode || !client.userId) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;

          const newSug: SongSuggestion = {
            id: 'sug-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
            title: msg.title,
            artist: msg.artist,
            note: msg.note,
            trackId: msg.trackId,
            suggestedBy: {
              id: client.userId,
              name: client.userName || 'Anonymous',
            },
            votes: [client.userId], // self-upvote
            createdAt: Date.now(),
          };

          room.suggestions.push(newSug);

          const sysMsg: ChatMessage = {
            id: 'sugmsg-' + Date.now(),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: `${client.userName || 'Listener'} suggested "${msg.title}" by ${msg.artist}`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(sysMsg);

          broadcastToRoom(room.code, {
            type: 'suggestions:updated',
            suggestions: room.suggestions,
            message: sysMsg,
          });
          break;
        }

        case 'suggestion:vote': {
          if (!client.roomCode || !client.userId) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;

          const sug = room.suggestions.find(s => s.id === msg.suggestionId);
          if (sug) {
            const hasVoted = sug.votes.includes(client.userId);
            if (hasVoted) {
              sug.votes = sug.votes.filter(id => id !== client.userId);
            } else {
              sug.votes.push(client.userId);
            }

            // Auto-sort suggestions by vote count
            room.suggestions.sort((a, b) => b.votes.length - a.votes.length);

            broadcastToRoom(room.code, {
              type: 'suggestions:updated',
              suggestions: room.suggestions,
            });
          }
          break;
        }

        case 'suggestion:promote': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          if (!canUserManageQueue(room, client.userId)) {
            ws.send(JSON.stringify({ type: 'error', message: 'Full Access required to promote suggestions to the queue.' }));
            return;
          }

          const sug = room.suggestions.find(s => s.id === msg.suggestionId);
          if (!sug) return;

          // Check if suggestion links to an uploaded track or create track
          let trackToQueue: Track;
          if (sug.trackId && uploadedTracksMeta.has(sug.trackId)) {
            trackToQueue = uploadedTracksMeta.get(sug.trackId)!;
          } else {
            // Find in demo tracks or generate synthetic placeholder
            const foundDemo = demoTracksList.find(d => d.title.toLowerCase().includes(sug.title.toLowerCase()));
            if (foundDemo) {
              trackToQueue = foundDemo;
            } else {
              // Assign a demo stream
              trackToQueue = {
                id: 'promoted-' + sug.id,
                title: sug.title,
                artist: sug.artist,
                duration: 180,
                url: demoTracksList[0].url,
                uploaderName: sug.suggestedBy.name,
                uploadedAt: Date.now(),
              };
            }
          }

          if (!room.queue.some(t => t.id === trackToQueue.id)) {
            room.queue.push(trackToQueue);
          }

          // Remove from suggestions
          room.suggestions = room.suggestions.filter(s => s.id !== msg.suggestionId);

          const sysMsg: ChatMessage = {
            id: 'promote-' + Date.now(),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: `Suggestion "${sug.title}" was promoted to the queue with ${sug.votes.length} votes!`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(sysMsg);

          broadcastToRoom(room.code, {
            type: 'queue:updated',
            queue: room.queue,
            currentTrackId: room.playback.currentTrackId,
            message: sysMsg,
          });

          broadcastToRoom(room.code, {
            type: 'suggestions:updated',
            suggestions: room.suggestions,
          });
          break;
        }

        case 'chat:send': {
          if (!client.roomCode || !client.userId) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;

          const chatMsg: ChatMessage = {
            id: 'chat-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
            senderId: client.userId,
            senderName: client.userName || 'Anonymous',
            text: msg.text.trim(),
            timestamp: Date.now(),
            type: 'chat',
          };

          room.messages.push(chatMsg);
          // Keep max 200 messages
          if (room.messages.length > 200) {
            room.messages = room.messages.slice(-200);
          }

          broadcastToRoom(room.code, {
            type: 'chat:new_message',
            message: chatMsg,
          });
          break;
        }

        case 'chat:reaction': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;

          const now = Date.now();
          const reactionMsg: ChatMessage = {
            id: 'react-' + now + '-' + Math.random().toString(36).slice(2, 6),
            senderId: client.userId || 'anon',
            senderName: client.userName || 'Someone',
            text: msg.emoji,
            timestamp: now,
            type: 'reaction',
            reactionEmoji: msg.emoji,
          };

          room.messages.push(reactionMsg);
          if (room.messages.length > 200) {
            room.messages = room.messages.slice(-200);
          }

          broadcastToRoom(room.code, {
            type: 'chat:reaction_burst',
            id: reactionMsg.id,
            emoji: msg.emoji,
            senderId: reactionMsg.senderId,
            senderName: reactionMsg.senderName,
            timestamp: reactionMsg.timestamp,
          });
          break;
        }

        case 'chat:react': {
          if (!client.roomCode || !client.userId) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;

          const targetMsg = room.messages.find(m => m.id === msg.messageId);
          if (!targetMsg) return;

          if (!targetMsg.reactions) {
            targetMsg.reactions = {};
          }
          if (!targetMsg.reactions[msg.emoji]) {
            targetMsg.reactions[msg.emoji] = [];
          }

          const userList = targetMsg.reactions[msg.emoji];
          const hasReacted = userList.includes(client.userId);
          if (hasReacted) {
            targetMsg.reactions[msg.emoji] = userList.filter(id => id !== client.userId);
            if (targetMsg.reactions[msg.emoji].length === 0) {
              delete targetMsg.reactions[msg.emoji];
            }
          } else {
            userList.push(client.userId);
          }

          broadcastToRoom(room.code, {
            type: 'chat:messages_updated',
            messages: room.messages,
          });
          break;
        }

        case 'voice:join': {
          if (!client.roomCode || !client.userId) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;

          let peersMap = roomVoicePeers.get(client.roomCode);
          if (!peersMap) {
            peersMap = new Map();
            roomVoicePeers.set(client.roomCode, peersMap);
          }

          const voicePeer: VoicePeer = {
            id: client.userId,
            name: client.userName || 'Anonymous',
            avatarColor: client.avatarColor || '#00ff66',
            isMuted: false,
            isDeafened: false,
            isSpeaking: false,
          };
          peersMap.set(client.userId, voicePeer);

          // Send current voice peers in this room to the joining user
          const existingPeers = Array.from(peersMap.values()).filter(p => p.id !== client.userId);
          ws.send(JSON.stringify({
            type: 'voice:peers',
            peers: existingPeers,
          }));

          // Notify other participants in room
          const voiceChatMsg: ChatMessage = {
            id: 'vjoin-' + Date.now(),
            senderId: 'system',
            senderName: 'SYSTEM',
            text: `${client.userName || 'User'} connected to Dopamine Voice Call`,
            timestamp: Date.now(),
            type: 'system',
          };
          room.messages.push(voiceChatMsg);

          broadcastToRoom(room.code, {
            type: 'voice:peer_joined',
            peer: voicePeer,
            message: voiceChatMsg,
          }, ws);
          break;
        }

        case 'voice:leave': {
          if (!client.roomCode || !client.userId) return;
          const peersMap = roomVoicePeers.get(client.roomCode);
          if (peersMap && peersMap.has(client.userId)) {
            peersMap.delete(client.userId);
            const room = rooms.get(client.roomCode);
            const leaveMsg: ChatMessage = {
              id: 'vleave-' + Date.now(),
              senderId: 'system',
              senderName: 'SYSTEM',
              text: `${client.userName || 'User'} left the voice call`,
              timestamp: Date.now(),
              type: 'system',
            };
            if (room) room.messages.push(leaveMsg);

            broadcastToRoom(client.roomCode, {
              type: 'voice:peer_left',
              peerId: client.userId,
              peerName: client.userName || 'User',
              message: leaveMsg,
            });
          }
          break;
        }

        case 'voice:signal': {
          if (!client.roomCode || !client.userId) return;
          // Forward signaling message directly to targeted peer
          clients.forEach((c, targetWs) => {
            if (c.roomCode === client.roomCode && c.userId === msg.to && targetWs.readyState === WebSocket.OPEN) {
              targetWs.send(JSON.stringify({
                type: 'voice:signal',
                from: client.userId,
                signal: msg.signal,
              }));
            }
          });
          break;
        }

        case 'voice:state': {
          if (!client.roomCode || !client.userId) return;
          const peersMap = roomVoicePeers.get(client.roomCode);
          if (peersMap && peersMap.has(client.userId)) {
            const p = peersMap.get(client.userId)!;
            p.isMuted = msg.isMuted;
            p.isDeafened = msg.isDeafened;
            p.isSpeaking = msg.isSpeaking;

            broadcastToRoom(client.roomCode, {
              type: 'voice:peer_state',
              peerId: client.userId,
              isMuted: msg.isMuted,
              isDeafened: msg.isDeafened,
              isSpeaking: msg.isSpeaking,
            });
          }
          break;
        }

        case 'history:vote': {
          if (!client.roomCode || !client.userId) return;
          const room = rooms.get(client.roomCode);
          if (!room || !room.previousTrackVotes) return;

          const voteType = msg.reaction;
          const votes = room.previousTrackVotes.votes;

          // Toggle vote for this participant
          const list = votes[voteType];
          const idx = list.indexOf(client.userId);
          if (idx >= 0) {
            list.splice(idx, 1);
          } else {
            list.push(client.userId);
          }

          // If encore receives sufficient votes (>= 2 or >= half the participants), re-queue track!
          let encoreMsg: ChatMessage | undefined;
          if (voteType === 'encore' && votes.encore.length >= Math.min(2, Math.max(1, room.users.length))) {
            const encoreTrack = room.previousTrackVotes.track;
            if (!room.queue.some(t => t.id === encoreTrack.id)) {
              room.queue.splice(1, 0, encoreTrack); // place next in line
              encoreMsg = {
                id: 'encore-' + Date.now(),
                senderId: 'system',
                senderName: 'SYSTEM',
                text: `🔥 ENCORE UNLOCKED! "${encoreTrack.title}" re-queued by community vote!`,
                timestamp: Date.now(),
                type: 'system',
              };
              room.messages.push(encoreMsg);
              broadcastToRoom(room.code, {
                type: 'queue:updated',
                queue: room.queue,
                currentTrackId: room.playback.currentTrackId,
                message: encoreMsg,
              });
            }
          }

          broadcastToRoom(room.code, {
            type: 'history:updated',
            previousTrackVotes: room.previousTrackVotes,
            message: encoreMsg,
          });
          break;
        }

        case 'ping': {
          ws.send(JSON.stringify({
            type: 'pong',
            clientTime: (msg as any).clientTime || Date.now(),
            serverTime: Date.now(),
          }));
          break;
        }
      }
    } catch (e) {
      console.error('WS message handling error:', e);
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
    if (Array.from(clients.values()).some(other => other.roomCode === client.roomCode && other.userId === client.userId && client.userId)) return;
    if (client.roomCode && client.userId) {
      // Clean up voice peers if connected
      const peersMap = roomVoicePeers.get(client.roomCode);
      if (peersMap && peersMap.has(client.userId)) {
        peersMap.delete(client.userId);
        broadcastToRoom(client.roomCode, {
          type: 'voice:peer_left',
          peerId: client.userId,
          peerName: client.userName || 'User',
        });
      }

      const room = rooms.get(client.roomCode);
      if (room) {
        const departingUserId = client.userId;
        room.users = room.users.filter(u => u.id !== departingUserId);
        const hadPendingReq = room.uploadRequests.some(r => r.userId === departingUserId);
        if (hadPendingReq) {
          room.uploadRequests = room.uploadRequests.filter(r => r.userId !== departingUserId);
          broadcastToRoom(room.code, {
            type: 'room:permissions',
            hostId: room.hostId,
            uploadAllowedUserIds: room.uploadAllowedUserIds,
            uploadRequests: room.uploadRequests,
            users: room.users,
          });
        }
        const leaveMsg: ChatMessage = {
          id: 'leave-' + Date.now(),
          senderId: 'system',
          senderName: 'SYSTEM',
          text: `${client.userName || 'User'} disconnected`,
          timestamp: Date.now(),
          type: 'system',
        };
        room.messages.push(leaveMsg);

        // If the Admin Host disconnected, allow a 10s grace period for mobile/tab reconnects before reassigning
        if (room.hostId === departingUserId) {
          const roomCodeKey = room.code;
          const prevTimer = hostDisconnectTimers.get(roomCodeKey);
          if (prevTimer) clearTimeout(prevTimer);

          const timer = setTimeout(() => {
            hostDisconnectTimers.delete(roomCodeKey);
            const r = rooms.get(roomCodeKey);
            if (!r) return;
            if (!r.users.some(u => u.id === r.hostId)) {
              if (r.users.length > 0) {
                r.hostId = r.users[0].id;
                r.uploadRequests = r.uploadRequests.filter(req => req.userId !== r.hostId);
                syncRoomUserPermissions(r);
                const newHost = r.users[0];
                const hostMsg: ChatMessage = {
                  id: 'host-xfer-' + Date.now(),
                  senderId: 'system',
                  senderName: 'SYSTEM',
                  text: `${newHost.name} is now the Admin Host`,
                  timestamp: Date.now(),
                  type: 'system',
                };
                r.messages.push(hostMsg);
                broadcastToRoom(r.code, {
                  type: 'room:permissions',
                  hostId: r.hostId,
                  uploadAllowedUserIds: r.uploadAllowedUserIds,
                  uploadRequests: r.uploadRequests,
                  users: r.users,
                  message: hostMsg,
                });
              } else {
                r.hostId = 'system';
              }
            }
          }, 10000);
          hostDisconnectTimers.set(roomCodeKey, timer);
        }

        broadcastToRoom(room.code, {
          type: 'user:left',
          userId: departingUserId,
          userName: client.userName || 'User',
          message: leaveMsg,
        });
      }
    }
    clients.delete(ws);
  });
});

// ================= VITE DEV MIDDLEWARES / STATIC PROD =================

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  // Allow up to 30 minutes for large 500MB song uploads
  server.requestTimeout = 30 * 60 * 1000;
  server.headersTimeout = 60 * 1000;

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[DOPAMINE TUNES PARTY SERVER] Online on port ${PORT} (HTTP, WebSocket & Voice WebRTC)`);
  });

  // Periodic authoritative sync heartbeat every 2 seconds for active rooms
  setInterval(() => {
    const now = Date.now();
    rooms.forEach((room) => {
      if (room.playback.isPlaying && room.playback.currentTrackId) {
        const elapsed = (now - room.playback.lastUpdated) / 1000;
        const positionSec = room.playback.positionSec + elapsed * (room.playback.playbackRate || 1.0);

        // Auto-advance if track duration exceeded
        const currentTrack = room.queue.find(t => t.id === room.playback.currentTrackId);
        if (currentTrack && currentTrack.duration > 0 && positionSec >= currentTrack.duration) {
          let queueChanged = false;
          if (currentTrack.isQueued) {
            room.queue = room.queue.filter(t => t.id !== currentTrack.id);
            queueChanged = true;
          }

          const nextQueuedTrack = room.queue.find(t => t.isQueued && t.id !== currentTrack.id);
          const nextTrack =
            nextQueuedTrack ||
            findNextPlaylistTrack(room.queue, currentTrack.id) ||
            room.queue[0] ||
            null;

          if (!nextTrack) {
            room.playback.isPlaying = false;
            room.playback.currentTrackId = null;
            room.playback.positionSec = 0;
            room.playback.lastUpdated = now;
            if (queueChanged) {
              broadcastToRoom(room.code, {
                type: 'queue:updated',
                queue: room.queue,
                currentTrackId: null,
              });
            }
            broadcastToRoom(room.code, {
              type: 'playback:sync',
              playback: room.playback,
            });
            return;
          }

          // Record previous track for rating / voting
          room.history.push(currentTrack);
          room.previousTrackVotes = {
            track: currentTrack,
            playedAt: now,
            votes: { fire: [], vibe: [], heavy: [], encore: [] },
          };
          broadcastToRoom(room.code, {
            type: 'history:updated',
            previousTrackVotes: room.previousTrackVotes,
          });

          room.playback.currentTrackId = nextTrack.id;
          room.playback.positionSec = 0;
          room.playback.isPlaying = true;
          room.playback.lastUpdated = now;
          room.playback.triggeredBy = {
            name: 'SYSTEM',
            action: 'track_end',
          };

          const autoMsg: ChatMessage = {
            id: 'auto-' + now,
            senderId: 'system',
            senderName: 'SYSTEM',
            text: `Track finished. Stream advanced to "${nextTrack.title}"`,
            timestamp: now,
            type: 'system',
          };
          room.messages.push(autoMsg);

          if (queueChanged) {
            broadcastToRoom(room.code, {
              type: 'queue:updated',
              queue: room.queue,
              currentTrackId: room.playback.currentTrackId,
            });
          }

          broadcastToRoom(room.code, {
            type: 'playback:sync',
            playback: room.playback,
            message: autoMsg,
          });
          return;
        }

        broadcastToRoom(room.code, {
          type: 'playback:heartbeat',
          positionSec,
          timestamp: now,
        });
      }
    });
  }, 2000);
}

startServer();
