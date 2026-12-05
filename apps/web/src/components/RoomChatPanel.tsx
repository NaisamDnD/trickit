'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Feather, Send } from 'lucide-react';
import { CHAT_MAX_LENGTH, type ChatMessage } from '@lick-it/shared';
import { AvatarBadge } from './AvatarBadge';
import { ParchmentSheet } from './StorybookOrnaments';

interface RoomChatPanelProps {
  messages: ChatMessage[];
  myPlayerId: string;
  onSend: (text: string) => Promise<void>;
}

export function RoomChatPanel({ messages, myPlayerId, onSend }: RoomChatPanelProps) {
  const inputId = useId();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setText('');
    try {
      await onSend(trimmed);
    } finally {
      setSending(false);
    }
  };

  return (
    <ParchmentSheet className="p-4">
      <div className="flex flex-col h-[310px] lg:h-[350px]">
        <div className="flex items-center gap-2 pb-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#202A46] text-[#EBD191] border border-[#D4BA82]/60 shadow-xs">
            <Feather className="h-3.5 w-3.5" />
          </span>
          <h3 className="font-fantasy text-sm sm:text-base font-bold text-[#2E221A]">
            Table Whispers
          </h3>
        </div>

        <div className="gold-hairline" />

        <div ref={listRef} className="flex-1 overflow-y-auto py-3 space-y-2.5 pr-1">
          {messages.length === 0 ? (
            <p className="text-center font-display text-sm text-[#5F4D3E] py-8 px-2">
              Share a quiet word with the table. Clues are whispered separately during the tale.
            </p>
          ) : (
            messages.map((msg) => {
              if (msg.isSystem) {
                return (
                  <div
                    key={msg.id}
                    className="flex items-center gap-2 py-0.5 text-center text-[11px] font-display text-[#5F4D3E] px-2"
                  >
                    <span className="gold-hairline flex-1 opacity-60" />
                    <span>{msg.text}</span>
                    <span className="gold-hairline flex-1 opacity-60" />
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
                        ? 'bg-[#202A46] text-[#F8F0DF] border border-[#D4BA82]/45 rounded-tr-xs'
                        : 'bg-[#FFFBF2] border border-[#C6A76C]/65 text-[#2E221A] rounded-tl-xs'
                    }`}
                  >
                    {!isMe && (
                      <div className="font-display font-bold text-[10px] text-[#713D46] mb-0.5">
                        {msg.playerName}
                      </div>
                    )}
                    <p className="break-words">{msg.text}</p>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="gold-hairline mb-2.5" />

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <label htmlFor={inputId} className="sr-only">
            Chat message
          </label>
          <input
            id={inputId}
            type="text"
            maxLength={CHAT_MAX_LENGTH}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Whisper to the table..."
            className="flex-1 min-w-0 rounded-full border border-[#C6A76C]/70 bg-[#FFFBF2] px-3.5 py-2 text-base sm:text-sm font-medium text-[#2E221A] placeholder:text-[#5F4D3E] focus:border-[#713D46] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#713D46]"
          />
          <button
            type="submit"
            disabled={!text.trim() || sending}
            aria-label="Send chat message"
            className="wax-seal-btn flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full disabled:opacity-75 disabled:saturate-50 cursor-pointer"
          >
            <Send className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
          </button>
        </form>
      </div>
    </ParchmentSheet>
  );
}
