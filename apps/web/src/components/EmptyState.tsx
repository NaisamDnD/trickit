'use client';

import React from 'react';
import { ChapterDivider, ParchmentSheet } from './StorybookOrnaments';

interface EmptyStateProps {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}

export function EmptyState({ title, description, action, icon }: EmptyStateProps) {
  return (
    <ParchmentSheet ornate className="px-6 py-10 sm:py-12 text-center">
      <div className="flex flex-col items-center justify-center">
        {icon ? (
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-[#B69A62]/65 bg-[#172B27] text-[#EBD191] shadow-md">
            {icon}
          </div>
        ) : (
          <div className="relative mb-3">
            <img
              src="/assets/characters/vesper-thinking.webp"
              alt="Vesper the Lantern-Keeper waiting for a new tale"
              className="h-32 sm:h-36 w-auto drop-shadow-[0_10px_18px_rgba(30,20,12,0.32)] select-none"
              draggable={false}
            />
          </div>
        )}

        <ChapterDivider tone="light" className="w-48 mb-3" />

        <h3 className="font-fantasy text-xl sm:text-2xl font-bold text-[#172B27]">{title}</h3>
        <p className="mt-2 max-w-md font-display italic text-base sm:text-lg text-[#5F4D3E] leading-relaxed">
          {description}
        </p>
        {action && <div className="mt-6">{action}</div>}
      </div>
    </ParchmentSheet>
  );
}
