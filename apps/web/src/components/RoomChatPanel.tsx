'use client';

import React, { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send } from 'lucide-react';
import type { ChatMessage } from '@lick-it/shared';
import { AvatarBadge } from './AvatarBadge';

interface RoomChatPanelProps {
  messages: ChatMessage[];
  myPlayerId: string;
  onSend: (text: string) => Promise<void>;
}

export function RoomChatPanel({ messages, myPlayerId, onSend }: RoomChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setText('');
    await onSend(trimmed);
    setSending(false);
  };

  return (
    <div className="flex flex-col rounded-3xl border border-sand bg-surface/80 p-4 shadow-panel h-[320px] lg:h-[360px]">
      <div className="flex items-center gap-2 pb-2.5 border-b border-sand">
        <MessageCircle className="h-4 w-4 text-lavender" />
        <h3 className="font-display text-base font-bold text-ink">Table Chat</h3>
      </div>

      <div className="flex-1 overflow-y-auto py-3 space-y-2.5 pr-1">
        {messages.length === 0 ? (
          <p className="text-center text-xs text-plum/60 py-8">
            Say hello to the table! Clues are given separately in the game.
          </p>
        ) : (
          messages.map((msg) => {
            if (msg.isSystem) {
              return (
                <div
                  key={msg.id}
                  className="text-center text-[11px] font-medium text-plum/65 italic px-2"
                >
                  {msg.text}
                </div>
              );
            }
            const isMe = msg.playerId === myPlayerId;
            return (
              <div
                key={msg.id}
                className={`flex items-start gap-2 ${isMe ? 'flex-row-reverse' : ''}`}
              >
                <AvatarBadge avatarId={msg.avatar} name={msg.playerName} size="xs" />
                <div
                  className={`max-w-[78%] rounded-2xl px-3 py-1.5 text-xs leading-relaxed ${
                    isMe
                      ? 'bg-ink text-canvas rounded-tr-xs'
                      : 'bg-canvas border border-sand text-ink rounded-tl-xs'
                  }`}
                >
                  {!isMe && (
                    <div className="font-bold text-[10px] text-plum/75 mb-0.5">
                      {msg.playerName}
                    </div>
                  )}
                  <p className="break-words">{msg.text}</p>
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={handleSubmit} className="mt-2 flex items-center gap-1.5">
        <input
          type="text"
          maxLength={240}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Message table..."
          className="flex-1 min-w-0 rounded-full border border-sand bg-canvas px-3.5 py-2 text-xs font-medium text-ink placeholder:text-plum/45 focus:border-coral focus:outline-none"
        />
        <button
          type="submit"
          disabled={!text.trim() || sending}
          aria-label="Send chat message"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-coral text-canvas hover:brightness-105 disabled:opacity-45 transition cursor-pointer"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}
