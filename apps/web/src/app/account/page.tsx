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
  UserPlus,
} from 'lucide-react';
import { AVATAR_PRESETS } from '@lick-it/shared';
import { useGame } from '@/lib/game-store';
import { getSupabaseClient, isSupabaseConfigured } from '@/lib/supabase';
import { AvatarBadge, getAvatarPreset } from '@/components/AvatarBadge';
import {
  ChapterDivider,
  PageTurnShell,
  ParchmentSheet,
  WaxSealBadge,
  WoodlandHorizon,
} from '@/components/StorybookOrnaments';
import { playSound } from '@/lib/sound';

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
  const totalPoints = matches.reduce((sum, m) => sum + (m.final_score ?? 0), 0);
  const winRate = gamesPlayed > 0 ? Math.round((wins / gamesPlayed) * 100) : 0;
  const selectedPreset = getAvatarPreset(avatarId);

  return (
    <PageTurnShell chapterKey="account" className="min-h-[calc(100dvh-4rem)] bg-[#0F1F1C] overflow-x-hidden">
      {/* Midnight Forest Header Band */}
      <section className="surface-forest relative overflow-hidden border-b border-[#B69A62]/35 px-4 sm:px-6 lg:px-8 pt-10 pb-14 sm:pt-12 sm:pb-16">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-0 h-56 w-[min(90vw,680px)] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(212,186,130,0.18)_0%,transparent_70%)] blur-2xl"
        />
        <div className="relative z-10 mx-auto max-w-5xl">
          <ChapterDivider
            label="THE CHRONICLER'S LEDGER"
            tone="dark"
            className="max-w-md mx-auto sm:mx-0"
          />

          <div className="mt-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold text-[#F7EFE0]">
                Your Chronicler Profile
              </h1>
              <p className="mt-2 max-w-xl font-literary text-lg sm:text-xl italic text-[#D8C5A5]">
                Inscribe your name, choose your illustrated crest, and keep record of every chapter won.
              </p>
            </div>

            <WaxSealBadge tone={identity.supabaseUserId ? 'gold' : 'forest'}>
              {identity.supabaseUserId ? 'Cloud Chronicler' : 'Guest Traveler'}
            </WaxSealBadge>
          </div>
        </div>
        <WoodlandHorizon className="opacity-70" />
      </section>

      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
        {/* Open-Book Profile & Cloud Account Spread */}
        <ParchmentSheet ornate className="p-5 sm:p-8 lg:p-10">
          <div className="grid gap-8 lg:grid-cols-12 lg:gap-10">
            {/* Left Folio: Profile Editor */}
            <form
              onSubmit={handleSaveProfile}
              className="lg:col-span-7 space-y-6 lg:pr-6 lg:border-r lg:border-[#B69A62]/35"
            >
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 rounded-2xl border border-[#D8C5A5] bg-[#F7EFE0]/85 p-4">
                <AvatarBadge
                  avatarId={avatarId}
                  name={displayName || 'Player'}
                  size="lg"
                  isStoryteller
                />
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-display text-2xl font-bold text-[#172B27]">
                    {displayName.trim() || 'Guest Storyteller'}
                  </h2>
                  <p className="font-literary text-sm italic text-[#645244]">
                    {identity.email
                      ? `Signed in as ${identity.email}`
                      : 'Guest Mode — saved locally in this browser'}
                  </p>
                </div>
                {identity.supabaseUserId && (
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border border-[#B69A62]/60 bg-[#F0E5CF] px-4 py-2 text-xs font-bold text-[#713D46] hover:bg-[#713D46] hover:text-[#F7EFE0] transition cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out
                  </button>
                )}
              </div>

              <div>
                <label
                  htmlFor="account-nickname"
                  className="block font-literary text-xs font-bold uppercase tracking-[0.18em] text-[#645244]"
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
                  className="mt-1.5 w-full rounded-xl border border-[#B69A62]/60 bg-[#F7EFE0] px-4 py-3 text-base font-semibold text-[#342820] focus:border-[#713D46] focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <span className="font-literary text-xs font-bold uppercase tracking-[0.18em] text-[#645244]">
                    Illustrated Portrait Crest
                  </span>
                  <span className="font-literary text-xs italic text-[#713D46]">
                    {selectedPreset.name}
                  </span>
                </div>
                <div
                  className="grid grid-cols-4 sm:grid-cols-6 gap-2.5"
                  role="radiogroup"
                  aria-label="Choose portrait crest"
                >
                  {AVATAR_PRESETS.map((preset) => {
                    const selected = avatarId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setAvatarId(preset.id);
                          playSound('cardSelect');
                        }}
                        title={preset.name}
                        aria-label={preset.name}
                        aria-checked={selected}
                        role="radio"
                        className={`flex flex-col items-center gap-1 rounded-xl border p-2 transition cursor-pointer ${
                          selected
                            ? 'border-[#713D46] bg-[#F7EFE0] ring-2 ring-[#713D46]/30 shadow-xs'
                            : 'border-[#D8C5A5] bg-[#F7EFE0]/55 hover:border-[#B69A62]'
                        }`}
                      >
                        <AvatarBadge avatarId={preset.id} name={preset.name} size="md" />
                        <span className="w-full truncate text-center text-[10px] font-semibold text-[#342820]">
                          {preset.name.split(' ')[0]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-1">
                <button
                  type="submit"
                  className="wax-seal-btn inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-bold cursor-pointer"
                >
                  {savedNotice ? (
                    <Check className="h-4 w-4 text-[#D4BA82]" />
                  ) : (
                    <Save className="h-4 w-4 text-[#D4BA82]" />
                  )}
                  {savedNotice ? 'Profile Inscribed!' : 'Save Profile'}
                </button>
              </div>
            </form>

            {/* Right Folio: Optional Cloud Account */}
            <div className="lg:col-span-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#B69A62]" />
                  <span className="font-literary text-xs font-bold uppercase tracking-[0.2em] text-[#713D46]">
                    Cloud Archive
                  </span>
                </div>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#172B27]">
                  {identity.supabaseUserId ? 'Synced Ledger Active' : 'Optional Cloud Account'}
                </h2>

                {identity.supabaseUserId ? (
                  <div className="mt-4 space-y-4">
                    <p className="font-literary text-base italic leading-relaxed text-[#645244]">
                      Your Chronicler identity and match records are safely preserved across devices.
                    </p>
                    <div className="rounded-xl border border-[#B69A62]/50 bg-[#F7EFE0] p-4 text-sm text-[#342820]">
                      <p className="font-literary text-xs uppercase tracking-[0.16em] text-[#645244]">
                        Registered Scroll
                      </p>
                      <p className="mt-1 font-semibold break-all">{identity.email}</p>
                    </div>
                  </div>
                ) : !supabaseEnabled ? (
                  <div className="mt-4 rounded-2xl border border-[#D8C5A5] bg-[#F7EFE0]/85 p-5">
                    <p className="font-literary text-base leading-relaxed text-[#645244]">
                      You&apos;re playing in instant <strong className="text-[#172B27]">Guest Mode</strong>.
                      Cloud accounts are currently disabled in this environment (no Supabase keys
                      configured). Your nickname, illustrated crest, and preferences remain saved
                      locally in your browser.
                    </p>
                  </div>
                ) : (
                  <form onSubmit={handleAuthSubmit} className="mt-4 space-y-3.5">
                    <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#D8C5A5] bg-[#D8C5A5]/45 p-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('login');
                          setAuthError(null);
                        }}
                        className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold cursor-pointer transition ${
                          authMode === 'login'
                            ? 'bg-[#172B27] text-[#F7EFE0]'
                            : 'text-[#645244] hover:text-[#172B27]'
                        }`}
                      >
                        <LogIn className="h-3.5 w-3.5 text-[#D4BA82]" />
                        Sign In
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('signup');
                          setAuthError(null);
                        }}
                        className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold cursor-pointer transition ${
                          authMode === 'signup'
                            ? 'bg-[#172B27] text-[#F7EFE0]'
                            : 'text-[#645244] hover:text-[#172B27]'
                        }`}
                      >
                        <UserPlus className="h-3.5 w-3.5 text-[#D4BA82]" />
                        Sign Up
                      </button>
                    </div>

                    {authError && (
                      <div className="rounded-xl border border-[#713D46]/45 bg-[#713D46]/10 px-3.5 py-2.5 text-xs font-semibold text-[#572C34]">
                        {authError}
                      </div>
                    )}
                    {authMessage && (
                      <div className="rounded-xl border border-[#172B27]/35 bg-[#172B27]/10 px-3.5 py-2.5 text-xs font-semibold text-[#172B27]">
                        {authMessage}
                      </div>
                    )}

                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email address"
                      className="w-full rounded-xl border border-[#B69A62]/60 bg-[#F7EFE0] px-4 py-2.5 text-sm font-medium text-[#342820] focus:border-[#713D46] focus:outline-none"
                    />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password (min 6 characters)"
                      className="w-full rounded-xl border border-[#B69A62]/60 bg-[#F7EFE0] px-4 py-2.5 text-sm font-medium text-[#342820] focus:border-[#713D46] focus:outline-none"
                    />

                    <button
                      type="submit"
                      disabled={authLoading}
                      className="wax-seal-btn w-full min-h-[44px] rounded-full px-6 py-2.5 text-sm font-bold disabled:opacity-55 cursor-pointer"
                    >
                      {authLoading
                        ? 'Consulting Archive...'
                        : authMode === 'login'
                          ? 'Sign In'
                          : 'Create Account'}
                    </button>
                  </form>
                )}
              </div>

              <p className="mt-6 font-literary text-xs italic text-[#645244] border-t border-[#D8C5A5] pt-3">
                Accounts are always optional — you can host or join any table immediately as a guest.
              </p>
            </div>
          </div>
        </ParchmentSheet>

        {/* Chronicled Statistics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Games Played', value: String(gamesPlayed), accent: 'text-[#172B27]' },
            { label: 'Victories', value: String(wins), accent: 'text-[#713D46]' },
            { label: 'Total Points', value: String(totalPoints), accent: 'text-[#B69A62]' },
            { label: 'Win Rate', value: `${winRate}%`, accent: 'text-[#172B27]' },
          ].map((stat) => (
            <ParchmentSheet key={stat.label} className="p-5 text-center">
              <span className="font-literary text-xs font-bold uppercase tracking-[0.18em] text-[#645244]">
                {stat.label}
              </span>
              <p className={`mt-2 font-display text-3xl sm:text-4xl font-bold ${stat.accent}`}>
                {stat.value}
              </p>
            </ParchmentSheet>
          ))}
        </div>

        {/* Match History Ledger */}
        <ParchmentSheet ornate className="p-6 sm:p-8">
          <div className="flex items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-2.5">
              <History className="h-5 w-5 text-[#713D46]" />
              <h2 className="font-display text-2xl font-bold text-[#172B27]">
                Match History Ledger
              </h2>
            </div>
            <span className="font-literary text-xs italic text-[#645244]">
              Last 10 Chapters
            </span>
          </div>

          {matches.length === 0 ? (
            <div className="flex items-center gap-3.5 rounded-2xl border border-[#D8C5A5] bg-[#F7EFE0]/85 p-5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#B69A62]/60 bg-[#172B27] text-[#D4BA82]">
                <Award className="h-5 w-5" />
              </div>
              <p className="font-literary text-base italic text-[#645244]">
                {identity.supabaseUserId
                  ? 'No completed chapters recorded yet. Finish a game to see your chronicle inscribed here.'
                  : 'Sign in with a cloud account to persist your match ledger across sessions.'}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#D8C5A5] rounded-2xl border border-[#D8C5A5] bg-[#F7EFE0]/80 overflow-hidden">
              {matches.map((m) => (
                <li
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-sm"
                >
                  <div className="flex items-center gap-3">
                    <WaxSealBadge tone={m.placement === 1 ? 'gold' : 'forest'}>
                      #{m.placement ?? '—'}
                    </WaxSealBadge>
                    <div>
                      <p className="font-display font-bold text-[#172B27]">
                        {m.placement === 1 ? 'Chapter Victor' : `Finished #${m.placement ?? '—'}`}
                      </p>
                      {m.created_at && (
                        <p className="font-literary text-xs italic text-[#645244]">
                          {new Date(m.created_at).toLocaleDateString()}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="font-code text-sm font-bold text-[#713D46]">
                    {m.final_score ?? 0} pts
                  </span>
                </li>
              ))}
            </ul>
          )}
        </ParchmentSheet>
      </div>
    </PageTurnShell>
  );
}
