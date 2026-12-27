import React, { useState, useRef, useEffect } from 'react';
import { Send, MessageSquare, Terminal, Users, Sparkles, Activity } from 'lucide-react';
import { ChatMessage, RoomUser } from '../types/index.ts';

interface LiveChatProps {
  messages: ChatMessage[];
  currentUserId: string;
  users: RoomUser[];
  onSendMessage: (text: string) => void;
  onSendReaction: (emoji: string) => void;
  onReactMessage: (messageId: string, emoji: string) => void;
}

const QUICK_REACTIONS = ['⚡', '🔥', '🔊', '👽', '💀', '🖤'];
const QUICK_MESSAGE_REACTIONS = ['🔥', '❤️', '🎸', '💀', '⚡', '🎧'];

export const LiveChat: React.FC<LiveChatProps> = ({
  messages,
  currentUserId,
  users,
  onSendMessage,
  onSendReaction,
  onReactMessage,
}) => {
  const [activeTab, setActiveTab] = useState<'chat' | 'logs'>('chat');
  const [inputText, setInputText] = useState<string>('');
  const [showRoster, setShowRoster] = useState<boolean>(false);
  const [holdingMsgId, setHoldingMsgId] = useState<string | null>(null);
  const holdTimerRef = useRef<any>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const handleHoldStart = (msgId: string) => {
    holdTimerRef.current = setTimeout(() => {
      setHoldingMsgId(msgId);
    }, 450);
  };

  const handleHoldEnd = () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
    }
  };

  // Split messages into Chat vs System Audit Logs
  const chatMessages = messages.filter((m) => m.type === 'chat' || m.type === 'reaction');
  const logMessages = messages.filter((m) => m.type === 'system');

  // Auto-scroll on new messages for active tab
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, activeTab]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;
    onSendMessage(inputText);
    setInputText('');
  };

  const formatTimestamp = (ts: number) => {
    const d = new Date(ts);
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`;
  };

  return (
    <div className="surface-card rounded-2xl p-4 md:p-5 flex flex-col h-full gap-3">
      {/* Header with Separated Chat & Logs Segmented Tabs */}
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] pb-2.5">
        <div className="flex items-center gap-1 p-1 bg-[#060709] rounded-xl border border-white/[0.07] min-w-0">
          {/* Room Chat Tab */}
          <button
            onClick={() => setActiveTab('chat')}
            className={`h-8 flex items-center gap-1.5 px-2.5 sm:px-3 rounded-lg font-mono text-[11px] sm:text-xs font-bold whitespace-nowrap transition-all duration-150 tabular-nums ${
              activeTab === 'chat'
                ? 'bg-[#00ff66]/15 border border-[#00ff66]/70 text-[#00ff66] shadow-[0_0_12px_rgba(0,255,102,0.16)]'
                : 'border border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span className="sm:hidden">CHAT ({chatMessages.length})</span>
            <span className="hidden sm:inline">ROOM CHAT ({chatMessages.length})</span>
          </button>

          {/* Stream Logs Tab */}
          <button
            onClick={() => setActiveTab('logs')}
            className={`h-8 flex items-center gap-1.5 px-2.5 sm:px-3 rounded-lg font-mono text-[11px] sm:text-xs font-bold whitespace-nowrap transition-all duration-150 tabular-nums ${
              activeTab === 'logs'
                ? 'bg-[#00ff66]/15 border border-[#00ff66]/70 text-[#00ff66] shadow-[0_0_12px_rgba(0,255,102,0.16)]'
                : 'border border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <Terminal className="w-3.5 h-3.5 shrink-0" />
            <span className="sm:hidden">LOGS ({logMessages.length})</span>
            <span className="hidden sm:inline">STREAM LOGS ({logMessages.length})</span>
          </button>
        </div>

        {/* Listeners Button */}
        <button
          onClick={() => setShowRoster(!showRoster)}
          className={`h-8 flex items-center gap-1.5 px-2.5 rounded-lg text-[11px] font-mono whitespace-nowrap shrink-0 transition-all duration-150 active:scale-95 tabular-nums ${
            showRoster
              ? 'bg-[#00ff66] text-[#060709] font-bold shadow-[0_0_10px_rgba(0,255,102,0.3)]'
              : 'bg-[#060709] border border-white/[0.08] text-slate-300 hover:border-[#00ff66]/50 hover:text-white'
          }`}
          title="Toggle Room Roster"
        >
          <Users className="w-3.5 h-3.5 shrink-0" />
          <span>{users.length} ONLINE</span>
        </button>
      </div>

      {/* Roster Overlay Drawer if open */}
      {showRoster && (
        <div className="ui-panel-reveal p-3 bg-[#060709] border border-[#00ff66]/25 rounded-xl flex flex-col gap-1.5 max-h-36 overflow-y-auto">
          <span className="text-[10px] font-mono text-[#00ff66] font-bold tracking-wider">CONNECTED PARTY CREW</span>
          {users.map((u) => (
            <div key={u.id} className="flex items-center justify-between text-xs font-mono py-0.5">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block shrink-0"
                  style={{ backgroundColor: u.avatarColor }}
                />
                <span className={`truncate ${u.id === currentUserId ? 'text-[#00ff66] font-bold' : 'text-slate-300'}`}>
                  {u.name} {u.id === currentUserId && '(You)'}
                </span>
              </div>
              <span className="text-[10px] text-slate-500 shrink-0">{u.isHost ? 'HOST' : 'LISTENER'}</span>
            </div>
          ))}
        </div>
      )}

      {/* Main Content Area */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto pr-1 flex flex-col gap-2.5 min-h-[220px] max-h-[380px]"
      >
        {activeTab === 'chat' ? (
          chatMessages.length === 0 ? (
            <div className="text-center py-12 flex flex-col items-center justify-center gap-2.5 text-slate-400 text-xs">
              <MessageSquare className="w-6 h-6 stroke-[1.5] text-slate-600" />
              <span className="font-mono font-bold text-slate-300">NO CHAT MESSAGES YET</span>
              <span className="text-slate-500 max-w-xs">Send a message or drop a soundboard reaction below.</span>
            </div>
          ) : (
            chatMessages.map((msg) => {
              const isMe = msg.senderId === currentUserId;
              const isReaction = msg.type === 'reaction';

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col gap-1 max-w-[88%] ${isMe ? 'self-end items-end' : 'self-start items-start'}`}
                >
                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-500 tabular-nums">
                    <span className={isMe ? 'text-[#00ff66] font-semibold' : 'text-slate-400'}>
                      {isMe ? 'You' : msg.senderName}
                    </span>
                    <span>·</span>
                    <span>{formatTimestamp(msg.timestamp)}</span>
                  </div>
                  {isReaction ? (
                    <div
                      onMouseDown={() => handleHoldStart(msg.id)}
                      onMouseUp={handleHoldEnd}
                      onMouseLeave={handleHoldEnd}
                      onTouchStart={() => handleHoldStart(msg.id)}
                      onTouchEnd={handleHoldEnd}
                      className={`relative px-3.5 py-2 rounded-xl flex items-center gap-2 cursor-pointer select-none transition-colors ${
                        isMe
                          ? 'bg-[#00ff66]/14 border border-[#00ff66]/55 rounded-br-sm shadow-[0_0_12px_rgba(0,255,102,0.14)]'
                          : 'bg-[#060709] border border-[#00ff66]/25 rounded-bl-sm'
                      }`}
                    >
                      <span className="text-2xl leading-none drop-shadow-[0_0_6px_rgba(0,255,102,0.35)]">
                        {msg.reactionEmoji || msg.text}
                      </span>
                      <span className="text-[10px] font-mono text-[#00ff66]/80 uppercase">
                        reaction
                      </span>

                      {/* Holding Reaction Picker Popup */}
                      {holdingMsgId === msg.id && (
                        <div className="ui-dropdown-reveal absolute -top-12 left-0 bg-[#0b0e13]/95 backdrop-blur-md border border-[#00ff66] rounded-xl px-2 py-1 flex items-center gap-1 shadow-[0_8px_24px_rgba(0,0,0,0.8),0_0_16px_rgba(0,255,102,0.3)] z-30">
                          {QUICK_MESSAGE_REACTIONS.map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onReactMessage(msg.id, em);
                                setHoldingMsgId(null);
                              }}
                              className="w-7 h-7 rounded-lg hover:bg-[#00ff66]/25 flex items-center justify-center text-sm transition-transform hover:scale-125"
                            >
                              {em}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div
                      onMouseDown={() => handleHoldStart(msg.id)}
                      onMouseUp={handleHoldEnd}
                      onMouseLeave={handleHoldEnd}
                      onTouchStart={() => handleHoldStart(msg.id)}
                      onTouchEnd={handleHoldEnd}
                      className={`relative px-3.5 py-2 rounded-xl text-[13px] font-sans break-words leading-relaxed cursor-pointer select-none transition-colors ${
                        isMe
                          ? 'bg-[#00ff66]/14 border border-[#00ff66]/55 text-white rounded-br-sm shadow-[0_0_10px_rgba(0,255,102,0.12)]'
                          : 'bg-[#060709] border border-white/[0.08] text-slate-200 rounded-bl-sm'
                      }`}
                    >
                      {msg.text}

                      {/* Holding Reaction Picker Popup */}
                      {holdingMsgId === msg.id && (
                        <div className="ui-dropdown-reveal absolute -top-12 left-0 bg-[#0b0e13]/95 backdrop-blur-md border border-[#00ff66] rounded-xl px-2 py-1 flex items-center gap-1 shadow-[0_8px_24px_rgba(0,0,0,0.8),0_0_16px_rgba(0,255,102,0.3)] z-30">
                          {QUICK_MESSAGE_REACTIONS.map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onReactMessage(msg.id, em);
                                setHoldingMsgId(null);
                              }}
                              className="w-7 h-7 rounded-lg hover:bg-[#00ff66]/25 flex items-center justify-center text-sm transition-transform hover:scale-125"
                            >
                              {em}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Reaction Count Badges on Message */}
                  {msg.reactions && Object.keys(msg.reactions).length > 0 && (
                    <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                      {Object.entries(msg.reactions).map(([emoji, userIds]) => {
                        const reactedByMe = userIds.includes(currentUserId);
                        return (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => onReactMessage(msg.id, emoji)}
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums flex items-center gap-1 border transition-all duration-150 active:scale-95 ${
                              reactedByMe
                                ? 'bg-[#00ff66]/18 border-[#00ff66] text-[#00ff66] shadow-[0_0_8px_rgba(0,255,102,0.22)]'
                                : 'bg-[#060709] border-white/[0.1] text-slate-300 hover:border-[#00ff66]'
                            }`}
                          >
                            <span>{emoji}</span>
                            <span className="font-bold">{userIds.length}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )
        ) : (
          /* Stream Logs Tab */
          logMessages.length === 0 ? (
            <div className="text-center py-12 flex flex-col items-center justify-center gap-2 text-slate-500 font-mono text-xs">
              <Terminal className="w-6 h-6 stroke-[1.5] text-slate-600" />
              <span>STREAM LOGS INITIALIZING...</span>
            </div>
          ) : (
            logMessages.map((msg) => (
              <div
                key={msg.id}
                className="py-2 px-3 rounded-lg bg-[#060709] border border-white/[0.06] text-[11px] font-mono text-slate-300 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-2">
                  <span className="text-[#00ff66] shrink-0 mt-0.5">›</span>
                  <span className="leading-snug">{msg.text}</span>
                </div>
                <span className="text-[10px] text-slate-500 shrink-0 tabular-nums">
                  {formatTimestamp(msg.timestamp)}
                </span>
              </div>
            ))
          )
        )}
      </div>

      {/* Soundboard Bar (Available on both tabs) */}
      <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-white/[0.07]">
        <span className="text-[10px] font-mono text-slate-500 hidden sm:inline tracking-wide">REACTIONS:</span>
        <div className="flex items-center gap-1.5 flex-1 justify-around sm:justify-end">
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              onClick={() => onSendReaction(emoji)}
              className="w-8 h-8 rounded-lg bg-[#060709] hover:bg-[#00ff66]/18 border border-white/[0.08] hover:border-[#00ff66]/80 flex items-center justify-center text-sm transition-all duration-150 hover:scale-115 active:scale-95"
              title={`Send ${emoji} burst to room`}
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>

      {/* Message Input Form (When on chat tab) */}
      {activeTab === 'chat' ? (
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Type message to room..."
            className="flex-1 bg-[#060709] border border-white/[0.1] hover:border-white/[0.18] focus:border-[#00ff66] rounded-xl px-3.5 py-2.5 text-xs font-sans text-white placeholder:text-slate-500 outline-none transition-colors"
          />
          <button
            type="submit"
            disabled={!inputText.trim()}
            className="h-9 w-9 bg-[#00ff66] hover:bg-[#33ff85] text-[#060709] font-bold rounded-xl shadow-[0_0_12px_rgba(0,255,102,0.28)] transition-all duration-150 active:scale-95 flex items-center justify-center disabled:opacity-40 disabled:pointer-events-none shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      ) : (
        <div className="text-[11px] font-mono text-slate-500 flex items-center justify-between px-1">
          <span>REAL-TIME AUDIT LOG FEED</span>
          <span className="text-[#00ff66] font-semibold">LIVE BUFFER</span>
        </div>
      )}
    </div>
  );
};
