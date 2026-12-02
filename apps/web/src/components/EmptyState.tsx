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
    <ParchmentSheet ornate className="px-6 py-12 sm:py-14 text-center">
      <div className="flex flex-col items-center justify-center">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-[#B69A62]/55 bg-[#172B27] text-[#D4BA82] shadow-md">
          {icon ?? <img src="/brand/favicon.svg" alt="LICK IT" className="h-10 w-10" />}
        </div>

        <ChapterDivider tone="light" className="w-36 mb-3" />

        <h3 className="font-display text-xl sm:text-2xl font-bold text-[#172B27]">{title}</h3>
        <p className="mt-2 max-w-md font-literary text-base sm:text-lg italic text-[#645244] leading-relaxed">
          {description}
        </p>
        {action && <div className="mt-6">{action}</div>}
      </div>
    </ParchmentSheet>
  );
}
