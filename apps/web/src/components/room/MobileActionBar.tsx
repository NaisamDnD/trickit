'use client';

import React from 'react';
import { TEST_IDS } from '@/lib/test-ids';

export interface MobileActionBarProps {
  title: React.ReactNode;
  subtitle: React.ReactNode;
  action: React.ReactNode;
}

export function MobileActionBar({ title, subtitle, action }: MobileActionBarProps) {
  return (
    <div
      data-testid={TEST_IDS.mobileActionBar}
      className="fixed inset-x-0 bottom-0 z-40 md:hidden border-t border-gold-light/55 bg-night/96 backdrop-blur-md px-3.5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-10px_28px_rgba(4,10,16,0.72)]"
    >
      <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-xs italic text-cream">{title}</p>
          <p className="text-[11px] font-semibold text-gold-bright">{subtitle}</p>
        </div>
        {action}
      </div>
    </div>
  );
}
