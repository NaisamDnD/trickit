'use client';

import { useCallback, useRef, useState } from 'react';

export function useRoomActions() {
  const [actionBusy, setActionBusy] = useState(false);
  const [seatBusy, setSeatBusy] = useState(false);
  const actionBusyRef = useRef(false);
  const seatBusyRef = useRef(false);

  const runAction = useCallback(async (fn: () => Promise<unknown>) => {
    if (actionBusyRef.current) return;
    actionBusyRef.current = true;
    setActionBusy(true);
    try {
      await fn();
    } finally {
      actionBusyRef.current = false;
      setActionBusy(false);
    }
  }, []);

  const runSeatAction = useCallback(async (fn: () => Promise<unknown>) => {
    if (seatBusyRef.current) return;
    seatBusyRef.current = true;
    setSeatBusy(true);
    try {
      await fn();
    } finally {
      seatBusyRef.current = false;
      setSeatBusy(false);
    }
  }, []);

  const resetActionBusy = useCallback(() => {
    actionBusyRef.current = false;
    setActionBusy(false);
  }, []);

  return {
    actionBusy,
    seatBusy,
    runAction,
    runSeatAction,
    resetActionBusy,
  };
}
