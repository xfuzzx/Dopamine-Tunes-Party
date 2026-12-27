import React, { useEffect, useRef, useState } from 'react';

export interface ReactionBurst {
  id: string;
  emoji: string;
  senderId: string;
  senderName: string;
  timestamp: number;
}

interface BurstItem extends ReactionBurst {
  instanceKey: string;
  x: number; // percentage 18 - 78
}

interface ReactionOverlayProps {
  burst: ReactionBurst | null;
  onBurstComplete?: (burst: ReactionBurst) => void;
}

export const ReactionOverlay: React.FC<ReactionOverlayProps> = ({
  burst,
  onBurstComplete,
}) => {
  const [items, setItems] = useState<BurstItem[]>([]);
  const onBurstCompleteRef = useRef(onBurstComplete);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    onBurstCompleteRef.current = onBurstComplete;
  }, [onBurstComplete]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((t) => clearTimeout(t));
      timersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (!burst) return;

    const newItem: BurstItem = {
      ...burst,
      instanceKey: `${burst.id}-${Math.random().toString(36).slice(2, 7)}`,
      x: 20 + Math.random() * 55,
    };

    setItems((prev) => [...prev, newItem]);

    const completeTimer = setTimeout(() => {
      timersRef.current.delete(completeTimer);
      onBurstCompleteRef.current?.(burst);
    }, 1850);

    const removeTimer = setTimeout(() => {
      timersRef.current.delete(removeTimer);
      setItems((prev) => prev.filter((item) => item.instanceKey !== newItem.instanceKey));
    }, 2000);

    timersRef.current.add(completeTimer);
    timersRef.current.add(removeTimer);
  }, [burst]);

  if (items.length === 0) return null;

  return (
    <div className="fixed inset-0 pointer-events-none z-50 overflow-hidden">
      {items.map((item) => (
        <div
          key={item.instanceKey}
          className="absolute bottom-20 flex flex-col items-center"
          style={{
            left: `${item.x}%`,
            animation: 'burstToChat 1.95s cubic-bezier(0.22, 1, 0.36, 1) forwards',
          }}
        >
          <span className="text-4xl md:text-5xl filter drop-shadow-[0_0_12px_#00ff66]">
            {item.emoji}
          </span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-black/80 border border-[#00ff66]/60 text-[#00ff66] font-bold mt-1 shadow-[0_0_8px_rgba(0,255,102,0.4)] whitespace-nowrap">
            {item.senderName}
          </span>
        </div>
      ))}

      <style>{`
        @keyframes burstToChat {
          0% {
            opacity: 0;
            transform: translate3d(0, 20px, 0) scale(0.5);
          }
          18% {
            opacity: 1;
            transform: translate3d(0, -70px, 0) scale(1.25);
          }
          58% {
            opacity: 1;
            transform: translate3d(16px, -210px, 0) scale(1.05);
          }
          85% {
            opacity: 0.9;
            transform: translate3d(80px, -110px, 0) scale(0.8);
          }
          100% {
            opacity: 0;
            transform: translate3d(130px, -30px, 0) scale(0.35);
          }
        }
      `}</style>
    </div>
  );
};
