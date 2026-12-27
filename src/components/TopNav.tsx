import React, { useState, useEffect, useRef } from 'react';
import {
  Users,
  Share2,
  Crown,
  Edit3,
  Check,
  X,
  LogOut,
  ChevronDown,
  ShieldCheck,
  QrCode,
} from 'lucide-react';
import { RoomState, RoomUser } from '../types/index.ts';
import { MusicPartyIcon } from './MusicPartyIcon.tsx';

interface TopNavProps {
  room: RoomState | null;
  currentUser: RoomUser | null;
  isConnected: boolean;
  isHost: boolean;
  onOpenInvite: () => void;
  onOpenUsers: () => void;
  onUpdateName: (newName: string) => void;
  onLogout: () => void;
  userCount: number;
  pendingRequestCount?: number;
}

export const TopNav: React.FC<TopNavProps> = ({
  room,
  currentUser,
  isConnected,
  isHost,
  onOpenInvite,
  onOpenUsers,
  onUpdateName,
  onLogout,
  userCount,
  pendingRequestCount = 0,
}) => {
  const [isEditingName, setIsEditingName] = useState<boolean>(false);
  const [draftName, setDraftName] = useState<string>(currentUser?.name || '');
  const [isDropdownOpen, setIsDropdownOpen] = useState<boolean>(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isEditingName && currentUser?.name) {
      setDraftName(currentUser.name);
    }
  }, [currentUser?.name, isEditingName]);

  // Close dropdown on outside click or escape
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsDropdownOpen(false);
      }
    };

    if (isDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDropdownOpen]);

  const startEditing = () => {
    setDraftName(currentUser?.name || '');
    setIsEditingName(true);
    setIsDropdownOpen(false);
  };

  const cancelEditing = () => {
    setDraftName(currentUser?.name || '');
    setIsEditingName(false);
  };

  const submitName = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftName.trim().slice(0, 24);
    if (!cleaned) {
      cancelEditing();
      return;
    }
    onUpdateName(cleaned);
    setIsEditingName(false);
  };

  const displayName = currentUser?.name || 'LISTENER';

  return (
    <header className="sticky top-0 z-40 bg-[#060709]/88 backdrop-blur-md border-b border-[#00ff66]/20 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.85)] px-3 sm:px-5 md:px-8 py-2.5">
      <div className="max-w-7xl mx-auto flex flex-col gap-2">
        {/* Main Top Banner Row */}
        <div className="flex items-center justify-between gap-2.5 md:gap-4 min-h-[38px]">
          {/* Zone 1: Brand Wordmark with Custom Music-Party Icon */}
          <div className="flex items-center gap-2.5 min-w-0 shrink-0">
            <div className="w-8 h-8 rounded-lg bg-[#00ff66]/10 border border-[#00ff66]/70 flex items-center justify-center text-[#00ff66] shadow-[0_0_14px_rgba(0,255,102,0.22),inset_0_1px_0_rgba(255,255,255,0.08)] shrink-0">
              <MusicPartyIcon size={20} className="w-5 h-5 text-[#00ff66]" />
            </div>
            <span className="font-mono text-xs sm:text-base md:text-[17px] font-extrabold tracking-wider text-white whitespace-nowrap truncate">
              DOPAMINE <span className="text-[#00ff66] neon-text-glow">TUNES PARTY</span>
            </span>
          </div>

          {/* Zone 2: Desktop Straight Status & Editable Center Username */}
          <nav className="hidden md:flex flex-1 items-center justify-center gap-2 text-xs font-mono text-slate-300 min-w-0">
            <div className="h-8 flex items-center gap-1.5 px-3 bg-[#0b0e13] border border-[#00ff66]/25 rounded-lg whitespace-nowrap shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
              <span className="text-slate-400 text-[11px]">ROOM</span>
              <span className="text-slate-600">·</span>
              <span className="text-[#00ff66] font-bold tracking-wider tabular-nums">{room ? room.code : 'SYNCING...'}</span>
            </div>

            <button
              onClick={onOpenUsers}
              className="h-8 flex items-center gap-1.5 px-3 bg-[#0b0e13] border border-white/[0.08] hover:border-[#00ff66]/50 hover:bg-[#10151d] rounded-lg transition-all duration-150 active:scale-[0.98] text-slate-300 hover:text-white whitespace-nowrap shrink-0 tabular-nums"
            >
              <Users className="w-3.5 h-3.5 text-[#00ff66]" />
              <span>{userCount} ONLINE</span>
              {isHost && pendingRequestCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#00ff66] text-[#060709] text-[10px] font-extrabold leading-none animate-pulse">
                  {pendingRequestCount} REQ
                </span>
              )}
            </button>

            {/* Centered Role + Editable Username Control */}
            {isEditingName ? (
              <form
                onSubmit={submitName}
                className={`h-8 flex items-center gap-1.5 px-2 rounded-lg border ${
                  isHost
                    ? 'bg-[#00ff66]/12 border-[#00ff66] text-[#00ff66]'
                    : 'bg-[#0b0e13] border-[#00ff66]/80 text-white'
                } shrink-0`}
              >
                {isHost ? (
                  <Crown className="w-3.5 h-3.5 text-[#00ff66] shrink-0" />
                ) : (
                  <span className="text-[10px] text-slate-400 font-bold shrink-0">LISTENER</span>
                )}
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') cancelEditing();
                  }}
                  maxLength={24}
                  placeholder="Username..."
                  aria-label="Edit username"
                  autoFocus
                  className="w-32 bg-[#060709] border border-slate-700 focus:border-[#00ff66] rounded-md px-2 py-0.5 text-xs font-mono text-white outline-none transition-colors"
                />
                <button
                  type="submit"
                  className="p-1 rounded-md bg-[#00ff66] hover:bg-[#33ff85] text-[#060709] transition-colors"
                  title="Save username"
                >
                  <Check className="w-3 h-3 stroke-[3]" />
                </button>
                <button
                  type="button"
                  onClick={cancelEditing}
                  className="p-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                  title="Cancel"
                >
                  <X className="w-3 h-3" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={startEditing}
                className={`h-8 flex items-center gap-1.5 px-3 rounded-lg border transition-all duration-150 active:scale-[0.98] whitespace-nowrap max-w-[260px] group ${
                  isHost
                    ? 'bg-[#00ff66]/12 border-[#00ff66]/45 hover:border-[#00ff66] hover:bg-[#00ff66]/18 text-[#00ff66] font-bold shadow-[0_0_12px_rgba(0,255,102,0.12)]'
                    : 'bg-[#0b0e13] border-white/[0.08] hover:border-[#00ff66]/55 text-slate-200'
                }`}
                title="Click to edit your username"
              >
                {isHost ? (
                  <>
                    <Crown className="w-3.5 h-3.5 shrink-0" />
                    <span className="text-[11px]">ADMIN HOST</span>
                  </>
                ) : (
                  <span className="text-[11px] text-slate-400 font-semibold">LISTENER</span>
                )}
                <span className="text-slate-500">·</span>
                <span className={`truncate font-bold ${isHost ? 'text-white' : 'text-[#00ff66]'}`}>
                  {displayName}
                </span>
                <Edit3 className="w-3 h-3 text-slate-400 group-hover:text-[#00ff66] transition-colors shrink-0 ml-0.5" />
              </button>
            )}

            <div className="h-8 flex items-center gap-1.5 px-2.5 rounded-lg bg-[#0b0e13] border border-white/[0.06] text-slate-400 whitespace-nowrap shrink-0">
              <span className={`w-1.5 h-1.5 rounded-full ${isConnected ? 'bg-[#00ff66] shadow-[0_0_8px_#00ff66]' : 'bg-amber-400 animate-pulse'}`} />
              <span className="text-[11px] font-medium">{isConnected ? 'LIVE SYNC' : 'RECONNECTING'}</span>
            </div>
          </nav>

          {/* Zone 3: Aligned Primary Actions + Header Dropdown with Log Out */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={onOpenUsers}
              className="md:hidden h-8 flex items-center gap-1.5 px-2.5 bg-[#0b0e13] border border-[#00ff66]/30 rounded-lg text-xs font-mono text-slate-200 whitespace-nowrap tabular-nums active:scale-[0.97] transition-all"
              title="View Crew & Upload Permissions"
            >
              <Users className="w-3.5 h-3.5 text-[#00ff66]" />
              <span>{userCount}</span>
              {isHost && <Crown className="w-3 h-3 text-[#00ff66]" />}
              {isHost && pendingRequestCount > 0 && (
                <span className="px-1 rounded-full bg-[#00ff66] text-[#060709] text-[9px] font-extrabold leading-tight animate-pulse">
                  {pendingRequestCount}
                </span>
              )}
            </button>

            <button
              onClick={onOpenInvite}
              className="h-8 flex items-center gap-1.5 px-2.5 sm:px-3 bg-[#0b0e13] hover:bg-[#00ff66]/12 border border-[#00ff66]/40 hover:border-[#00ff66] text-[#00ff66] font-mono text-xs font-bold rounded-lg transition-all duration-150 active:scale-[0.98] whitespace-nowrap"
              title="Show Room Barcode / QR Code Pass"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">BARCODE PASS</span>
            </button>

            <button
              onClick={onOpenInvite}
              className="h-8 flex items-center gap-1.5 px-3 bg-[#00ff66] hover:bg-[#33ff85] text-[#060709] font-mono text-xs font-extrabold rounded-lg shadow-[0_0_16px_rgba(0,255,102,0.28)] hover:shadow-[0_0_20px_rgba(0,255,102,0.45)] transition-all duration-150 hover:scale-[1.02] active:scale-[0.97] whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5 stroke-[2.25]" />
              <span className="hidden sm:inline">INVITE CODE</span>
              <span className="sm:hidden">INVITE</span>
            </button>

            {/* Top-Right Header Icon & Dropdown Menu */}
            <div className="relative shrink-0" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setIsDropdownOpen((prev) => !prev)}
                className={`h-8 flex items-center gap-1.5 px-1.5 sm:px-2 rounded-lg border transition-all duration-150 active:scale-[0.97] ${
                  isDropdownOpen
                    ? 'bg-[#00ff66]/18 border-[#00ff66] shadow-[0_0_12px_rgba(0,255,102,0.25)]'
                    : 'bg-[#0b0e13] border-white/[0.1] hover:border-[#00ff66]/55'
                }`}
                title="Account menu & logout"
                aria-expanded={isDropdownOpen}
                aria-haspopup="true"
              >
                {currentUser ? (
                  <div
                    className="w-6 h-6 rounded-md border border-black/40 flex items-center justify-center text-xs font-mono font-bold text-black shrink-0"
                    style={{ backgroundColor: currentUser.avatarColor }}
                  >
                    {currentUser.name.charAt(0).toUpperCase()}
                  </div>
                ) : (
                  <div className="w-6 h-6 rounded-md bg-[#00ff66] text-black font-bold flex items-center justify-center text-xs font-mono">
                    ?
                  </div>
                )}
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${
                    isDropdownOpen ? 'rotate-180 text-[#00ff66]' : ''
                  }`}
                />
              </button>

              {/* Dropdown Menu Overlay */}
              {isDropdownOpen && (
                <div
                  className="ui-dropdown-reveal absolute right-0 top-full mt-2 w-64 sm:w-72 bg-[#0a0d12]/98 backdrop-blur-xl border border-[#00ff66]/40 rounded-2xl shadow-[0_18px_40px_rgba(0,0,0,0.85),0_0_24px_rgba(0,255,102,0.15)] p-3 z-50 flex flex-col gap-2.5"
                  role="menu"
                >
                  {/* User Profile Card */}
                  <div className="p-2.5 rounded-xl bg-[#060709] border border-white/[0.06] flex items-center gap-2.5">
                    {currentUser && (
                      <div
                        className="w-9 h-9 rounded-lg flex items-center justify-center text-sm font-mono font-bold text-black shrink-0 shadow-sm"
                        style={{ backgroundColor: currentUser.avatarColor }}
                      >
                        {currentUser.name.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-bold text-white truncate block">
                          {displayName}
                        </span>
                        {isHost && (
                          <span title="Admin Host" className="shrink-0 flex items-center">
                            <Crown className="w-3 h-3 text-[#00ff66]" />
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5 font-mono text-[10px]">
                        <span className="font-semibold text-[#00ff66]">
                          {isHost ? 'ADMIN HOST' : 'LISTENER'}
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className="text-slate-400 tabular-nums">
                          {room ? room.code : '...'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Actions List */}
                  <div className="flex flex-col gap-1 border-t border-white/[0.06] pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsDropdownOpen(false);
                        startEditing();
                      }}
                      className="w-full h-9 flex items-center gap-2.5 px-2.5 rounded-lg hover:bg-white/[0.05] text-slate-300 hover:text-white font-mono text-xs transition-colors text-left"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-[#00ff66]" />
                      <span>Change Username</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsDropdownOpen(false);
                        onOpenUsers();
                      }}
                      className="w-full h-9 flex items-center gap-2.5 px-2.5 rounded-lg hover:bg-white/[0.05] text-slate-300 hover:text-white font-mono text-xs transition-colors text-left"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-[#00ff66]" />
                      <span>Party Crew & Upload Roles</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsDropdownOpen(false);
                        onOpenInvite();
                      }}
                      className="w-full h-9 flex items-center gap-2.5 px-2.5 rounded-lg hover:bg-white/[0.05] text-slate-300 hover:text-white font-mono text-xs transition-colors text-left"
                    >
                      <Share2 className="w-3.5 h-3.5 text-[#00ff66]" />
                      <span>Share Party Invite Link</span>
                    </button>
                  </div>

                  {/* Prominent Log Out Button */}
                  <div className="border-t border-white/[0.06] pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsDropdownOpen(false);
                        onLogout();
                      }}
                      className="w-full h-9 flex items-center justify-center gap-2 px-3 rounded-xl bg-red-950/35 hover:bg-red-900/55 border border-red-500/40 hover:border-red-400 text-red-300 hover:text-red-100 font-mono text-xs font-bold transition-all active:scale-[0.98]"
                    >
                      <LogOut className="w-3.5 h-3.5 stroke-[2.25]" />
                      <span>LOG OUT & RESET</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Mobile Aligned Room & Editable Top-Middle Username Sub-Banner */}
        <div className="md:hidden pt-2 border-t border-white/[0.07] text-[10px] font-mono tabular-nums">
          {isEditingName ? (
            <form
              onSubmit={submitName}
              className="h-8 flex items-center gap-1.5 px-2 rounded-lg bg-[#0b0e13] border border-[#00ff66]/65"
            >
              <span className="flex items-center gap-1 shrink-0 font-bold text-[#00ff66]">
                {isHost ? (
                  <>
                    <Crown className="w-3 h-3" />
                    <span>ADMIN</span>
                  </>
                ) : (
                  <span className="text-slate-400">LISTENER</span>
                )}
              </span>
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') cancelEditing();
                }}
                maxLength={24}
                placeholder="Enter username..."
                aria-label="Edit username"
                autoFocus
                className="flex-1 min-w-0 bg-[#060709] border border-white/[0.1] focus:border-[#00ff66]/80 rounded-md px-2 py-0.5 text-[11px] font-mono text-white outline-none"
              />
              <button
                type="submit"
                className="h-6 px-2 rounded-md bg-[#00ff66] text-[#060709] font-bold flex items-center justify-center shrink-0 active:scale-95 transition-transform"
                title="Save username"
              >
                <Check className="w-3 h-3 stroke-[3]" />
              </button>
              <button
                type="button"
                onClick={cancelEditing}
                className="h-6 px-1.5 rounded-md bg-white/[0.08] text-slate-300 flex items-center justify-center shrink-0"
                title="Cancel"
              >
                <X className="w-3 h-3" />
              </button>
            </form>
          ) : (
            <div className="grid grid-cols-[auto_1fr_auto] items-center gap-1.5">
              <div className="h-7 px-2.5 rounded-lg bg-[#0b0e13] border border-[#00ff66]/25 flex items-center gap-1 whitespace-nowrap">
                <span className="text-slate-500">ROOM:</span>
                <span className="text-[#00ff66] font-bold">{room ? room.code : '...'}</span>
              </div>

              <button
                type="button"
                onClick={startEditing}
                className={`h-7 px-2.5 rounded-lg border flex items-center justify-center gap-1 min-w-0 transition-all active:scale-[0.98] ${
                  isHost
                    ? 'bg-[#00ff66]/10 border-[#00ff66]/45 text-[#00ff66]'
                    : 'bg-[#0b0e13] border-white/[0.08] text-slate-300'
                }`}
                title="Tap to edit username"
              >
                {isHost ? (
                  <>
                    <Crown className="w-2.5 h-2.5 text-[#00ff66] shrink-0" />
                    <span className="font-bold shrink-0">ADMIN</span>
                  </>
                ) : (
                  <span className="text-slate-400 shrink-0">LISTENER</span>
                )}
                <span className="text-slate-600 shrink-0">·</span>
                <span className="text-white font-bold truncate">{displayName}</span>
                <Edit3 className="w-2.5 h-2.5 text-[#00ff66] shrink-0" />
              </button>

              <div className="h-7 px-2.5 rounded-lg bg-[#0b0e13] border border-white/[0.08] flex items-center justify-end gap-1.5 whitespace-nowrap">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isConnected ? 'bg-[#00ff66] shadow-[0_0_6px_#00ff66]' : 'bg-amber-400'}`} />
                <span className="text-slate-300 font-semibold">{isConnected ? 'LIVE' : 'OFF'}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
