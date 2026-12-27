import React, { useState } from 'react';
import { X, Edit3, Check, Crown, Upload, Lock, Clock, ShieldCheck } from 'lucide-react';
import { RoomUser, UploadAccessRequest, RoomAccessTier } from '../types/index.ts';
import { MusicPartyIcon } from './MusicPartyIcon.tsx';

interface UserDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  users: RoomUser[];
  currentUser: RoomUser | null;
  isHost: boolean;
  canUpload: boolean;
  uploadRequests: UploadAccessRequest[];
  hasPendingUploadRequest: boolean;
  onUpdateName: (newName: string) => void;
  onSetUploadAccess: (userId: string, allowed: boolean) => void;
  onSetUserAccessTier: (userId: string, accessTier: RoomAccessTier) => void;
  onRequestUploadAccess: () => void;
  onRespondUploadRequest: (userId: string, approved: boolean) => void;
}

export const UserDrawer: React.FC<UserDrawerProps> = ({
  isOpen,
  onClose,
  users,
  currentUser,
  isHost,
  canUpload,
  uploadRequests,
  hasPendingUploadRequest,
  onUpdateName,
  onSetUploadAccess,
  onSetUserAccessTier,
  onRequestUploadAccess,
  onRespondUploadRequest,
}) => {
  const [editing, setEditing] = useState<boolean>(false);
  const [nameInput, setNameInput] = useState<string>(currentUser?.name || '');

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim()) return;
    onUpdateName(nameInput.trim());
    setEditing(false);
  };

  const activeSelf = users.find((u) => u.id === currentUser?.id);
  const currentTier: RoomAccessTier = activeSelf?.accessTier || (isHost ? 'full' : 'partial');

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex justify-end ui-soft-fade">
      <div className="w-full max-w-sm bg-[#0b0e13] border-l border-[#00ff66]/35 h-full p-5 sm:p-6 shadow-[-16px_0_48px_rgba(0,0,0,0.75),0_0_24px_rgba(0,255,102,0.12)] flex flex-col gap-4 overflow-y-auto ui-drawer-slide">
        <div className="flex items-center justify-between border-b border-white/[0.07] pb-4">
          <div className="flex items-center gap-2.5 text-[#00ff66]">
            <MusicPartyIcon size={22} className="w-5 h-5" />
            <h3 className="font-mono text-sm font-bold text-white tracking-wider tabular-nums">
              STREAM CREW <span className="text-[#00ff66]">({users.length})</span>
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close crew drawer"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-[#00ff66] hover:bg-[#00ff66]/10 border border-transparent hover:border-[#00ff66]/30 transition-all cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Access Rule Banner & Switcher */}
        <div className="surface-inset p-3.5 rounded-xl border border-[#00ff66]/22 text-xs text-slate-300 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#00ff66] font-mono text-[11px] font-bold flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>ROOM PERMISSION TIER</span>
            </span>
            <span className={`px-2 py-0.5 rounded-md font-mono text-[10px] font-extrabold ${currentTier === 'full' ? 'bg-[#00ff66] text-[#060709]' : 'bg-[#00e5ff] text-[#060709]'}`}>
              {isHost ? 'HOST · FULL' : currentTier === 'full' ? 'FULL ACCESS' : 'PARTIAL ACCESS'}
            </span>
          </div>

          <p className="font-sans text-[11px] text-slate-400 leading-relaxed">
            {isHost
              ? 'As Admin Host, you have exclusive control to edit and toggle any guest between Full Access and Partial Access below.'
              : 'Room permission tiers can only be edited by the Admin Host. You can request Full Access from the banner if needed.'}
          </p>
        </div>

        {/* Admin Host Pending Upload Access Requests */}
        {isHost && uploadRequests.length > 0 && (
          <div className="p-3.5 rounded-xl bg-[#060709] border border-[#00ff66]/45 shadow-[0_0_18px_rgba(0,255,102,0.14)] flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-mono font-bold text-[#00ff66] flex items-center gap-1.5 tabular-nums">
                <Upload className="w-3.5 h-3.5 animate-pulse" />
                PENDING UPLOAD REQUESTS ({uploadRequests.length})
              </span>
            </div>
            <div className="flex flex-col gap-2">
              {uploadRequests.map((req) => (
                <div
                  key={req.id}
                  className="flex flex-col gap-2 p-2.5 rounded-xl bg-[#0b0e13] border border-white/[0.07]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className="w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-mono font-bold text-black shrink-0"
                      style={{ backgroundColor: req.avatarColor }}
                    >
                      {req.userName.charAt(0).toUpperCase()}
                    </div>
                    <span className="font-sans text-xs font-bold text-white truncate">
                      {req.userName}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onRespondUploadRequest(req.userId, true)}
                      className="h-8 flex items-center justify-center gap-1 rounded-lg bg-[#00ff66] hover:bg-[#2fff80] text-[#060709] font-mono text-[11px] font-bold transition-all active:scale-[0.98] cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>APPROVE</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRespondUploadRequest(req.userId, false)}
                      className="h-8 flex items-center justify-center gap-1 rounded-lg bg-[#0c0e13] hover:bg-red-950/50 border border-red-500/45 text-red-300 font-mono text-[11px] font-bold transition-all active:scale-[0.98] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>DENY</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Current User Card */}
        {currentUser && (
          <div className="surface-inset p-3.5 border border-[#00ff66]/30 rounded-xl flex flex-col gap-2.5">
            <span className="text-[10px] font-mono text-slate-500 tracking-wider">YOUR TRANSMITTER IDENTITY</span>
            {editing ? (
              <form onSubmit={handleSave} className="flex items-center gap-2">
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="flex-1 h-9 bg-[#0b0e13] border border-[#00ff66]/70 focus:shadow-[0_0_0_3px_rgba(0,255,102,0.12)] rounded-lg px-2.5 text-xs font-mono text-white outline-none transition-all"
                  autoFocus
                />
                <button
                  type="submit"
                  className="h-9 px-2.5 bg-[#00ff66] hover:bg-[#2fff80] text-black rounded-lg font-mono font-bold transition-all active:scale-95 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-9 h-9 rounded-xl border border-[#00ff66]/70 flex items-center justify-center font-mono font-bold text-black shrink-0 shadow-[0_0_12px_rgba(0,255,102,0.2)]"
                    style={{ backgroundColor: currentUser.avatarColor }}
                  >
                    {currentUser.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <span className="font-sans text-sm font-bold text-white block truncate">
                      {currentUser.name}
                    </span>
                    <span className="text-[10px] font-mono text-[#00ff66] flex items-center gap-1">
                      {currentTier === 'full' ? (
                        <>
                          <Crown className="w-3 h-3 shrink-0" />
                          <span>FULL ACCESS · DJ CONTROL</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-3 h-3 text-[#00e5ff] shrink-0" />
                          <span className="text-[#00e5ff]">PARTIAL ACCESS · QUEUE ONLY</span>
                        </>
                      )}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNameInput(currentUser.name);
                    setEditing(true);
                  }}
                  className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-[#00ff66] hover:bg-[#00ff66]/10 rounded-lg transition-all cursor-pointer shrink-0"
                  title="Edit Handle"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Listeners List & Tier Management */}
        <div className="flex flex-col gap-2">
          <span className="text-[10px] font-mono font-semibold text-slate-400 tracking-wider">
            ACTIVE PARTICIPANTS IN ROOM
          </span>
          <div className="flex flex-col gap-2">
            {users.map((u) => {
              const userIsHost = Boolean(u.isHost);
              const userTier = u.accessTier || (userIsHost ? 'full' : 'partial');

              return (
                <div
                  key={u.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#060709]/90 border border-white/[0.07] hover:border-[#00ff66]/25 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-mono font-bold text-black shrink-0"
                      style={{ backgroundColor: u.avatarColor }}
                    >
                      {u.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <span className="font-sans text-xs font-semibold text-white block truncate">
                        {u.name} {u.id === currentUser?.id && <span className="text-slate-400 font-normal">(You)</span>}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500 flex items-center gap-1">
                        {userIsHost ? (
                          <span className="text-[#00ff66] font-bold">ADMIN HOST</span>
                        ) : userTier === 'full' ? (
                          <span className="text-[#00ff66]">Full Access</span>
                        ) : (
                          <span className="text-[#00e5ff]">Partial Access</span>
                        )}
                      </span>
                    </div>
                  </div>

                  {isHost && !userIsHost ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onSetUserAccessTier(u.id, userTier === 'full' ? 'partial' : 'full')}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold border transition-all active:scale-95 cursor-pointer ${
                          userTier === 'full'
                            ? 'bg-[#00ff66] text-[#060709] border-[#00ff66]'
                            : 'bg-[#00e5ff]/15 text-[#00e5ff] border-[#00e5ff]/45 hover:border-[#00e5ff]'
                        }`}
                        title="Toggle participant access tier"
                      >
                        {userTier === 'full' ? 'FULL' : 'PARTIAL'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetUploadAccess(u.id, !u.canUpload)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold border transition-all active:scale-95 cursor-pointer ${
                          u.canUpload
                            ? 'bg-[#00ff66] text-[#060709] border-[#00ff66]'
                            : 'bg-[#0b0e13] text-slate-300 border-white/[0.1] hover:border-[#00ff66]/50'
                        }`}
                        title="Toggle upload access"
                      >
                        <Upload className="w-3 h-3 inline" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 shrink-0 px-2 py-0.5 rounded-md bg-white/[0.03] border border-white/[0.06]">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#00ff66] shadow-[0_0_6px_#00ff66]" />
                      <span className="text-[10px] font-mono font-semibold text-[#00ff66]">
                        {userIsHost ? 'HOST' : 'LIVE'}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
