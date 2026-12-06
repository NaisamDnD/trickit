'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Award,
  Check,
  History,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  Save,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { AVATAR_PRESETS, DEFAULT_AVATAR_ID, DISPLAY_NAME_MAX_LENGTH } from '@lick-it/shared';
import { useToast } from '@/lib/app-providers';
import { useGame } from '@/lib/game-store';
import {
  clearLocalIdentityOnSignOut,
  normalizeProfileUsername,
  sanitizeProfileUsername,
} from '@/lib/identity';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  parseAuthCallbackParams,
} from '@/lib/supabase';
import { AvatarBadge, getAvatarPreset } from '@/components/AvatarBadge';
import {
  ChapterDivider,
  MidnightPanel,
  PageTurnShell,
  ParchmentSheet,
  WaxSealBadge,
} from '@/components/StorybookOrnaments';
import { AmbientFireflies, RealmBackdrop } from '@/components/FantasyAtmosphere';
import { playSound } from '@/lib/sound';
import { BadgeList } from '@/components/BadgeList';
import { PLAYER_STATS_COLUMNS, type PlayerStats } from '@/lib/badges';

interface MatchRecord {
  id: string;
  room_code?: string | null;
  final_score?: number;
  placement?: number;
  created_at?: string;
}

interface RawGamePlayerRow {
  id: string;
  final_score?: number | null;
  placement?: number | null;
  created_at?: string | null;
  games?: { room_code?: string | null } | Array<{ room_code?: string | null }> | null;
}

function extractRoomCode(games: RawGamePlayerRow['games']): string | null {
  if (!games) return null;
  if (Array.isArray(games)) {
    return games[0]?.room_code ?? null;
  }
  return games.room_code ?? null;
}

export default function AccountPage() {
  const { identity, updateIdentity, refreshIdentityFromAuth } = useGame();
  const pushToast = useToast();
  const supabaseEnabled = isSupabaseConfigured();

  const [displayName, setDisplayName] = useState(identity.displayName);
  const [avatarId, setAvatarId] = useState(identity.avatarId);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const [authMode, setAuthMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState<string | null>(null);

  const [recoveryMode, setRecoveryMode] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [stats, setStats] = useState<PlayerStats | null>(null);
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [ledgerError, setLedgerError] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(identity.displayName);
    setAvatarId(identity.avatarId);
  }, [identity.displayName, identity.avatarId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const parsed = parseAuthCallbackParams(window.location.hash, window.location.search);
    if (parsed.error) {
      const friendlyError =
        parsed.errorCode === 'otp_expired'
          ? 'That email link has expired or was already used. Request a new confirmation or password reset email below.'
          : parsed.error;
      setAuthError(friendlyError);
      setAuthMessage(null);
      window.history.replaceState(null, '', window.location.pathname);
    }

    if (parsed.isRecovery) {
      setRecoveryMode(true);
      setAuthError(null);
      setAuthMessage('Choose a new password for your account.');
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryMode(true);
        setAuthError(null);
        setAuthMessage('Choose a new password for your account.');
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!supabaseEnabled || !identity.supabaseUserId) {
      setStats(null);
      setMatches([]);
      setLedgerError(null);
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      setStats(null);
      setMatches([]);
      setLedgerError(null);
      return;
    }

    let cancelled = false;
    setLedgerError(null);

    void Promise.all([
      supabase
        .from('player_statistics')
        .select(PLAYER_STATS_COLUMNS)
        .eq('player_id', identity.supabaseUserId)
        .maybeSingle(),
      supabase
        .from('game_players')
        .select('id, final_score, placement, created_at, games(room_code)')
        .eq('player_id', identity.supabaseUserId)
        .order('created_at', { ascending: false })
        .limit(10),
    ])
      .then(([statsRes, matchesRes]) => {
        if (cancelled) return;

        const errors: string[] = [];
        if (statsRes.error) {
          errors.push(`Statistics: ${statsRes.error.message}`);
          setStats(null);
        } else {
          setStats((statsRes.data as PlayerStats | null) ?? null);
        }

        if (matchesRes.error) {
          errors.push(`Match history: ${matchesRes.error.message}`);
          setMatches([]);
        } else if (Array.isArray(matchesRes.data)) {
          const rows = (matchesRes.data as RawGamePlayerRow[]).map((row) => ({
            id: row.id,
            room_code: extractRoomCode(row.games),
            final_score: row.final_score ?? undefined,
            placement: row.placement ?? undefined,
            created_at: row.created_at ?? undefined,
          }));
          setMatches(rows);
        } else {
          setMatches([]);
        }

        setLedgerError(errors.length > 0 ? errors.join(' · ') : null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setStats(null);
        setMatches([]);
        setLedgerError(
          err instanceof Error ? err.message : 'Unable to load your chronicle right now.',
        );
      });

    return () => {
      cancelled = true;
    };
  }, [supabaseEnabled, identity.supabaseUserId]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setSavedNotice(false);

    const sanitized = sanitizeProfileUsername(displayName);
    if (!sanitized) {
      setProfileError('Please enter a display name.');
      return;
    }

    const supabase = getSupabaseClient();
    if (supabase && identity.supabaseUserId) {
      if (sanitized.length < 2) {
        setProfileError('Display name must be at least 2 characters for a cloud account.');
        return;
      }

      const normalizedUsername = normalizeProfileUsername(sanitized);
      setProfileSaving(true);
      try {
        const { error: dbError } = await supabase
          .from('profiles')
          .update({
            username: normalizedUsername,
            avatar_url: avatarId,
          })
          .eq('id', identity.supabaseUserId);

        if (dbError) {
          const message =
            dbError.code === '23505'
              ? 'That display name is already taken. Please choose another.'
              : dbError.message;
          setProfileError(message);
          pushToast(message, 'error');
          return;
        }

        const { error: authUpdateError } = await supabase.auth.updateUser({
          data: { display_name: normalizedUsername, avatar_id: avatarId },
        });

        if (authUpdateError) {
          setProfileError(authUpdateError.message);
          pushToast(authUpdateError.message, 'error');
          return;
        }

        await updateIdentity({ displayName: normalizedUsername, avatarId });
        setDisplayName(normalizedUsername);
        setSavedNotice(true);
        pushToast('Profile saved', 'success');
        setTimeout(() => setSavedNotice(false), 2200);
      } finally {
        setProfileSaving(false);
      }
      return;
    }

    await updateIdentity({ displayName: sanitized, avatarId });
    setDisplayName(sanitized);
    setSavedNotice(true);
    pushToast('Profile saved', 'success');
    setTimeout(() => setSavedNotice(false), 2200);
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthMessage(null);
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setAuthLoading(true);
    // On success the browser leaves for Google and returns to /account with the session in the URL.
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/account` },
    });
    if (error) {
      setAuthError(error.message);
      setAuthLoading(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthMessage(null);
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const trimmedEmail = email.trim();
    const accountRedirectUrl =
      typeof window !== 'undefined' ? `${window.location.origin}/account` : undefined;

    setAuthLoading(true);
    try {
      if (authMode === 'reset') {
        const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
          redirectTo: accountRedirectUrl,
        });
        if (error) {
          setAuthError(error.message);
        } else {
          setAuthMessage(
            'If an account exists for that email, a password reset link has been sent.',
          );
        }
        return;
      }

      if (authMode === 'signup') {
        const initialName = normalizeProfileUsername(
          displayName || trimmedEmail.split('@')[0] || 'player',
        );
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            emailRedirectTo: accountRedirectUrl,
            data: {
              display_name: initialName,
              avatar_id: avatarId,
            },
          },
        });
        if (error) {
          setAuthError(error.message);
        } else if (
          data.user &&
          Array.isArray(data.user.identities) &&
          data.user.identities.length === 0
        ) {
          // Supabase returns an obfuscated user with empty identities when email already exists.
          setPendingConfirmationEmail(null);
          setAuthError(
            'An account with this email already exists. Try signing in or resetting your password.',
          );
        } else if (data.session) {
          setPendingConfirmationEmail(null);
          setAuthMessage('Account created and signed in.');
          await refreshIdentityFromAuth();
          pushToast('Account created', 'success');
        } else {
          setPendingConfirmationEmail(trimmedEmail);
          setAuthMessage(
            'Account created. Check your email for the confirmation link before signing in.',
          );
          await refreshIdentityFromAuth();
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (error) {
          setAuthError(error.message);
          if (/confirm/i.test(error.message)) {
            setPendingConfirmationEmail(trimmedEmail);
          }
        } else {
          setPendingConfirmationEmail(null);
          await refreshIdentityFromAuth();
          pushToast('Signed in', 'success');
        }
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleResendConfirmation = async () => {
    const targetEmail = (pendingConfirmationEmail || email).trim();
    if (!targetEmail) {
      setAuthError('Enter your email address first to resend confirmation.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;

    setAuthError(null);
    setAuthMessage(null);
    setResendLoading(true);
    try {
      const accountRedirectUrl =
        typeof window !== 'undefined' ? `${window.location.origin}/account` : undefined;
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: targetEmail,
        options: {
          emailRedirectTo: accountRedirectUrl,
        },
      });
      if (error) {
        setAuthError(error.message);
      } else {
        setPendingConfirmationEmail(targetEmail);
        setAuthMessage(`Confirmation email resent to ${targetEmail}. Check your inbox.`);
      }
    } finally {
      setResendLoading(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthMessage(null);

    if (newPassword.length < 6) {
      setAuthError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;

    setAuthLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        setAuthError(error.message);
      } else {
        setNewPassword('');
        setConfirmPassword('');
        setRecoveryMode(false);
        if (typeof window !== 'undefined' && (window.location.hash || window.location.search)) {
          window.history.replaceState(null, '', window.location.pathname);
        }
        await refreshIdentityFromAuth();
        setAuthMessage('Your password has been updated.');
        pushToast('Password updated', 'success');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    clearLocalIdentityOnSignOut();
    await refreshIdentityFromAuth();
    setDisplayName('');
    setAvatarId(DEFAULT_AVATAR_ID);
    setEmail('');
    setPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setRecoveryMode(false);
    setPendingConfirmationEmail(null);
    setAuthError(null);
    setAuthMessage(null);
    setProfileError(null);
    setStats(null);
    setMatches([]);
    setLedgerError(null);
    pushToast('Signed out. Playing in guest mode.', 'info');
  };

  const gamesPlayed = stats?.games_played ?? 0;
  const wins = stats?.games_won ?? 0;
  const totalPoints = stats?.total_points ?? 0;
  const winRate = gamesPlayed > 0 ? Math.round((wins / gamesPlayed) * 100) : 0;
  const selectedPreset = getAvatarPreset(avatarId);

  return (
    <PageTurnShell
      chapterKey="account"
      className="relative min-h-[calc(100dvh-4rem)] overflow-x-hidden"
    >
      <RealmBackdrop environment="library" fixed />
      <AmbientFireflies count={8} className="fixed" />

      <div className="relative z-10 mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
        <MidnightPanel ornate className="p-6 sm:p-8">
          <ChapterDivider
            label="The Grand Archive · Chronicler's Ledger"
            tone="dark"
            className="max-w-md mx-auto sm:mx-0"
          />
          <div className="mt-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h1 className="font-fantasy text-3xl sm:text-4xl lg:text-5xl font-bold text-[#FFF8E8] text-shadow-realm">
                Your Chronicler Profile
              </h1>
              <p className="mt-2 max-w-xl font-display text-lg text-[#E6D6BC]">
                Inscribe your name, choose your illustrated medallion, and preserve every chapter
                won.
              </p>
            </div>
            <WaxSealBadge tone={identity.supabaseUserId ? 'gold' : 'midnight'}>
              {identity.supabaseUserId ? 'Cloud Chronicler' : 'Guest Traveler'}
            </WaxSealBadge>
          </div>
        </MidnightPanel>

        <ParchmentSheet ornate className="p-5 sm:p-8 lg:p-10">
          <div className="grid gap-8 lg:grid-cols-12 lg:gap-10">
            <form
              onSubmit={handleSaveProfile}
              className="lg:col-span-7 space-y-6 lg:pr-6 lg:border-r lg:border-[#B69A62]/45"
            >
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 rounded-2xl border border-[#C6A76C]/70 bg-[#FFFBF2]/90 p-4">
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
                  <p className="font-display text-sm text-[#5F4D3E]">
                    {identity.email
                      ? `Signed in as ${identity.email}`
                      : 'Guest Mode — saved locally in this browser'}
                  </p>
                </div>
                {identity.supabaseUserId && (
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border border-[#B69A62]/65 bg-[#F0E5CF] px-4 py-2 text-xs font-bold text-[#713D46] hover:bg-[#713D46] hover:text-[#F8F0DF] transition cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out
                  </button>
                )}
              </div>

              {profileError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#713D46]/45 bg-[#713D46]/10 px-3.5 py-2.5 text-xs font-semibold text-[#50242D]"
                >
                  {profileError}
                </div>
              )}

              <div>
                <label
                  htmlFor="account-nickname"
                  className="block font-fantasy text-xs font-bold uppercase tracking-[0.18em] text-[#5F4D3E]"
                >
                  Display Name
                </label>
                <input
                  id="account-nickname"
                  type="text"
                  minLength={identity.supabaseUserId ? 2 : 1}
                  maxLength={DISPLAY_NAME_MAX_LENGTH}
                  required
                  value={displayName}
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    setProfileError(null);
                  }}
                  placeholder="Your tabletop name"
                  className="mt-1.5 w-full rounded-xl border border-[#B69A62]/75 bg-[#FFFBF2] px-4 py-3 text-base font-semibold text-[#2E221A] focus:border-[#713D46] focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <span className="font-fantasy text-xs font-bold uppercase tracking-[0.18em] text-[#5F4D3E]">
                    Illustrated Portrait Crest
                  </span>
                  <span className="font-display text-xs text-[#713D46]">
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
                            ? 'border-[#713D46] bg-[#FFFBF2] ring-2 ring-[#713D46]/30 shadow-xs'
                            : 'border-[#D8C5A5] bg-[#FFFBF2]/60 hover:border-[#B69A62]'
                        }`}
                      >
                        <AvatarBadge avatarId={preset.id} name={preset.name} size="md" />
                        <span className="w-full truncate text-center text-[10px] font-semibold text-[#2E221A]">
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
                  disabled={profileSaving}
                  className="wax-seal-btn inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-bold disabled:opacity-55 cursor-pointer"
                >
                  {savedNotice ? (
                    <Check className="h-4 w-4 text-[#EBD191]" />
                  ) : (
                    <Save className="h-4 w-4 text-[#EBD191]" />
                  )}
                  {profileSaving
                    ? 'Inscribing...'
                    : savedNotice
                      ? 'Profile inscribed'
                      : 'Save Profile'}
                </button>
              </div>
            </form>

            <div className="lg:col-span-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#B69A62]" />
                  <span className="font-fantasy text-xs font-bold uppercase tracking-[0.2em] text-[#713D46]">
                    Cloud Archive
                  </span>
                </div>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#172B27]">
                  {recoveryMode
                    ? 'Set New Password'
                    : identity.supabaseUserId
                      ? 'Synced Ledger Active'
                      : 'Optional Cloud Account'}
                </h2>

                {recoveryMode && supabaseEnabled ? (
                  <form onSubmit={handleUpdatePassword} className="mt-4 space-y-3.5">
                    {authError && (
                      <div
                        role="alert"
                        className="rounded-xl border border-[#713D46]/45 bg-[#713D46]/10 px-3.5 py-2.5 text-xs font-semibold text-[#50242D]"
                      >
                        {authError}
                      </div>
                    )}
                    {authMessage && (
                      <div className="rounded-xl border border-[#172B27]/35 bg-[#172B27]/10 px-3.5 py-2.5 text-xs font-semibold text-[#172B27]">
                        {authMessage}
                      </div>
                    )}

                    <input
                      type="password"
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="New password (min 6 characters)"
                      className="w-full rounded-xl border border-[#B69A62]/70 bg-[#FFFBF2] px-4 py-2.5 text-sm font-medium text-[#2E221A] focus:border-[#713D46] focus:outline-none"
                    />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Confirm new password"
                      className="w-full rounded-xl border border-[#B69A62]/70 bg-[#FFFBF2] px-4 py-2.5 text-sm font-medium text-[#2E221A] focus:border-[#713D46] focus:outline-none"
                    />

                    <button
                      type="submit"
                      disabled={authLoading}
                      className="wax-seal-btn w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold disabled:opacity-55 cursor-pointer"
                    >
                      <KeyRound className="h-4 w-4 text-[#EBD191]" />
                      {authLoading ? 'Updating Password...' : 'Update Password'}
                    </button>
                  </form>
                ) : identity.supabaseUserId ? (
                  <div className="mt-4 space-y-4">
                    {authMessage && (
                      <div className="rounded-xl border border-[#172B27]/35 bg-[#172B27]/10 px-3.5 py-2.5 text-xs font-semibold text-[#172B27]">
                        {authMessage}
                      </div>
                    )}
                    <p className="font-display text-base leading-relaxed text-[#5F4D3E]">
                      Your Chronicler identity and match records are safely preserved across
                      devices.
                    </p>
                    <div className="rounded-xl border border-[#B69A62]/55 bg-[#FFFBF2] p-4 text-sm text-[#2E221A]">
                      <p className="font-fantasy text-xs uppercase tracking-[0.16em] text-[#5F4D3E]">
                        Registered Scroll
                      </p>
                      <p className="mt-1 font-semibold break-all">{identity.email}</p>
                    </div>
                  </div>
                ) : !supabaseEnabled ? (
                  <div className="mt-4 rounded-2xl border border-[#C6A76C]/60 bg-[#FFFBF2]/90 p-5">
                    <p className="font-display text-base leading-relaxed text-[#5F4D3E]">
                      You&apos;re playing in instant{' '}
                      <strong className="text-[#172B27]">Guest Mode</strong>. Cloud accounts are
                      currently disabled in this environment (no Supabase keys configured). Your
                      nickname, illustrated crest, and preferences remain saved locally in your
                      browser.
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
                          setAuthMessage(null);
                        }}
                        className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold cursor-pointer transition ${
                          authMode === 'login'
                            ? 'bg-[#202A46] text-[#F8F0DF]'
                            : 'text-[#5F4D3E] hover:text-[#172B27]'
                        }`}
                      >
                        <LogIn className="h-3.5 w-3.5 text-[#EBD191]" />
                        Sign In
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('signup');
                          setAuthError(null);
                          setAuthMessage(null);
                        }}
                        className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold cursor-pointer transition ${
                          authMode === 'signup'
                            ? 'bg-[#202A46] text-[#F8F0DF]'
                            : 'text-[#5F4D3E] hover:text-[#172B27]'
                        }`}
                      >
                        <UserPlus className="h-3.5 w-3.5 text-[#EBD191]" />
                        Sign Up
                      </button>
                    </div>

                    {authError && (
                      <div
                        role="alert"
                        className="rounded-xl border border-[#713D46]/45 bg-[#713D46]/10 px-3.5 py-2.5 text-xs font-semibold text-[#50242D]"
                      >
                        {authError}
                      </div>
                    )}
                    {authMessage && (
                      <div className="rounded-xl border border-[#172B27]/35 bg-[#172B27]/10 px-3.5 py-2.5 text-xs font-semibold text-[#172B27]">
                        {authMessage}
                      </div>
                    )}

                    {authMode !== 'reset' && (
                      <>
                        <button
                          type="button"
                          onClick={handleGoogleSignIn}
                          disabled={authLoading}
                          className="flex w-full min-h-[44px] items-center justify-center gap-2.5 rounded-full border border-[#B69A62]/70 bg-[#FFFBF2] px-6 py-2.5 text-sm font-bold text-[#2E221A] transition-colors hover:bg-white disabled:opacity-55 cursor-pointer"
                        >
                          <svg aria-hidden="true" viewBox="0 0 48 48" className="h-4 w-4">
                            <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.2-.1-2.3-.4-3.5z" />
                            <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
                            <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
                            <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.2-.1-2.3-.4-3.5z" />
                          </svg>
                          Continue with Google
                        </button>
                        <div className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wide text-[#5F4D3E]">
                          <span className="h-px flex-1 bg-[#B69A62]/50" />
                          or use email
                          <span className="h-px flex-1 bg-[#B69A62]/50" />
                        </div>
                      </>
                    )}

                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email address"
                      className="w-full rounded-xl border border-[#B69A62]/70 bg-[#FFFBF2] px-4 py-2.5 text-sm font-medium text-[#2E221A] focus:border-[#713D46] focus:outline-none"
                    />

                    {authMode !== 'reset' && (
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Password (min 6 characters)"
                        className="w-full rounded-xl border border-[#B69A62]/70 bg-[#FFFBF2] px-4 py-2.5 text-sm font-medium text-[#2E221A] focus:border-[#713D46] focus:outline-none"
                      />
                    )}

                    <button
                      type="submit"
                      disabled={authLoading}
                      className="wax-seal-btn w-full min-h-[44px] rounded-full px-6 py-2.5 text-sm font-bold disabled:opacity-55 cursor-pointer"
                    >
                      {authLoading
                        ? 'Consulting Archive...'
                        : authMode === 'login'
                          ? 'Sign In'
                          : authMode === 'signup'
                            ? 'Create Account'
                            : 'Send Reset Link'}
                    </button>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
                      {authMode === 'reset' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode('login');
                            setAuthError(null);
                            setAuthMessage(null);
                          }}
                          className="font-semibold text-[#713D46] hover:text-[#172B27] underline cursor-pointer"
                        >
                          Back to Sign In
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode('reset');
                            setAuthError(null);
                            setAuthMessage(null);
                          }}
                          className="font-semibold text-[#713D46] hover:text-[#172B27] underline cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      )}

                      {(pendingConfirmationEmail || authMode === 'signup' || authError) && (
                        <button
                          type="button"
                          onClick={handleResendConfirmation}
                          disabled={resendLoading}
                          className="inline-flex items-center gap-1 font-semibold text-[#172B27] hover:text-[#713D46] underline disabled:opacity-55 cursor-pointer"
                        >
                          <Mail className="h-3 w-3" />
                          {resendLoading ? 'Resending...' : 'Resend confirmation'}
                        </button>
                      )}
                    </div>

                    {authMode === 'signup' && (
                      <p className="font-display text-xs text-[#5F4D3E]">
                        By creating an account, you agree to our{' '}
                        <Link
                          href="/privacy"
                          className="font-semibold text-[#713D46] underline hover:text-[#172B27]"
                        >
                          Privacy Policy
                        </Link>
                        .
                      </p>
                    )}
                  </form>
                )}
              </div>

              <p className="mt-6 font-display text-xs text-[#5F4D3E] border-t border-[#C6A76C]/50 pt-3">
                Accounts are always optional — you can host or join any table immediately as a
                guest.{' '}
                <Link
                  href="/privacy"
                  className="font-semibold text-[#713D46] underline hover:text-[#172B27]"
                >
                  Privacy Policy
                </Link>
              </p>
            </div>
          </div>
        </ParchmentSheet>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Games Played', value: String(gamesPlayed), accent: 'text-[#FFF8E8]' },
            { label: 'Victories', value: String(wins), accent: 'text-[#EBD191]' },
            { label: 'Total Points', value: String(totalPoints), accent: 'text-[#87DBC4]' },
            { label: 'Win Rate', value: `${winRate}%`, accent: 'text-[#FFF8E8]' },
          ].map((stat) => (
            <MidnightPanel key={stat.label} className="p-5 text-center">
              <span className="font-fantasy text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D8C5A5]">
                {stat.label}
              </span>
              <p className={`mt-2 font-display text-3xl sm:text-4xl font-bold ${stat.accent}`}>
                {stat.value}
              </p>
            </MidnightPanel>
          ))}
        </div>

        {stats && (
          <ParchmentSheet ornate className="p-6 sm:p-8">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="font-fantasy text-2xl font-bold text-[#172B27]">Badges</h2>
              <Link href="/leaderboard" className="font-display text-xs font-semibold text-[#713D46] underline">
                See the leaderboard
              </Link>
            </div>
            <BadgeList stats={stats} showLocked />
          </ParchmentSheet>
        )}

        <ParchmentSheet ornate className="p-6 sm:p-8">
          <div className="flex items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-2.5">
              <History className="h-5 w-5 text-[#713D46]" />
              <h2 className="font-fantasy text-2xl font-bold text-[#172B27]">
                Match History Ledger
              </h2>
            </div>
            <span className="font-display text-xs text-[#5F4D3E]">Last 10 Chapters</span>
          </div>

          {ledgerError && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-[#713D46]/45 bg-[#713D46]/10 px-4 py-3 text-xs font-semibold text-[#50242D]"
            >
              Could not load your cloud archive: {ledgerError}
            </div>
          )}

          {matches.length === 0 ? (
            <div className="flex items-center gap-3.5 rounded-2xl border border-[#C6A76C]/60 bg-[#FFFBF2]/90 p-5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#B69A62]/65 bg-[#202A46] text-[#EBD191]">
                <Award className="h-5 w-5" />
              </div>
              <p className="font-display text-base text-[#5F4D3E]">
                {identity.supabaseUserId
                  ? 'No completed chapters recorded yet. Finish a game to see your chronicle inscribed here.'
                  : 'Sign in with a cloud account to persist your match ledger across sessions.'}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#D8C5A5] rounded-2xl border border-[#C6A76C]/60 bg-[#FFFBF2]/85 overflow-hidden">
              {matches.map((m) => (
                <li
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-sm"
                >
                  <div className="flex items-center gap-3">
                    <WaxSealBadge tone={m.placement === 1 ? 'gold' : 'midnight'}>
                      #{m.placement ?? '—'}
                    </WaxSealBadge>
                    <div>
                      <p className="font-display font-bold text-[#172B27]">
                        {m.placement === 1 ? 'Chapter Victor' : `Finished #${m.placement ?? '—'}`}
                      </p>
                      <p className="font-display text-xs text-[#5F4D3E]">
                        {[
                          m.room_code ? `Table ${m.room_code}` : null,
                          m.created_at ? new Date(m.created_at).toLocaleDateString() : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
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
