# Audio bandwidth

New WAV, FLAC and AIFF uploads are encoded as stereo
Ogg Opus at 48 kHz, with a 160 kbps variable bitrate. Existing MP3, AAC,
M4A, Ogg and Opus uploads are served unchanged to avoid a second lossy
encoding. Previously stored WAV files are unchanged.

At the target bitrate, one hour uses about 72 MB per listener, compared with
about 318 MB for 44.1 kHz 16-bit mono WAV or 635 MB for stereo WAV.
Actual usage varies with the audio and protocol overhead. Opus is lossy,
so keep the original files for archival use. Multichannel inputs are
downmixed to stereo.

The server uses the bundled FFmpeg binary by default. For public hosting,
prefer a maintained, patched FFmpeg installation with libopus support and
set FFMPEG_PATH to its executable. Uploaded lossless files are replaced
with their encoded copies after successful conversion. Conversion errors
are reported to the uploader. Rooms start without sample songs. YouTube
uses its embedded player and is not converted or downloaded.

Audio playback requires a browser with Ogg Opus support. Test the browsers
used by your group before deployment. Hosting disk and bandwidth limits
still apply.
