import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

function silentWav(): Buffer {
  const samples = 44100;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(44100, 24);
  wav.writeUInt32LE(88200, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  return wav;
}

async function freePort(): Promise<number> {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  return address.port;
}

function waitMessage(socket: WebSocket, type: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error(`Timed out waiting for ${type}`)), 8000);
    const onMessage = (data: WebSocket.RawData) => {
      const message = JSON.parse(data.toString());
      if (message.type === type) finish(null, message);
    };
    const onClose = () => finish(new Error('Socket closed'));
    function finish(error: Error | null, message?: any) {
      clearTimeout(timer);
      socket.off('message', onMessage);
      socket.off('close', onClose);
      if (error) reject(error); else resolve(message);
    }
    socket.on('message', onMessage);
    socket.once('close', onClose);
  });
}

test('room sessions, permissions, playback sync and audio ranges', { timeout: 60000 }, async () => {
  const port = await freePort();
  const uploads = await mkdtemp(path.join(tmpdir(), 'dopamine-smoke-'));
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: { ...process.env, PORT: String(port), NODE_ENV: 'production', UPLOADS_DIR: uploads },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  server.stdout.on('data', data => { output += data; });
  server.stderr.on('data', data => { output += data; });
  const sockets: WebSocket[] = [];
  try {
    let ready = false;
    for (let i = 0; i < 200; i++) {
      if (server.exitCode !== null) throw new Error(output);
      try {
        const response = await fetch(`${base}/api/demo-tracks`);
        if (response.ok) { ready = true; break; }
      } catch { /* Wait for server startup. */ }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert(ready, output);
    const demos = await (await fetch(`${base}/api/demo-tracks`)).json() as { tracks: { id: string }[] };
    assert(demos.tracks.length > 0);
    const audio = await fetch(`${base}/api/audio/${demos.tracks[0].id}`, { headers: { Range: 'bytes=0-43' } });
    assert.equal(audio.status, 206);
    assert.equal(audio.headers.get('content-type'), 'audio/ogg');
    assert.equal((await audio.arrayBuffer()).byteLength, 44);
    assert.equal((await fetch(`${base}/api/audio/${demos.tracks[0].id}`, { headers: { Range: 'bytes=999999999-' } })).status, 416);
    assert.equal((await fetch(`${base}/api/upload`, { method: 'POST' })).status, 401);

    async function connect() {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      sockets.push(socket);
      await once(socket, 'open');
      return socket;
    }
    const roomCode = 'SMOKE-TEST';
    const hostSecret = randomBytes(32).toString('hex');
    const host = await connect();
    const hostInit = waitMessage(host, 'room:init');
    host.send(JSON.stringify({ type: 'join', roomCode, sessionSecret: hostSecret,
      user: { id: 'host-test', name: 'Host', avatarColor: '#00ff66' } }));
    assert.equal((await hostInit).state.hostId, 'host-test');

    const impostor = await connect();
    const rejected = once(impostor, 'close');
    impostor.send(JSON.stringify({ type: 'join', roomCode, sessionSecret: randomBytes(32).toString('hex'),
      user: { id: 'host-test', name: 'Impostor', avatarColor: '#00ff66' } }));
    assert.equal((await rejected)[0], 1008);

    const guest = await connect();
    const guestSecret = randomBytes(32).toString('hex');
    const guestInit = waitMessage(guest, 'room:init');
    guest.send(JSON.stringify({ type: 'join', roomCode, sessionSecret: guestSecret,
      user: { id: 'guest-test', name: 'Guest', avatarColor: '#00ff66', accessTier: 'full' } }));
    const state = (await guestInit).state;
    assert.equal(state.users.find((u: any) => u.id === 'guest-test').accessTier, 'partial');
    const denied = waitMessage(guest, 'error');
    guest.send(JSON.stringify({ type: 'playback:play', positionSec: 0 }));
    await denied;
    const sync = waitMessage(guest, 'playback:sync');
    host.send(JSON.stringify({ type: 'playback:play', positionSec: 2 }));
    assert.equal((await sync).playback.positionSec, 2);

    const hostPeers = waitMessage(host, 'voice:peers');
    host.send(JSON.stringify({ type: 'voice:join' }));
    assert.equal((await hostPeers).peers.length, 0);
    const guestPeers = waitMessage(guest, 'voice:peers');
    const joined = waitMessage(host, 'voice:peer_joined');
    guest.send(JSON.stringify({ type: 'voice:join' }));
    assert.equal((await guestPeers).peers[0].id, 'host-test');
    assert.equal((await joined).peer.id, 'guest-test');
    const signal = waitMessage(guest, 'voice:signal');
    host.send(JSON.stringify({ type: 'voice:signal', to: 'guest-test', signal: { type: 'offer', sdp: 'test' } }));
    assert.equal((await signal).from, 'host-test');

    const form = new FormData();
    form.append('audio', new Blob([new Uint8Array(silentWav())], { type: 'audio/wav' }), 'sample.wav');
    form.append('roomCode', roomCode);
    form.append('autoQueue', 'true');
    const upload = await fetch(`${base}/api/upload`, { method: 'POST', headers: { 'X-Party-Session': hostSecret }, body: form });
    assert.equal(upload.status, 200);
    const result = await upload.json() as { track: { uploaderId: string; url: string; mimeType: string; sizeBytes: number } };
    assert.equal(result.track.uploaderId, 'host-test');
    assert.equal(result.track.mimeType, 'audio/ogg');
    assert(result.track.sizeBytes < silentWav().length);
    assert.equal((await fetch(`${base}${result.track.url}`)).status, 200);
    const permissions = waitMessage(guest, 'room:permissions');
    host.send(JSON.stringify({ type: 'host:set_upload_access', targetUserId: 'guest-test', allowed: false }));
    await permissions;
    const deniedForm = new FormData();
    deniedForm.append('audio', new Blob(['RIFF'], { type: 'audio/wav' }), 'sample.wav');
    deniedForm.append('roomCode', roomCode);
    deniedForm.append('uploaderId', 'host-test');
    assert.equal((await fetch(`${base}/api/upload`, {
      method: 'POST', headers: { 'X-Party-Session': guestSecret }, body: deniedForm,
    })).status, 403);
  } finally {
    for (const socket of sockets) socket.terminate();
    if (server.exitCode === null) {
      const exited = once(server, 'exit');
      server.kill();
      await exited;
    }
    await rm(uploads, { recursive: true, force: true });
  }
});
