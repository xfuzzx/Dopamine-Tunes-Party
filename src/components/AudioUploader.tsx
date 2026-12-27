import React, { useState, useRef } from 'react';
import { Upload, Music, Check, AlertCircle, Plus, Disc, Sparkles } from 'lucide-react';
import { Track } from '../types/index.ts';
import { getSessionSecret } from '../services/session.ts';

interface AudioUploaderProps {
  roomCode: string;
  userName: string;
  onTrackUploaded: (track: Track, autoQueue: boolean) => void;
  onSuggestTrack: (track: Track) => void;
}

export const AudioUploader: React.FC<AudioUploaderProps> = ({
  roomCode,
  userName,
  onTrackUploaded,
  onSuggestTrack,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState<string>('');
  const [artist, setArtist] = useState<string>('');
  const [duration, setDuration] = useState<number>(180);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [autoQueue, setAutoQueue] = useState<boolean>(true);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [uploadedSessionTracks, setUploadedSessionTracks] = useState<Track[]>([]);

  const handleFileSelect = (file: File) => {
    if (!file.type.startsWith('audio/') && !/\.(mp3|wav|ogg|flac|m4a|aac)$/i.test(file.name)) {
      setStatusMessage({ type: 'error', text: 'Unsupported format. Please upload MP3, WAV, OGG, or FLAC.' });
      return;
    }

    setSelectedFile(file);
    setStatusMessage(null);

    // Auto populate clean title from filename
    const cleanName = file.name.replace(/\.[^/.]+$/, '');
    setTitle(cleanName);
    setArtist(userName || 'Anonymous Artist');

    // Extract exact duration via temporary audio object
    try {
      const url = URL.createObjectURL(file);
      const audio = new Audio(url);
      audio.addEventListener('loadedmetadata', () => {
        if (audio.duration && !isNaN(audio.duration) && isFinite(audio.duration)) {
          setDuration(Math.round(audio.duration));
        }
        URL.revokeObjectURL(url);
      });
    } catch (e) {
      // fallback duration
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };

  const handleUpload = async () => {
    if (!selectedFile) return;

    setIsUploading(true);
    setUploadProgress(20);
    setStatusMessage(null);

    const formData = new FormData();
    formData.append('audio', selectedFile);
    formData.append('title', title.trim() || selectedFile.name);
    formData.append('artist', artist.trim() || userName || 'Local Artist');
    formData.append('duration', duration.toString());
    formData.append('uploaderName', userName || 'Listener');
    formData.append('roomCode', roomCode);
    formData.append('autoQueue', String(autoQueue));

    try {
      // Emulate upload progress
      const progressTimer = setInterval(() => {
        setUploadProgress((p) => (p < 85 ? p + 15 : p));
      }, 150);

      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: { 'X-Party-Session': getSessionSecret() },
        body: formData,
      });

      clearInterval(progressTimer);

      if (!res.ok) {
        throw new Error(`Upload failed with status ${res.status}`);
      }

      const data = await res.json();
      setUploadProgress(100);

      if (data.success && data.track) {
        setStatusMessage({
          type: 'success',
          text: `"${data.track.title}" uploaded ${autoQueue ? '& added to room stream!' : 'successfully!'}`,
        });
        setUploadedSessionTracks((prev) => [data.track, ...prev]);
        onTrackUploaded(data.track, autoQueue);

        // Reset inputs
        setSelectedFile(null);
        setTitle('');
        setArtist('');
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      } else {
        throw new Error(data.error || 'Server error uploading track');
      }
    } catch (err: any) {
      console.error('Upload error:', err);
      setStatusMessage({ type: 'error', text: err.message || 'Error uploading file' });
    } finally {
      setIsUploading(false);
      setTimeout(() => setUploadProgress(0), 1000);
    }
  };

  return (
    <div className="bg-[#0b0e12] border border-[#00ff66]/30 rounded-xl p-4 md:p-6 shadow-[0_0_20px_rgba(0,255,102,0.08)] flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <Upload className="w-4 h-4 text-[#00ff66]" />
          <h3 className="font-mono text-sm md:text-base font-bold text-white tracking-wide">
            UPLOAD & STREAM AUDIO
          </h3>
        </div>
        <span className="text-[11px] font-mono text-slate-400">
          MP3 · WAV · FLAC · OGG · M4A
        </span>
      </div>

      {/* Drag & Drop Zone */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        className={`cursor-pointer border-2 border-dashed rounded-lg p-6 text-center transition-all flex flex-col items-center justify-center gap-2.5 ${
          isDragging
            ? 'border-[#00ff66] bg-[#00ff66]/10 shadow-[0_0_20px_rgba(0,255,102,0.25)]'
            : 'border-[#00ff66]/30 hover:border-[#00ff66]/70 bg-[#060709]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a"
          onChange={(e) => e.target.files?.[0] && handleFileSelect(e.target.files[0])}
          className="hidden"
        />

        <div className="w-10 h-10 rounded-full bg-[#00ff66]/10 border border-[#00ff66]/40 flex items-center justify-center text-[#00ff66]">
          <Music className="w-5 h-5" />
        </div>

        {selectedFile ? (
          <div className="flex flex-col items-center">
            <span className="font-mono text-xs text-[#00ff66] font-bold truncate max-w-xs">
              {selectedFile.name}
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              {(selectedFile.size / (1024 * 1024)).toFixed(1)} MB · Click or drop another to replace
            </span>
          </div>
        ) : (
          <div className="flex flex-col items-center">
            <span className="font-mono text-xs text-white font-medium">
              Drag and drop your audio track here, or <span className="text-[#00ff66] underline">browse</span>
            </span>
            <span className="text-[11px] font-mono text-slate-500 mt-1">
              Supports up to 50MB per track · Instant synchronized streaming
            </span>
          </div>
        )}
      </div>

      {/* Track Metadata Inputs when file selected */}
      {selectedFile && (
        <div className="flex flex-col gap-3 p-3.5 bg-[#060709] border border-[#00ff66]/20 rounded-lg">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-mono text-slate-400 mb-1">TRACK TITLE</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Track name"
                className="w-full bg-[#0c0e12] border border-slate-700 focus:border-[#00ff66] rounded px-3 py-1.5 text-xs font-mono text-white outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-mono text-slate-400 mb-1">ARTIST</label>
              <input
                type="text"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                placeholder="Artist name"
                className="w-full bg-[#0c0e12] border border-slate-700 focus:border-[#00ff66] rounded px-3 py-1.5 text-xs font-mono text-white outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 pt-1">
            <label className="flex items-center gap-2 text-xs font-mono text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoQueue}
                onChange={(e) => setAutoQueue(e.target.checked)}
                className="accent-[#00ff66] rounded cursor-pointer"
              />
              <span>Add directly to room queue & stream</span>
            </label>

            <button
              onClick={handleUpload}
              disabled={isUploading}
              className="px-4 py-2 bg-[#00ff66] hover:bg-[#33ff85] text-[#060709] font-mono text-xs font-bold rounded shadow-[0_0_12px_rgba(0,255,102,0.3)] transition-all flex items-center gap-1.5 disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{isUploading ? 'STREAMING UPLOAD...' : 'UPLOAD & STREAM'}</span>
            </button>
          </div>

          {/* Progress Bar */}
          {isUploading && (
            <div className="w-full bg-slate-900 h-1.5 rounded overflow-hidden mt-1">
              <div
                className="bg-[#00ff66] h-full shadow-[0_0_8px_#00ff66] transition-all duration-200"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          )}
        </div>
      )}

      {/* Status Notifications */}
      {statusMessage && (
        <div
          className={`px-3 py-2 rounded text-xs font-mono flex items-center gap-2 ${
            statusMessage.type === 'success'
              ? 'bg-[#00ff66]/15 border border-[#00ff66]/50 text-[#00ff66]'
              : 'bg-red-950/40 border border-red-500/50 text-red-300'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <Check className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Session Uploads Library */}
      {uploadedSessionTracks.length > 0 && (
        <div className="flex flex-col gap-2 pt-2 border-t border-[#00ff66]/15">
          <span className="text-[11px] font-mono text-slate-400">UPLOADED IN THIS SESSION:</span>
          <div className="flex flex-col gap-1.5 max-h-36 overflow-y-auto pr-1">
            {uploadedSessionTracks.map((tr) => (
              <div
                key={tr.id}
                className="flex items-center justify-between gap-2 p-2 rounded bg-[#060709] border border-slate-800 hover:border-[#00ff66]/30 text-xs font-mono"
              >
                <div className="truncate">
                  <span className="text-white font-bold">{tr.title}</span>
                  <span className="text-slate-500 ml-2">by {tr.artist}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => onTrackUploaded(tr, true)}
                    className="px-2 py-0.5 bg-[#00ff66]/15 hover:bg-[#00ff66]/30 border border-[#00ff66]/50 text-[#00ff66] rounded text-[10px]"
                    title="Queue into room playlist"
                  >
                    + QUEUE
                  </button>
                  <button
                    onClick={() => onSuggestTrack(tr)}
                    className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-[10px]"
                    title="Submit as song suggestion"
                  >
                    SUGGEST
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
