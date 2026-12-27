# Dopamine Tunes Party

A browser-based music party app for synchronized listening and voice rooms.
Create a room, share its code or QR invite, and listen together.

- [Open the live app](https://dopamine-tunes-party.onrender.com/)
- [GitHub repository](https://github.com/xfuzzx/Dopamine-Tunes-Party)
- [Privacy and data handling](PRIVACY.md)
- [Network and room protocol](PROTOCOL.md)
- [Audio encoding](AUDIO.md)

## Features

- Shared playback, seeking, track changes and queue management with host-controlled permissions
- Room codes, invite links and QR/barcode passes
- Room chat, reactions, song suggestions and voting
- Browser microphone voice rooms using WebRTC
- Audio uploads with permission controls and music search for YouTube, Audius and Internet Archive
- Melting Tapes library integration and built-in demo tracks
- Audio visualizers and keyboard playback controls
- Opus compression for new lossless uploads and demo tracks

## Run locally

Use Node.js 22 and npm. From the repository directory, run

```sh
npm install --no-package-lock
npm run dev
```

Open `http://localhost:3000`. Set `PORT` to change the listening port.
For a production build, run

```sh
npm run build
```

Then set `NODE_ENV=production` in your environment and run `npm start`.
The server serves both the web interface and WebSocket endpoint on the same port.

## Checks

```sh
npm run lint
npm test
npm run build
```

The smoke test starts a temporary local server and checks room sessions,
permissions, playback messaging, voice signaling, uploads and audio ranges.
FFmpeg is bundled for supported platforms. For public hosting, use a maintained
FFmpeg with libopus and set `FFMPEG_PATH` to its executable. See [AUDIO.md](AUDIO.md).

## Hosting

The [Render Blueprint](render.yaml) specifies one Free Node web service.
Use [Deploy to Render](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2Fxfuzzx%2FDopamine-Tunes-Party)
to review the configuration in your own Render account. Free services can sleep
and have usage limits. Local uploads and in-memory room state may be lost on
restart or when the service sleeps. Check current Render limits before deploying.

## Responsible use

Only upload or stream material you have permission to use. Room codes are
shareable identifiers and uploaded audio URLs are accessible to anyone with
the URL. Read the [privacy notes](PRIVACY.md) before sharing sensitive material.
Report security concerns without posting credentials or private data publicly.
See [SECURITY.md](SECURITY.md).
