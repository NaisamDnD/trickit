'use client';

import React from 'react';

interface EmptyStateProps {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}

export function EmptyState({ title, description, action, icon }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-3xl border border-sand bg-surface/70 px-6 py-14 text-center shadow-panel">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-canvas border border-sand shadow-sm">
        {icon ?? (
          <img src="/brand/favicon.svg" alt="LICK IT" className="h-9 w-9" />
        )}
      </div>
      <h3 className="font-display text-xl font-bold text-ink">{title}</h3>
      <p className="mt-2 max-w-md text-sm text-plum/80 leading-relaxed">{description}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
