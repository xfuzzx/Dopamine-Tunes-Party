import React, { useState, useMemo } from 'react';
import { ProjectLinks } from './ProjectLinks.tsx';
import {
  ArrowRight,
  Copy,
  Check,
  Share2,
  Clock,
  Shuffle,
  Trash2,
  User,
  Link2,
  Sparkles,
  Zap,
  ShieldCheck,
  QrCode,
} from 'lucide-react';
import { MusicPartyIcon } from './MusicPartyIcon.tsx';
import { RoomBarcode } from './RoomBarcode.tsx';
import {
  generateAbstractAudioUsername,
  generateAbstractRoomCode,
} from '../utils/audioThemeGenerator.ts';
import { RoomAccessTier } from '../types/index.ts';

export interface RecentParty {
  code: string;
  lastEnteredAt: number;
}

interface PartyLoginPageProps {
  initialPartyNumber?: string;
  userName: string;
  recentParties: RecentParty[];
  initialAccessTier?: RoomAccessTier;
  onEnterParty: (partyNumber: string, updatedUserName?: string, accessTier?: RoomAccessTier) => void;
  onRemoveRecentParty: (partyNumber: string) => void;
  onClearRecentParties: () => void;
}

function normalizePartyInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Support pasting a full invite URL such as https://host/?room=NEON-808
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('?room=')) {
    try {
      const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://dummy.local/${trimmed.replace(/^\/+/, '')}`);
      const roomParam = parsed.searchParams.get('room');
      if (roomParam) {
        return roomParam.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
      }
    } catch {
      // Fallback to direct normalization below
    }
  }

  return trimmed.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
}

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  return `${diffDays}d ago`;
}

export const PartyLoginPage: React.FC<PartyLoginPageProps> = ({
  initialPartyNumber = '',
  userName = '',
  recentParties,
  initialAccessTier = 'partial',
  onEnterParty,
  onRemoveRecentParty,
  onClearRecentParties,
}) => {
  const [partyInput, setPartyInput] = useState<string>(
    initialPartyNumber || ''
  );
  const [nameInput, setNameInput] = useState<string>(
    userName || ''
  );
  const [selectedTier, setSelectedTier] = useState<RoomAccessTier>(initialAccessTier);
  const [copiedTarget, setCopiedTarget] = useState<'link' | string | null>(null);
  const [errorText, setErrorText] = useState<string>('');
  const [lastRandomized, setLastRandomized] = useState<string | null>(null);

  const normalizedCode = useMemo(() => normalizePartyInput(partyInput), [partyInput]);

  const shareUrl = useMemo(() => {
    const codeForLink = normalizedCode || 'PARTY-808';
    return `${window.location.origin}/?room=${encodeURIComponent(codeForLink)}`;
  }, [normalizedCode]);

  const handleCopyLink = async (code?: string) => {
    const targetCode = code ? normalizePartyInput(code) : normalizedCode;
    if (!targetCode) {
      setErrorText('Enter a party number first to generate a share link.');
      return;
    }
    const url = `${window.location.origin}/?room=${encodeURIComponent(targetCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedTarget(code ? targetCode : 'link');
      setTimeout(() => setCopiedTarget(null), 2200);
    } catch {
      setErrorText('Clipboard access unavailable. Copy the link from the box manually.');
    }
  };

  const handleNativeShare = async () => {
    if (!normalizedCode) {
      setErrorText('Enter a party number first to share.');
      return;
    }
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Dopamine tunes Party',
          text: `Join my Dopamine tunes Party room: ${normalizedCode}`,
          url: shareUrl,
        });
        return;
      } catch {
        // User cancelled or share failed; fall back to copy
      }
    }
    handleCopyLink();
  };

  const handleRandomizeAll = () => {
    const newName = generateAbstractAudioUsername();
    const newRoom = generateAbstractRoomCode();
    setNameInput(newName);
    setPartyInput(newRoom);
    setErrorText('');
    setLastRandomized(`${newName} · ${newRoom}`);
  };

  const handleRandomizeNameOnly = () => {
    const newName = generateAbstractAudioUsername();
    setNameInput(newName);
    setErrorText('');
  };

  const handleRandomizeRoomOnly = () => {
    const newRoom = generateAbstractRoomCode();
    setPartyInput(newRoom);
    setErrorText('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!normalizedCode) {
      setErrorText('Please enter a party number or paste a share link.');
      return;
    }
    setErrorText('');
    onEnterParty(normalizedCode, nameInput.trim() || undefined, selectedTier);
  };

  const handleQuickRecentJoin = (code: string) => {
    setErrorText('');
    onEnterParty(code, nameInput.trim() || undefined, selectedTier);
  };

  return (
    <div className="min-h-screen gritty-bg text-slate-100 flex flex-col selection:bg-[#00ff66]/30 selection:text-[#00ff66]">
      {/* Clean Single-Row Brand Header with Custom Music-Party Icon */}
      <header className="border-b border-[#00ff66]/20 bg-[#060709]/88 backdrop-blur-md px-4 sm:px-6 md:px-10 py-3.5 sticky top-0 z-20 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.85)]">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#00ff66]/10 border border-[#00ff66]/70 flex items-center justify-center text-[#00ff66] shadow-[0_0_14px_rgba(0,255,102,0.22),inset_0_1px_0_rgba(255,255,255,0.08)] shrink-0">
              <MusicPartyIcon size={22} className="w-5 h-5 text-[#00ff66]" />
            </div>
            <span className="font-mono text-base sm:text-lg font-extrabold tracking-wider text-white whitespace-nowrap truncate">
              DOPAMINE <span className="text-[#00ff66] neon-text-glow">TUNES PARTY</span>
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline text-xs font-medium text-slate-400 whitespace-nowrap">
              Synchronized Music &amp; Voice Rooms
            </span>
            <button
              type="button"
              onClick={handleRandomizeAll}
              className="h-9 px-3 sm:px-3.5 rounded-xl bg-[#00ff66]/12 hover:bg-[#00ff66]/22 border border-[#00ff66]/45 hover:border-[#00ff66] text-[#00ff66] font-mono text-xs font-bold transition-all duration-150 active:scale-[0.97] flex items-center gap-1.5 shadow-[0_0_12px_rgba(0,255,102,0.12)] whitespace-nowrap"
              title="Randomize weird audio username and room code"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">Randomize Vibe</span>
              <span className="xs:hidden">Roll</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Centered Login Workspace */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-8 sm:px-6 md:py-12 flex flex-col justify-center">
        <div className="mb-7 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-[#00ff66] text-xs font-mono font-semibold tracking-wider uppercase mb-2.5">
            <Zap className="w-3.5 h-3.5" />
            <span>No Sign-Up Required · Instant Audio Rooms</span>
          </div>
          <h1 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-white tracking-tight text-balance">
            Join or Launch a Party Room
          </h1>
          <p className="mt-2.5 text-sm sm:text-base text-slate-400 leading-relaxed max-w-xl">
            Enter a party number or roll an abstract audio profile. Copy your invite link or scan the barcode—friends join straight into the live stream.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left Panel: Enter Party Number + Username + Share Link */}
          <section className="lg:col-span-7 surface-card rounded-2xl p-5 sm:p-7 flex flex-col justify-between gap-6">
            <form onSubmit={handleSubmit} className="flex flex-col gap-5">
              {/* Party Number Field */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="party-number-input"
                    className="font-mono text-xs font-semibold text-slate-300 tracking-wide"
                  >
                    Party Number or Invite Link
                  </label>
                  <button
                    type="button"
                    onClick={handleRandomizeRoomOnly}
                    className="inline-flex items-center gap-1.5 text-xs font-mono font-medium text-[#00ff66] hover:text-[#33ff85] transition-colors whitespace-nowrap"
                    title="Generate weird audio room code"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Random Code</span>
                  </button>
                </div>

                <div className="flex items-stretch gap-2">
                  <input
                    id="party-number-input"
                    type="text"
                    value={partyInput}
                    onChange={(e) => {
                      setPartyInput(e.target.value);
                      if (errorText) setErrorText('');
                    }}
                    placeholder="e.g. FUZZ-VACUUM, BITCRUSH-99 or paste link"
                    maxLength={140}
                    autoFocus
                    className="flex-1 min-w-0 min-h-[46px] bg-[#060709] border border-white/[0.1] hover:border-white/[0.2] focus:border-[#00ff66] rounded-xl px-4 py-2.5 font-mono text-base font-bold tracking-wider text-white placeholder:text-slate-600 placeholder:font-normal outline-none transition-colors shadow-[inset_0_1px_3px_rgba(0,0,0,0.5)]"
                  />
                  <button
                    type="button"
                    onClick={handleRandomizeRoomOnly}
                    className="px-3.5 bg-[#0a0d12] hover:bg-[#00ff66]/12 border border-white/[0.1] hover:border-[#00ff66]/70 text-[#00ff66] rounded-xl transition-all duration-150 active:scale-[0.97] flex items-center justify-center shrink-0"
                    title="Roll another room code"
                  >
                    <Shuffle className="w-4 h-4" />
                  </button>
                </div>
                {normalizedCode && normalizedCode !== partyInput.trim().toUpperCase() && (
                  <p className="text-xs font-mono text-[#00ff66]">
                    Extracted Party Number: <span className="font-bold">{normalizedCode}</span>
                  </p>
                )}
              </div>

              {/* Display Username Field */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="party-username-input"
                    className="font-mono text-xs font-semibold text-slate-300 tracking-wide flex items-center gap-1.5"
                  >
                    <User className="w-3.5 h-3.5 text-[#00ff66]" />
                    <span>Your Display Name</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleRandomizeNameOnly}
                    className="inline-flex items-center gap-1.5 text-xs font-mono font-medium text-[#00ff66] hover:text-[#33ff85] transition-colors whitespace-nowrap"
                    title="Generate abstract audio username"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Random Audio Alias</span>
                  </button>
                </div>

                <div className="flex items-stretch gap-2">
                  <input
                    id="party-username-input"
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="e.g. Bitcrushed Oscillator, Subharmonic 808"
                    maxLength={24}
                    className="flex-1 min-w-0 min-h-[46px] bg-[#060709] border border-white/[0.1] hover:border-white/[0.2] focus:border-[#00ff66] rounded-xl px-4 py-2 font-mono text-sm text-white placeholder:text-slate-600 outline-none transition-colors shadow-[inset_0_1px_3px_rgba(0,0,0,0.5)]"
                  />
                  <button
                    type="button"
                    onClick={handleRandomizeNameOnly}
                    className="px-3.5 bg-[#0a0d12] hover:bg-[#00ff66]/12 border border-white/[0.1] hover:border-[#00ff66]/70 text-[#00ff66] rounded-xl transition-all duration-150 active:scale-[0.97] flex items-center justify-center shrink-0"
                    title="Roll another abstract username"
                  >
                    <Shuffle className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Guest Permission Tier Selector */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-slate-300 tracking-wide flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#00ff66]" />
                    <span>Guest Permission Tier</span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    Room creator is always Admin Host
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSelectedTier('partial')}
                    className={`p-3 rounded-xl border text-left transition-all duration-150 cursor-pointer ${
                      selectedTier === 'partial'
                        ? 'bg-[#00e5ff]/12 border-[#00e5ff] shadow-[0_0_16px_rgba(0,229,255,0.16)]'
                        : 'bg-[#060709] border-white/[0.1] hover:border-white/[0.22]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-mono text-xs font-extrabold ${selectedTier === 'partial' ? 'text-[#00e5ff]' : 'text-slate-200'}`}>
                        PARTIAL ACCESS
                      </span>
                      <span className={`w-2 h-2 rounded-full ${selectedTier === 'partial' ? 'bg-[#00e5ff] shadow-[0_0_8px_#00e5ff]' : 'bg-slate-700'}`} />
                    </div>
                    <p className="mt-1 text-[11px] font-sans text-slate-400 leading-snug">
                      Synced listening, search, upload &amp; queue additions.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedTier('full')}
                    className={`p-3 rounded-xl border text-left transition-all duration-150 cursor-pointer ${
                      selectedTier === 'full'
                        ? 'bg-[#00ff66]/12 border-[#00ff66] shadow-[0_0_16px_rgba(0,255,102,0.18)]'
                        : 'bg-[#060709] border-white/[0.1] hover:border-white/[0.22]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-mono text-xs font-extrabold ${selectedTier === 'full' ? 'text-[#00ff66]' : 'text-slate-200'}`}>
                        FULL ACCESS
                      </span>
                      <span className={`w-2 h-2 rounded-full ${selectedTier === 'full' ? 'bg-[#00ff66] shadow-[0_0_8px_#00ff66]' : 'bg-slate-700'}`} />
                    </div>
                    <p className="mt-1 text-[11px] font-sans text-slate-400 leading-snug">
                      DJ playback, skip, seek &amp; queue management controls.
                    </p>
                  </button>
                </div>
              </div>

              {errorText && (
                <div className="px-3.5 py-2.5 rounded-xl bg-red-950/50 border border-red-500/50 text-xs font-medium text-red-200">
                  {errorText}
                </div>
              )}

              {/* Primary Enter Action */}
              <button
                type="submit"
                disabled={!normalizedCode}
                className="w-full min-h-[50px] px-5 py-3 bg-[#00ff66] hover:bg-[#33ff85] text-[#060709] font-mono text-sm font-extrabold rounded-xl shadow-[0_0_24px_rgba(0,255,102,0.3)] hover:shadow-[0_0_28px_rgba(0,255,102,0.48)] transition-all duration-150 flex items-center justify-center gap-2 disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap hover:scale-[1.01] active:scale-[0.985]"
              >
                <span>Enter Party {normalizedCode ? `(${normalizedCode})` : ''}</span>
                <ArrowRight className="w-4 h-4 stroke-[2.5]" />
              </button>
            </form>

            {/* Share Link Section */}
            <div className="pt-5 border-t border-white/[0.07] flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-[#00ff66]" />
                  <span>Share Direct Party Link</span>
                </span>
                <span className="text-[11px] text-slate-500">
                  Direct join for invitees
                </span>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch gap-2">
                <input
                  type="text"
                  readOnly
                  value={normalizedCode ? shareUrl : 'Enter a party number above'}
                  aria-label="Shareable party link"
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 min-w-0 min-h-[42px] bg-[#060709] border border-white/[0.08] rounded-xl px-3.5 py-2 font-mono text-xs text-slate-300 outline-none select-all truncate"
                />

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={!normalizedCode}
                    onClick={() => handleCopyLink()}
                    className="flex-1 sm:flex-initial min-h-[42px] px-4 py-2 bg-[#060709] hover:bg-[#00ff66]/12 border border-[#00ff66]/45 hover:border-[#00ff66] text-[#00ff66] font-mono text-xs font-bold rounded-xl transition-all duration-150 active:scale-[0.98] flex items-center justify-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
                  >
                    {copiedTarget === 'link' ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>

                  {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                    <button
                      type="button"
                      disabled={!normalizedCode}
                      onClick={handleNativeShare}
                      className="min-h-[42px] px-3.5 py-2 bg-[#060709] hover:bg-white/[0.04] border border-white/[0.1] hover:border-[#00ff66]/55 text-slate-200 font-mono text-xs font-bold rounded-xl transition-all duration-150 active:scale-[0.98] flex items-center justify-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
                      title="Share party link"
                    >
                      <Share2 className="w-3.5 h-3.5 text-[#00ff66]" />
                      <span>Share</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Right Panel: Random Barcode Pass + Recent Party Numbers */}
          <section className="lg:col-span-5 flex flex-col gap-5">
            {/* Live Generated Room Barcode for direct guest entry */}
            <RoomBarcode
              roomCode={normalizedCode || 'PARTY-808'}
              onDirectEnter={(code) => onEnterParty(code, nameInput.trim() || undefined, selectedTier)}
              size="md"
            />

            {/* Recent Party Numbers */}
            <div className="surface-card rounded-2xl p-4 sm:p-5 flex flex-col gap-3.5 flex-1">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.07]">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#00ff66] shrink-0" />
                  <h2 className="font-mono text-xs sm:text-sm font-bold text-white tracking-wide">
                    Recent Party Numbers
                  </h2>
                </div>
                {recentParties.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearRecentParties}
                    className="text-xs font-mono text-slate-400 hover:text-red-300 transition-colors whitespace-nowrap"
                  >
                    Clear All
                  </button>
                )}
              </div>

            {recentParties.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-10 px-4 gap-3.5">
                <p className="text-xs sm:text-sm text-slate-400 leading-relaxed max-w-xs">
                  No recent party numbers yet. Rooms you create or visit appear here for quick re-entry.
                </p>
                <button
                  type="button"
                  onClick={() => setPartyInput('FUZZ-VACUUM')}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#060709] border border-[#00ff66]/40 hover:border-[#00ff66] hover:bg-[#00ff66]/10 font-mono text-xs font-bold text-[#00ff66] transition-all duration-150 active:scale-[0.98] whitespace-nowrap"
                >
                  Use Starter Room (FUZZ-VACUUM)
                </button>
              </div>
            ) : (
              <div className="flex-1 flex flex-col gap-2.5 overflow-y-auto max-h-[380px] pr-0.5">
                {recentParties.map((entry) => (
                  <div
                    key={entry.code}
                    className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#060709]/95 border border-white/[0.07] hover:border-[#00ff66]/45 transition-all duration-150"
                  >
                    <button
                      type="button"
                      onClick={() => handleQuickRecentJoin(entry.code)}
                      className="flex-1 min-w-0 text-left flex flex-col gap-0.5 group"
                      title={`Enter party ${entry.code}`}
                    >
                      <span className="font-mono text-sm font-bold text-white group-hover:text-[#00ff66] transition-colors truncate tabular-nums">
                        {entry.code}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {formatRelativeTime(entry.lastEnteredAt)}
                      </span>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPartyInput(entry.code)}
                        className="min-h-[36px] min-w-[36px] px-2 rounded-lg bg-[#0b0e13] border border-white/[0.08] hover:border-[#00ff66]/55 text-slate-300 hover:text-[#00ff66] flex items-center justify-center transition-colors"
                        title={`View Barcode for ${entry.code}`}
                      >
                        <QrCode className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyLink(entry.code)}
                        className="min-h-[36px] min-w-[36px] px-2.5 rounded-lg bg-[#0b0e13] border border-white/[0.08] hover:border-[#00ff66]/55 text-slate-300 hover:text-[#00ff66] font-mono text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
                        title={`Copy share link for ${entry.code}`}
                      >
                        {copiedTarget === entry.code ? (
                          <Check className="w-3.5 h-3.5 text-[#00ff66]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleQuickRecentJoin(entry.code)}
                        className="min-h-[36px] px-3 rounded-lg bg-[#00ff66]/14 hover:bg-[#00ff66] border border-[#00ff66]/45 text-[#00ff66] hover:text-[#060709] font-mono text-xs font-bold transition-all duration-150 active:scale-[0.97] whitespace-nowrap"
                      >
                        Join
                      </button>

                      <button
                        type="button"
                        onClick={() => onRemoveRecentParty(entry.code)}
                        className="min-h-[36px] min-w-[36px] rounded-lg bg-[#0b0e13] border border-white/[0.08] hover:border-red-500/55 text-slate-500 hover:text-red-300 flex items-center justify-center transition-colors"
                        title={`Remove ${entry.code} from recent parties`}
                        aria-label={`Remove ${entry.code}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            </div>
          </section>
        </div>
      </main>
      <footer className="border-t border-white/[0.07] bg-[#060709]/95 px-6 py-4">
        <div className="max-w-5xl mx-auto">
          <ProjectLinks />
        </div>
      </footer>
    </div>
  );
};
