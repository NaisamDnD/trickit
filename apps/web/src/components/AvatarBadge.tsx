'use client';

import React from 'react';
import { Crown, Sparkles, WifiOff } from 'lucide-react';
import { AVATAR_PRESETS, type AvatarPreset } from '@lick-it/shared';

export function getAvatarPreset(avatarId: string): AvatarPreset {
  return (
    AVATAR_PRESETS.find((p) => p.id === avatarId) ?? {
      id: avatarId,
      name: 'Traveler',
      emoji: avatarId.length <= 4 ? avatarId : '🦊',
      color: '#713D46',
      bgColor: '#F0E5CF',
    }
  );
}

interface AvatarBadgeProps {
  avatarId: string;
  name?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  isHost?: boolean;
  isStoryteller?: boolean;
  isConnected?: boolean;
  showStatusDot?: boolean;
  /** Optional alias for isConnected */
  isOnline?: boolean;
  /** Optional alias for showStatusDot */
  showStatus?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarBadgeProps['size']>, string> = {
  xs: 'h-7 w-7',
  sm: 'h-9 w-9',
  md: 'h-11 w-11',
  lg: 'h-14 w-14',
};

/**
 * 12 hand-crafted Enchanted Storybook SVG portrait medallions
 * matching all AVATAR_PRESETS IDs from @lick-it/shared.
 */
function StorybookPortrait({ id }: { id: string }) {
  switch (id) {
    case 'fox': // Starlight Fox
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#233832" />
          <circle cx="15" cy="16" r="1.4" fill="#D4BA82" />
          <circle cx="50" cy="14" r="1.2" fill="#F7EFE0" />
          {/* Ears */}
          <path d="M16 14 L26 24 L15 30 Z" fill="#C46A47" />
          <path d="M18 18 L24 24 L17 27 Z" fill="#342820" />
          <path d="M48 14 L38 24 L49 30 Z" fill="#C46A47" />
          <path d="M46 18 L40 24 L47 27 Z" fill="#342820" />
          {/* Head */}
          <path d="M14 30 C14 22 22 20 32 20 C42 20 50 22 50 30 C50 40 40 49 32 51 C24 49 14 40 14 30 Z" fill="#D17652" />
          {/* Cream cheeks */}
          <path d="M15 33 C20 33 26 39 32 50 C23 48 16 41 15 33 Z" fill="#F0E5CF" />
          <path d="M49 33 C44 33 38 39 32 50 C41 48 48 41 49 33 Z" fill="#F0E5CF" />
          {/* Eyes & nose */}
          <circle cx="25" cy="33" r="2.2" fill="#172B27" />
          <circle cx="39" cy="33" r="2.2" fill="#172B27" />
          <circle cx="25.7" cy="32.3" r="0.7" fill="#F7EFE0" />
          <circle cx="39.7" cy="32.3" r="0.7" fill="#F7EFE0" />
          <ellipse cx="32" cy="43" rx="3" ry="2.2" fill="#342820" />
          {/* Star on brow */}
          <path d="M32 23 L33 25.5 L35.5 26.5 L33 27.5 L32 30 L31 27.5 L28.5 26.5 L31 25.5 Z" fill="#D4BA82" />
        </svg>
      );

    case 'owl': // Velvet Owl
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#2B2233" />
          {/* Ear tufts */}
          <path d="M16 17 L25 23 L17 28 Z" fill="#6F5667" />
          <path d="M48 17 L39 23 L47 28 Z" fill="#6F5667" />
          {/* Body/Head */}
          <ellipse cx="32" cy="36" rx="18" ry="18" fill="#5A4557" />
          {/* Facial discs */}
          <circle cx="24.5" cy="32" r="8" fill="#E6D7BE" />
          <circle cx="39.5" cy="32" r="8" fill="#E6D7BE" />
          {/* Golden eyes */}
          <circle cx="24.5" cy="32" r="4.3" fill="#D4BA82" />
          <circle cx="39.5" cy="32" r="4.3" fill="#D4BA82" />
          <circle cx="24.5" cy="32" r="2.2" fill="#172B27" />
          <circle cx="39.5" cy="32" r="2.2" fill="#172B27" />
          <circle cx="25.4" cy="31" r="0.8" fill="#F7EFE0" />
          <circle cx="40.4" cy="31" r="0.8" fill="#F7EFE0" />
          {/* Beak */}
          <path d="M29 36 L35 36 L32 42 Z" fill="#B69A62" />
          {/* Belly feathers */}
          <path d="M24 46 Q27 49 30 46 M34 46 Q37 49 40 46" stroke="#D8C5A5" strokeWidth="1.4" fill="none" strokeLinecap="round" />
        </svg>
      );

    case 'moon': // Crescent Moon
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#172B27" />
          {/* Halo ring */}
          <circle cx="32" cy="32" r="24" fill="none" stroke="#B69A62" strokeWidth="0.9" strokeDasharray="2 3" strokeOpacity="0.65" />
          {/* Crescent */}
          <path d="M40 15.9 A18 18 0 1 0 40 48.1 A16.2 16.2 0 0 1 40 15.9 Z" fill="#D4BA82" />
          {/* Guiding stars */}
          <path d="M43 22 L44.6 26 L48.6 27.6 L44.6 29.2 L43 33.2 L41.4 29.2 L37.4 27.6 L41.4 26 Z" fill="#F7EFE0" />
          <circle cx="44" cy="39" r="2" fill="#B69A62" />
          <circle cx="36" cy="21" r="1.3" fill="#F0E5CF" />
          <circle cx="20" cy="48" r="1.2" fill="#D4BA82" />
        </svg>
      );

    case 'mushroom': // Fable Cap
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#1C302A" />
          {/* Mossy ground */}
          <path d="M8 50 Q32 42 56 50 L56 64 L8 64 Z" fill="#2A463B" />
          {/* Stem */}
          <path d="M26 35 L38 35 L40 50 C36 52 28 52 24 50 Z" fill="#F0E5CF" />
          <path d="M26 35 L38 35 L39 39 L25 39 Z" fill="#D8C5A5" />
          {/* Cap */}
          <path d="M12 36 C12 20 22 14 32 14 C42 14 52 20 52 36 Z" fill="#8C424D" />
          {/* Ivory spots */}
          <circle cx="24" cy="24" r="3.4" fill="#F7EFE0" />
          <circle cx="38" cy="21" r="2.8" fill="#F7EFE0" />
          <circle cx="43" cy="30" r="2.6" fill="#F0E5CF" />
          <circle cx="20" cy="31" r="2.2" fill="#F0E5CF" />
          <circle cx="32" cy="29" r="2.3" fill="#D4BA82" />
        </svg>
      );

    case 'cat': // Inkwell Cat
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#D8C5A5" />
          <circle cx="32" cy="32" r="25" fill="#F0E5CF" />
          {/* Ears */}
          <path d="M17 17 L27 24 L17 31 Z" fill="#1F2426" />
          <path d="M47 17 L37 24 L47 31 Z" fill="#1F2426" />
          <path d="M19 20 L24 24 L19 27 Z" fill="#713D46" />
          <path d="M45 20 L40 24 L45 27 Z" fill="#713D46" />
          {/* Head */}
          <ellipse cx="32" cy="36" rx="16" ry="14" fill="#1F2426" />
          {/* Golden eyes */}
          <ellipse cx="25.5" cy="35" rx="3.2" ry="3.6" fill="#D4BA82" />
          <ellipse cx="38.5" cy="35" rx="3.2" ry="3.6" fill="#D4BA82" />
          <rect x="24.8" y="32.2" width="1.4" height="5.6" rx="0.7" fill="#172B27" />
          <rect x="37.8" y="32.2" width="1.4" height="5.6" rx="0.7" fill="#172B27" />
          {/* Nose & whiskers */}
          <path d="M30 40 L34 40 L32 42.5 Z" fill="#B69A62" />
          <path d="M12 38 L21 39 M12 42 L21 41 M43 39 L52 38 M43 41 L52 42" stroke="#342820" strokeWidth="1.1" strokeLinecap="round" />
        </svg>
      );

    case 'octopus': // Dream Octopus
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#1B3033" />
          {/* Bubbles */}
          <circle cx="16" cy="18" r="2.2" fill="none" stroke="#D4BA82" strokeWidth="1" />
          <circle cx="48" cy="15" r="1.6" fill="#D4BA82" fillOpacity="0.6" />
          {/* Tentacles */}
          <path d="M22 38 C16 44 14 48 18 50 M27 40 C24 48 22 52 26 53 M37 40 C40 48 42 52 38 53 M42 38 C48 44 50 48 46 50" stroke="#9B5865" strokeWidth="4" strokeLinecap="round" fill="none" />
          {/* Mantle head */}
          <ellipse cx="32" cy="29" rx="14" ry="13" fill="#8C4A57" />
          <ellipse cx="28" cy="24" rx="4" ry="3" fill="#A6606E" fillOpacity="0.55" />
          {/* Eyes */}
          <circle cx="27" cy="32" r="2.4" fill="#F7EFE0" />
          <circle cx="37" cy="32" r="2.4" fill="#F7EFE0" />
          <circle cx="27.3" cy="32" r="1.3" fill="#172B27" />
          <circle cx="37.3" cy="32" r="1.3" fill="#172B27" />
        </svg>
      );

    case 'butterfly': // Gilded Moth
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#182B2E" />
          {/* Upper wings */}
          <path d="M32 32 C22 14 10 18 12 30 C14 38 24 38 32 34 Z" fill="#C4A66B" />
          <path d="M32 32 C42 14 54 18 52 30 C50 38 40 38 32 34 Z" fill="#C4A66B" />
          {/* Lower wings */}
          <path d="M32 35 C22 36 16 45 21 50 C26 53 31 46 32 38 Z" fill="#9E804B" />
          <path d="M32 35 C42 36 48 45 43 50 C38 53 33 46 32 38 Z" fill="#9E804B" />
          {/* Wing moon spots */}
          <circle cx="21" cy="27" r="3.2" fill="#172B27" />
          <circle cx="43" cy="27" r="3.2" fill="#172B27" />
          <circle cx="21" cy="27" r="1.5" fill="#F0E5CF" />
          <circle cx="43" cy="27" r="1.5" fill="#F0E5CF" />
          {/* Body & antennae */}
          <ellipse cx="32" cy="34" rx="2.6" ry="10" fill="#342820" />
          <path d="M31 24 C29 18 26 16 24 16 M33 24 C35 18 38 16 40 16" stroke="#D4BA82" strokeWidth="1.2" fill="none" strokeLinecap="round" />
        </svg>
      );

    case 'dragon': // Ember Drake
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#2A1C1E" />
          {/* Horns */}
          <path d="M22 22 C18 14 21 10 26 14" stroke="#D4BA82" strokeWidth="2.8" strokeLinecap="round" fill="none" />
          <path d="M42 22 C46 14 43 10 38 14" stroke="#D4BA82" strokeWidth="2.8" strokeLinecap="round" fill="none" />
          {/* Scales / Head */}
          <path d="M18 30 C18 21 24 18 32 18 C40 18 46 21 46 30 C46 41 39 49 32 50 C25 49 18 41 18 30 Z" fill="#2F665B" />
          <path d="M24 38 C28 45 36 45 40 38 C36 49 28 49 24 38 Z" fill="#D4BA82" />
          {/* Eyes */}
          <path d="M22 30 L28 32 L23 34 Z" fill="#F7EFE0" />
          <path d="M42 30 L36 32 L41 34 Z" fill="#F7EFE0" />
          <circle cx="25.5" cy="32" r="1.2" fill="#713D46" />
          <circle cx="38.5" cy="32" r="1.2" fill="#713D46" />
          {/* Ember spark */}
          <path d="M32 23 L33.5 26 L32 29 L30.5 26 Z" fill="#D4BA82" />
        </svg>
      );

    case 'whale': // Cloud Whale
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#1E3240" />
          {/* Starry sky */}
          <circle cx="18" cy="18" r="1.3" fill="#D4BA82" />
          <circle cx="44" cy="16" r="1.5" fill="#F7EFE0" />
          {/* Whale silhouette */}
          <path d="M12 36 C12 24 22 20 34 22 C43 24 47 30 48 36 L54 30 C55 34 54 38 50 40 L54 45 C49 45 46 43 44 40 C38 45 18 46 12 36 Z" fill="#5D7D94" />
          {/* Cream belly */}
          <path d="M14 37 C20 43 34 44 41 39 C34 40 22 39 14 37 Z" fill="#F0E5CF" />
          {/* Eye */}
          <circle cx="21" cy="33" r="1.8" fill="#172B27" />
          {/* Golden spout */}
          <path d="M25 21 C24 15 21 14 19 15 M25 21 C26 15 29 14 31 15" stroke="#D4BA82" strokeWidth="1.4" strokeLinecap="round" fill="none" />
        </svg>
      );

    case 'unicorn': // Prism Colt
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#312438" />
          {/* Spiral gold horn */}
          <path d="M32 10 L35 23 L29 23 Z" fill="#D4BA82" />
          {/* Mane */}
          <path d="M24 23 C18 26 16 34 20 42 C22 36 25 32 28 28 Z" fill="#8F5768" />
          {/* Head */}
          <path d="M25 22 C33 20 42 24 44 33 C45 39 42 44 37 45 L26 43 C23 37 23 28 25 22 Z" fill="#F0E5CF" />
          {/* Ear */}
          <path d="M24 22 L21 15 L29 20 Z" fill="#F0E5CF" />
          {/* Eye */}
          <circle cx="35" cy="31" r="2" fill="#342820" />
          <circle cx="35.6" cy="30.4" r="0.7" fill="#F7EFE0" />
          {/* Star */}
          <circle cx="48" cy="20" r="1.6" fill="#D4BA82" />
        </svg>
      );

    case 'frog': // Moss Frog
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#182C25" />
          {/* Lilypad */}
          <ellipse cx="32" cy="48" rx="22" ry="7" fill="#2A4D3E" />
          {/* Eye bumps */}
          <circle cx="23" cy="25" r="6" fill="#5D8259" />
          <circle cx="41" cy="25" r="6" fill="#5D8259" />
          {/* Face */}
          <ellipse cx="32" cy="36" rx="16" ry="12" fill="#5D8259" />
          <ellipse cx="32" cy="41" rx="11" ry="6" fill="#D8C5A5" />
          {/* Eyes */}
          <circle cx="23" cy="25" r="3.2" fill="#F7EFE0" />
          <circle cx="41" cy="25" r="3.2" fill="#F7EFE0" />
          <circle cx="23" cy="25" r="1.6" fill="#172B27" />
          <circle cx="41" cy="25" r="1.6" fill="#172B27" />
          {/* Smile */}
          <path d="M25 36 Q32 41 39 36" stroke="#172B27" strokeWidth="1.6" fill="none" strokeLinecap="round" />
          {/* Tiny gold crown */}
          <path d="M28 19 L29 14 L32 17 L35 14 L36 19 Z" fill="#D4BA82" />
        </svg>
      );

    case 'star': // Comet Spark
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#172B27" />
          <circle cx="32" cy="32" r="22" fill="none" stroke="#B69A62" strokeWidth="1" strokeOpacity="0.45" />
          {/* Tail */}
          <path d="M14 48 Q24 38 34 30" stroke="#B69A62" strokeWidth="2.5" strokeLinecap="round" strokeOpacity="0.7" />
          <path d="M18 52 Q28 42 36 33" stroke="#D4BA82" strokeWidth="1.2" strokeLinecap="round" strokeOpacity="0.5" />
          {/* Main 4-point star */}
          <path
            d="M36 12 L40 24 L52 28 L40 32 L36 44 L32 32 L20 28 L32 24 Z"
            fill="#D4BA82"
          />
          <path
            d="M36 18 L38.2 25.8 L46 28 L38.2 30.2 L36 38 L33.8 30.2 L26 28 L33.8 25.8 Z"
            fill="#F7EFE0"
          />
          <circle cx="20" cy="18" r="1.8" fill="#F0E5CF" />
          <circle cx="48" cy="44" r="1.5" fill="#B69A62" />
        </svg>
      );

    default: // Traveler crest fallback
      return (
        <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden="true">
          <circle cx="32" cy="32" r="32" fill="#172B27" />
          <path d="M32 14 L46 32 L32 50 L18 32 Z" fill="#713D46" stroke="#D4BA82" strokeWidth="2" />
          <path d="M32 23 L34.2 29.8 L41 32 L34.2 34.2 L32 41 L29.8 34.2 L23 32 L29.8 29.8 Z" fill="#F7EFE0" />
        </svg>
      );
  }
}

export function AvatarBadge({
  avatarId,
  name,
  size = 'md',
  isHost = false,
  isStoryteller = false,
  isConnected,
  showStatusDot,
  isOnline,
  showStatus,
  className = '',
}: AvatarBadgeProps) {
  const preset = getAvatarPreset(avatarId);
  const connected = isConnected ?? isOnline ?? true;
  const showDot = showStatusDot ?? showStatus ?? false;

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full border-2 select-none transition-transform ${SIZE_CLASSES[size]} ${
        isStoryteller
          ? 'border-[#D4BA82] ring-2 ring-[#B69A62]/45'
          : 'border-[#B69A62]/70 shadow-sm'
      } ${!connected ? 'opacity-60 grayscale' : ''} ${className}`}
      title={name ? `${name} (${preset.name})` : preset.name}
    >
      <div className="h-full w-full overflow-hidden rounded-full bg-[#172B27]">
        <StorybookPortrait id={preset.id} />
      </div>

      {isHost && (
        <span
          className="absolute -top-1.5 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-[#D4BA82]/70 bg-[#172B27] text-[#D4BA82] shadow-sm"
          title="Room Host"
        >
          <Crown className="h-2.5 w-2.5" strokeWidth={1.5} />
        </span>
      )}

      {isStoryteller && (
        <span
          className="absolute -top-1.5 -left-1 flex h-4 w-4 items-center justify-center rounded-full border border-[#F7EFE0]/70 bg-[#B69A62] text-[#172B27] shadow-sm"
          title="Storyteller"
        >
          <Sparkles className="h-2.5 w-2.5" strokeWidth={1.5} />
        </span>
      )}

      {showDot && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 flex h-3 w-3 items-center justify-center rounded-full border-2 border-[#172B27] ${
            connected ? 'bg-[#4E9F7E]' : 'bg-[#713D46]'
          }`}
          title={connected ? 'Online' : 'Disconnected'}
        >
          {!connected && <WifiOff className="h-2 w-2 text-[#F0E5CF]" strokeWidth={1.5} />}
        </span>
      )}
    </div>
  );
}
