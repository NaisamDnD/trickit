'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { RoomEntryGate } from '@/components/room/RoomEntryGate';

export default function RoomPage() {
  const params = useParams<{ code: string }>();
  const routeCode = String(params?.code ?? '').trim().toUpperCase();

  return <RoomEntryGate routeCode={routeCode} />;
}
