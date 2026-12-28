# Network and room protocol

## Transport

The Node server serves HTTP and the WebSocket endpoint `/ws` on the same
origin. HTTPS deployments use `wss://`. The client sends JSON messages and
reconnects after unexpected disconnection. The browser sends a clock ping
every five seconds to estimate server time for synchronized playback.

## Joining and permissions

The first WebSocket message is `join` with a room code, user information and
the browser's 32-byte random session secret encoded as 64 hexadecimal characters.
The secret is stored locally and must match for the same user ID on reconnect.
It is not included in invite links. The server sends `room:init` and
`room:permissions` messages. Host and access-tier checks govern room actions.
Room codes alone are not private credentials.

## Messages

The message types are defined in [src/types/index.ts](src/types/index.ts).
Client messages include

- `playback:play`, `playback:pause`, `playback:seek`, `playback:set_track`,
  `playback:next` and `playback:prev` for synchronized playback
- `queue:add`, `queue:add_many`, `queue:remove`, `queue:clear` and
  `queue:reorder` for queue changes
- `chat:send`, `chat:reaction`, `chat:react`, `suggestion:add` and
  `suggestion:vote` for room interaction
- `host:set_user_access_tier`, `host:set_upload_access` and
  `host:respond_upload_request` for permission management
- `voice:join`, `voice:leave`, `voice:signal` and `voice:state` for
  voice discovery, WebRTC signaling and status
- `ping` for clock synchronization

The server validates actions and broadcasts relevant state changes to room
participants. WebRTC carries voice media between peers where connectivity
allows; the WebSocket server relays signaling. No TURN relay is configured.

## HTTP endpoints

- `GET /api/demo-tracks` returns an empty list for older clients.
- `GET /api/audio/:id` serves audio with byte-range support.
- `POST /api/upload` accepts multipart audio and room metadata with the
  `X-Party-Session` header. The server checks the connected session and room
  upload permission.
- `GET /api/music/search` and `GET /api/music/playlist` query music sources.
- `GET /api/stream/audius/:id` and `GET /api/stream/archive/:identifier`
  proxy supported remote audio.
- `GET /api/rooms/:code` returns basic room information.

The server maintains room state in memory. A restart can clear rooms and
uploaded files on ephemeral hosting. This protocol is intended for the app's
own client and is not a versioned public API.
