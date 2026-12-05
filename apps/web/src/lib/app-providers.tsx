'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { LazyMotion, MotionConfig, domAnimation, useReducedMotionConfig } from 'framer-motion';
import { stopBackgroundMusic, syncBackgroundMusic } from './music';
import {
  DEFAULT_PREFERENCES,
  loadPreferences,
  savePreferences,
  type Preferences,
} from './preferences';

type ToastTone = 'info' | 'success' | 'error';

interface ToastNotice {
  id: string;
  tone: ToastTone;
  message: string;
}

interface PreferencesContextValue {
  preferences: Preferences;
  updatePreferences: (updates: Partial<Preferences>) => void;
}

type PushToast = (message: string, tone?: ToastTone) => void;

const PreferencesContext = createContext<PreferencesContextValue | null>(null);
const ToastContext = createContext<PushToast | null>(null);

function syncMusic(preferences: Preferences): void {
  syncBackgroundMusic({ enabled: preferences.musicEnabled, volume: preferences.musicVolume });
}

/** App-wide preferences, toasts and framer-motion setup (`m.*` components with the app's reduced-motion choice). */
export function AppProviders({ children }: { children: React.ReactNode }) {
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFERENCES);
  const preferencesRef = useRef(preferences);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  useEffect(() => {
    const loaded = loadPreferences();
    preferencesRef.current = loaded;
    setPreferences(loaded);
    syncMusic(loaded);
    return () => stopBackgroundMusic();
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.reducedMotion = String(preferences.reducedMotion);
    root.dataset.highContrast = String(preferences.highContrast);
  }, [preferences.reducedMotion, preferences.highContrast]);

  const updatePreferences = useCallback((updates: Partial<Preferences>) => {
    const next = { ...preferencesRef.current, ...updates };
    preferencesRef.current = next;
    savePreferences(next);
    syncMusic(next);
    setPreferences(next);
  }, []);

  const pushToast = useCallback<PushToast>((message, tone = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const preferencesValue = useMemo(
    () => ({ preferences, updatePreferences }),
    [preferences, updatePreferences],
  );

  return (
    <PreferencesContext.Provider value={preferencesValue}>
      <ToastContext.Provider value={pushToast}>
        <LazyMotion features={domAnimation} strict>
          <MotionConfig reducedMotion={preferences.reducedMotion ? 'always' : 'user'}>
            {children}

            {toasts.length > 0 && (
              <div
                className="fixed z-[80] flex flex-col gap-2 max-w-xs sm:max-w-sm pointer-events-none"
                style={{
                  bottom: 'calc(1.25rem + env(safe-area-inset-bottom))',
                  right: 'calc(1rem + env(safe-area-inset-right))',
                }}
              >
                {toasts.map((toast) => (
                  <div
                    key={toast.id}
                    className={`pointer-events-auto rounded-2xl border px-4 py-2.5 text-sm font-medium shadow-panel backdrop-blur-sm ${
                      toast.tone === 'error'
                        ? 'border-burgundy/40 bg-[#FFF2EF] text-ink'
                        : toast.tone === 'success'
                          ? 'border-woodland/40 bg-[#EDF8F6] text-ink'
                          : 'border-aged-paper bg-parchment-light text-ink'
                    }`}
                  >
                    {toast.message}
                  </div>
                ))}
              </div>
            )}
          </MotionConfig>
        </LazyMotion>
      </ToastContext.Provider>
    </PreferencesContext.Provider>
  );
}

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error('usePreferences must be used within AppProviders');
  return ctx;
}

export function useToast(): PushToast {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within AppProviders');
  return ctx;
}

/** OS reduced-motion setting or the app's own toggle, as resolved by `MotionConfig`. */
export function useReducedMotion(): boolean {
  return Boolean(useReducedMotionConfig());
}
