# Privacy and data handling

This describes the current app implementation. The hosting operator and
external music services may have their own policies and retention practices.

## What the app handles

- The browser stores a generated user ID and session secret, display name,
  avatar color, access preference and up to eight recent room codes in local
  storage. The session secret is sent to the server when joining and when
  authorizing uploads. Do not share it.
- Room members can see display names, room activity, chat messages, reactions,
  suggestions, queue and playback information. The server keeps room state and
  messages in memory while it runs.
- Uploaded audio is stored on the server filesystem. New WAV, FLAC and AIFF
  uploads are converted to stereo Opus. The server does not retain the original
  after successful conversion. Anyone with an uploaded audio URL can request it.
- Voice uses browser microphone permission and WebRTC peer connections. Peers
  may learn network addresses through connection negotiation. Google and Twilio
  STUN servers are configured for connection discovery. Voice signaling passes
  through the app server.
- Music searches can send search terms to YouTube Music, Audius and Internet
  Archive through the server. YouTube playback uses the YouTube player.
  The Melting Tapes library is fetched from GitHub Pages when selected.
  External media and artwork may be loaded from third-party services.

## Access and protection

The public deployment uses HTTPS and secure WebSockets. The server checks
session secrets and room permissions for protected actions such as uploads.
Room codes and invite links can be shared or guessed. They do not provide
private, account-based access. Chat is processed by the server and is not
end-to-end encrypted by the app. WebRTC encrypts media in transit between peers.

Avoid posting sensitive information or confidential audio. Hosting providers
may process connection metadata and logs. No fixed retention period or
permanent storage is guaranteed by this app.

## Your controls

Use a pseudonym if desired, share room links only with intended participants,
and leave voice to stop the app's microphone stream. Browser settings can
revoke microphone permission. Clearing this site's browser data removes the
locally saved identity and recent rooms and may prevent session recovery.
It does not delete copies already received by other participants or hosting logs.

The app does not currently offer a self-service server-side data deletion
request or a privacy dashboard. Operators should establish their own retention
and contact procedures before hosting for a wider audience.
