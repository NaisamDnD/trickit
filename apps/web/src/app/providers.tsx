'use client';

import React from 'react';
import { AppProviders } from '@/lib/app-providers';
import { GameProvider, useGame } from '@/lib/game-store';
import { ServerReachabilityProvider } from '@/lib/server-reachability';
import { useTableEffects } from '@/lib/table-effects';

function TableEffects() {
  useTableEffects(useGame().gameState);
  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <AppProviders>
      <GameProvider>
        <ServerReachabilityProvider>
          <TableEffects />
          {children}
        </ServerReachabilityProvider>
      </GameProvider>
    </AppProviders>
  );
}
