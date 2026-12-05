'use client';

export type SoundEffect =
  | 'cardSelect'
  | 'cardSubmit'
  | 'cardReveal'
  | 'vote'
  | 'correctGuess'
  | 'roundComplete'
  | 'gameVictory'
  | 'playerJoin'
  | 'tokenHop'
  | 'yourTurn';

import { safeLocalStorageGet, safeLocalStorageSet } from './storage';

const STORAGE_KEY_MUTE = 'lickit:sound:muted';
const STORAGE_KEY_VOLUME = 'lickit:sound:volume';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return null;
    audioCtx = new AudioContextCtor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function getSoundSettings(): { muted: boolean; volume: number } {
  if (typeof window === 'undefined') {
    return { muted: false, volume: 0.65 };
  }
  const muted = safeLocalStorageGet(STORAGE_KEY_MUTE) === 'true';
  const rawVol = safeLocalStorageGet(STORAGE_KEY_VOLUME);
  const parsed = rawVol !== null ? Number.parseFloat(rawVol) : 0.65;
  const volume = Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 0.65;
  return { muted, volume };
}

export function setSoundSettings(settings: { muted?: boolean; volume?: number }): void {
  if (typeof window === 'undefined') return;
  if (settings.muted !== undefined) {
    safeLocalStorageSet(STORAGE_KEY_MUTE, String(settings.muted));
  }
  if (settings.volume !== undefined) {
    const clamped = Math.min(1, Math.max(0, settings.volume));
    safeLocalStorageSet(STORAGE_KEY_VOLUME, String(clamped));
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startTime: number,
  duration: number,
  gainPeak: number,
  type: OscillatorType = 'triangle',
  endFreq?: number,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);
  }

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.001, gainPeak), startTime + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

/**
 * Play a synthesized warm tabletop sound effect using the Web Audio API.
 * Zero external or copyrighted audio files.
 */
export function playSound(effect: SoundEffect, forceUnmuted = false): void {
  const { muted, volume } = getSoundSettings();
  if ((muted && !forceUnmuted) || volume <= 0.001) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const v = volume * 0.28;

  switch (effect) {
    case 'cardSelect': {
      // Crisp linen card tap
      playTone(ctx, 420, now, 0.065, v * 0.75, 'triangle', 580);
      break;
    }
    case 'cardSubmit': {
      // Warm two-note wooden placement
      playTone(ctx, 330, now, 0.08, v * 0.85, 'triangle', 392);
      playTone(ctx, 523.25, now + 0.06, 0.14, v * 0.9, 'sine');
      break;
    }
    case 'cardReveal': {
      // Soft shimmering swoosh chord
      playTone(ctx, 392, now, 0.18, v * 0.65, 'sine', 440);
      playTone(ctx, 587.33, now + 0.05, 0.22, v * 0.7, 'triangle', 659.25);
      playTone(ctx, 880, now + 0.1, 0.25, v * 0.45, 'sine');
      break;
    }
    case 'vote': {
      // Tactile token placement thud + chime
      playTone(ctx, 261.63, now, 0.09, v * 0.9, 'triangle', 329.63);
      playTone(ctx, 659.25, now + 0.04, 0.14, v * 0.6, 'sine');
      break;
    }
    case 'correctGuess': {
      // Bright storybook ascending triad
      playTone(ctx, 523.25, now, 0.14, v * 0.8, 'triangle');
      playTone(ctx, 659.25, now + 0.09, 0.16, v * 0.85, 'triangle');
      playTone(ctx, 783.99, now + 0.18, 0.26, v * 0.9, 'sine');
      break;
    }
    case 'roundComplete': {
      // Warm harp-like arpeggio
      const notes = [392.0, 493.88, 587.33, 783.99];
      notes.forEach((n, i) => {
        playTone(ctx, n, now + i * 0.075, 0.28, v * 0.7, 'sine');
      });
      break;
    }
    case 'gameVictory': {
      // Celebratory fanfare
      const fanfare = [
        { f: 523.25, t: 0, d: 0.16 },
        { f: 659.25, t: 0.12, d: 0.16 },
        { f: 783.99, t: 0.24, d: 0.18 },
        { f: 1046.5, t: 0.38, d: 0.5 },
        { f: 783.99, t: 0.38, d: 0.45 },
      ];
      fanfare.forEach(({ f, t, d }) => {
        playTone(ctx, f, now + t, d, v * 0.85, 'triangle');
      });
      break;
    }
    case 'playerJoin': {
      // Friendly wooden doorbell chime
      playTone(ctx, 493.88, now, 0.12, v * 0.65, 'sine');
      playTone(ctx, 659.25, now + 0.09, 0.18, v * 0.7, 'sine');
      break;
    }
    case 'tokenHop': {
      // Soft wooden pawn hop along the storybook trail
      playTone(ctx, 310, now, 0.065, v * 0.52, 'triangle', 430);
      playTone(ctx, 620, now + 0.014, 0.055, v * 0.24, 'sine', 698.46);
      break;
    }
    case 'yourTurn': {
      // Gentle lantern chime for background turn nudges
      playTone(ctx, 587.33, now, 0.2, v * 0.55, 'sine');
      playTone(ctx, 880.0, now + 0.11, 0.3, v * 0.6, 'sine');
      playTone(ctx, 1174.66, now + 0.13, 0.24, v * 0.22, 'triangle');
      break;
    }
  }
}
