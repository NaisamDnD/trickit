'use client';

import React, { useEffect, useState } from 'react';
import {
  Award,
  Check,
  History,
  LogIn,
  LogOut,
  Save,
  Sparkles,
  User as UserIcon,
  UserPlus,
} from 'lucide-react';
import { AVATAR_PRESETS } from '@lick-it/shared';
import { useGame } from '@/lib/game-store';
import { getSupabaseClient, isSupabaseConfigured } from '@/lib/supabase';
import { AvatarBadge } from '@/components/AvatarBadge';

interface MatchRecord {
  id: string;
  room_code?: string;
  final_score?: number;
  placement?: number;
  created_at?: string;
}

export default function AccountPage() {
  const { identity, updateIdentity, refreshIdentityFromAuth, pushToast } = useGame();
  const supabaseEnabled = isSupabaseConfigured();

  const [displayName, setDisplayName] = useState(identity.displayName);
  const [avatarId, setAvatarId] = useState(identity.avatarId);
  const [savedNotice, setSavedNotice] = useState(false);

  // Auth form state
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [matches, setMatches] = useState<MatchRecord[]>([]);

  useEffect(() => {
    setDisplayName(identity.displayName);
    setAvatarId(identity.avatarId);
  }, [identity.displayName, identity.avatarId]);

  useEffect(() => {
    if (!supabaseEnabled || !identity.supabaseUserId) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    void supabase
      .from('match_participants')
      .select('id, final_score, placement, created_at')
      .eq('user_id', identity.supabaseUserId)
      .order('created_at', { ascending: false })
      .limit(10)
      .then(({ data }) => {
        if (Array.isArray(data)) {
          setMatches(data as MatchRecord[]);
        }
      });
  }, [supabaseEnabled, identity.supabaseUserId]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) return;

    await updateIdentity({ displayName: trimmed, avatarId });

    const supabase = getSupabaseClient();
    if (supabase && identity.supabaseUserId) {
      await supabase.auth.updateUser({
        data: { display_name: trimmed, avatar_id: avatarId },
      });
    }

    setSavedNotice(true);
    pushToast('Profile saved!', 'success');
    setTimeout(() => setSavedNotice(false), 2200);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthMessage(null);
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setAuthLoading(true);
    try {
      if (authMode === 'signup') {
        const { error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              display_name: displayName.trim() || email.split('@')[0],
              avatar_id: avatarId,
            },
          },
        });
        if (error) {
          setAuthError(error.message);
        } else {
          setAuthMessage('Account created! Check your email if confirmation is enabled.');
          await refreshIdentityFromAuth();
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) {
          setAuthError(error.message);
        } else {
          await refreshIdentityFromAuth();
          pushToast('Signed in successfully!', 'success');
        }
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    await refreshIdentityFromAuth();
    setMatches([]);
    pushToast('Signed out. Playing in guest mode.', 'info');
  };

  const gamesPlayed = matches.length;
  const wins = matches.filter((m) => m.placement === 1).length;
  const bestScore = matches.reduce((max, m) => Math.max(max, m.final_score ?? 0), 0);

  return (
    <div className="mx-auto w-full max-w-4xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      <div>
        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.14em] text-coral">
          <UserIcon className="h-3.5 w-3.5" />
          Player Profile
        </span>
        <h1 className="mt-1 font-display text-3xl sm:text-4xl font-extrabold text-ink">
          Your LICK IT Account
        </h1>
        <p className="mt-1.5 text-sm text-plum/80">
          Customize your nickname and storybook avatar. Sign in optionally to sync stats across
          devices.
        </p>
      </div>

      {/* Profile Editor Card */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-3xl border border-sand bg-surface/80 p-6 shadow-panel space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <AvatarBadge avatarId={avatarId} name={displayName || 'Player'} size="lg" />
          <div className="flex-1">
            <h2 className="font-display text-xl font-bold text-ink">
              {displayName || 'Guest Storyteller'}
            </h2>
            <p className="text-xs font-medium text-plum/70">
              {identity.email
                ? `Signed in as ${identity.email}`
                : 'Guest Mode — saved locally in this browser'}
            </p>
          </div>
          {identity.supabaseUserId && (
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 rounded-full border border-sand bg-canvas px-4 py-2 text-xs font-bold text-plum hover:text-coral transition cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          )}
        </div>

        <div>
          <label
            htmlFor="account-nickname"
            className="block text-xs font-bold uppercase tracking-[0.12em] text-plum/80"
          >
            Display Name
          </label>
          <input
            id="account-nickname"
            type="text"
            maxLength={24}
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Your tabletop name"
            className="mt-1.5 w-full max-w-md rounded-2xl border border-sand bg-canvas px-4 py-2.5 text-base font-semibold text-ink focus:border-coral focus:outline-none"
          />
        </div>

        <div>
          <span className="block text-xs font-bold uppercase tracking-[0.12em] text-plum/80 mb-2">
            Avatar Emblem
          </span>
          <div className="flex flex-wrap gap-2.5">
            {AVATAR_PRESETS.map((preset) => {
              const selected = avatarId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setAvatarId(preset.id)}
                  className={`flex items-center gap-2 rounded-full border-2 px-3 py-1.5 text-sm font-semibold transition cursor-pointer ${
                    selected
                      ? 'border-coral bg-canvas shadow-xs'
                      : 'border-sand bg-canvas/60 hover:bg-canvas'
                  }`}
                >
                  <span
                    className="flex h-6 w-6 items-center justify-center rounded-full text-sm"
                    style={{ backgroundColor: preset.bgColor }}
                  >
                    {preset.emoji}
                  </span>
                  <span className="text-xs text-ink">{preset.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-full bg-coral px-5 py-2.5 text-sm font-bold text-canvas shadow-sm hover:brightness-105 transition cursor-pointer"
          >
            {savedNotice ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
            {savedNotice ? 'Saved!' : 'Save Profile'}
          </button>
        </div>
      </form>

      {/* Supabase Optional Auth Section */}
      {!identity.supabaseUserId && (
        <div className="rounded-3xl border border-sand bg-surface/80 p-6 shadow-panel">
          <div className="flex items-center gap-2 mb-2">
            <Sparkles className="h-4 w-4 text-gold" />
            <h2 className="font-display text-xl font-bold text-ink">
              Optional Cloud Account
            </h2>
          </div>

          {!supabaseEnabled ? (
            <p className="text-sm text-plum/80 leading-relaxed">
              You&apos;re playing in instant <strong>Guest Mode</strong>! Cloud accounts are
              currently disabled in this environment (no Supabase keys configured). Your nickname,
              avatar, and preferences remain saved locally in your browser.
            </p>
          ) : (
            <form onSubmit={handleAuthSubmit} className="mt-4 max-w-md space-y-4">
              <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-canvas p-1 border border-sand">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setAuthError(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold cursor-pointer ${
                    authMode === 'login' ? 'bg-ink text-canvas' : 'text-plum'
                  }`}
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signup');
                    setAuthError(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold cursor-pointer ${
                    authMode === 'signup' ? 'bg-ink text-canvas' : 'text-plum'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Create Account
                </button>
              </div>

              {authError && (
                <div className="rounded-2xl border border-coral/40 bg-[#FFF2EF] px-4 py-2.5 text-sm text-ink">
                  {authError}
                </div>
              )}
              {authMessage && (
                <div className="rounded-2xl border border-teal/40 bg-[#EDF8F6] px-4 py-2.5 text-sm text-ink">
                  {authMessage}
                </div>
              )}

              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email address"
                className="w-full rounded-2xl border border-sand bg-canvas px-4 py-2.5 text-sm font-medium text-ink focus:border-coral focus:outline-none"
              />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password (min 6 characters)"
                className="w-full rounded-2xl border border-sand bg-canvas px-4 py-2.5 text-sm font-medium text-ink focus:border-coral focus:outline-none"
              />

              <button
                type="submit"
                disabled={authLoading}
                className="rounded-full bg-ink px-6 py-2.5 text-sm font-bold text-canvas hover:bg-coral disabled:opacity-50 transition cursor-pointer"
              >
                {authLoading
                  ? 'Please wait...'
                  : authMode === 'login'
                    ? 'Sign In'
                    : 'Create Account'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Player Statistics & Match History */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-3xl border border-sand bg-surface/75 p-5 shadow-panel">
          <span className="text-xs font-bold uppercase tracking-wider text-plum/70">
            Matches Played
          </span>
          <p className="mt-2 font-code text-3xl font-bold text-ink">{gamesPlayed}</p>
        </div>
        <div className="rounded-3xl border border-sand bg-surface/75 p-5 shadow-panel">
          <span className="text-xs font-bold uppercase tracking-wider text-plum/70">
            Victories
          </span>
          <p className="mt-2 font-code text-3xl font-bold text-teal">{wins}</p>
        </div>
        <div className="rounded-3xl border border-sand bg-surface/75 p-5 shadow-panel">
          <span className="text-xs font-bold uppercase tracking-wider text-plum/70">
            Best Score
          </span>
          <p className="mt-2 font-code text-3xl font-bold text-gold">{bestScore}</p>
        </div>
      </div>

      <div className="rounded-3xl border border-sand bg-surface/75 p-6 shadow-panel">
        <div className="flex items-center gap-2 mb-3">
          <History className="h-4 w-4 text-lavender" />
          <h2 className="font-display text-xl font-bold text-ink">Recent Match History</h2>
        </div>
        {matches.length === 0 ? (
          <div className="flex items-center gap-3 rounded-2xl border border-sand bg-canvas p-4 text-sm text-plum/80">
            <Award className="h-5 w-5 text-gold shrink-0" />
            <span>
              {identity.supabaseUserId
                ? 'No completed matches recorded yet. Finish a game to see your history here!'
                : 'Sign in with a cloud account to persist your match history across sessions.'}
            </span>
          </div>
        ) : (
          <ul className="space-y-2">
            {matches.map((m) => (
              <li
                key={m.id}
                className="flex items-center justify-between rounded-2xl border border-sand bg-canvas px-4 py-3 text-sm"
              >
                <span className="font-semibold text-ink">
                  Placement #{m.placement ?? '—'}
                </span>
                <span className="font-code font-bold text-teal">{m.final_score ?? 0} pts</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
