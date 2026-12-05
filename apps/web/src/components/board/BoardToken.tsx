'use client';

import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Crown, Sparkles } from 'lucide-react';
import type { PlayerPublicState } from '@lick-it/shared';
import { getAvatarPreset } from '../AvatarBadge';
import { getSeatColor, type SeatColorSpec } from './seatColors';

/**
 * Hand-crafted painted storybook standee artwork for all 12 AVATAR_PRESETS.
 * Designed with rich gouache-style layering, warm highlights, and crisp silhouettes
 * so every creature reads clearly both at 28px (sidebar) and 48px (featured board).
 */
export function PawnCreatureArt({ avatarId }: { avatarId: string }) {
  switch (avatarId) {
    case 'fox': // Starlight Fox (Vesper's woodland kin)
      return (
        <g>
          {/* Night forest crest sky */}
          <rect x="6" y="4" width="52" height="54" rx="22" fill="#1C312C" />
          <circle cx="17" cy="14" r="1.5" fill="#F5CE78" opacity="0.9" />
          <circle cx="48" cy="16" r="1.2" fill="#FFF8E8" opacity="0.85" />
          {/* Fox ears */}
          <path d="M16 11 L26 22 L15 29 Z" fill="#C9643D" stroke="#471F12" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M18 15 L24 22 L17 26 Z" fill="#32231B" />
          <path d="M48 11 L38 22 L49 29 Z" fill="#C9643D" stroke="#471F12" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M46 15 L40 22 L47 26 Z" fill="#32231B" />
          {/* Plush hood/cloak shoulders */}
          <path d="M14 55 C15 44 22 41 32 41 C42 41 49 44 50 55 Z" fill="#21463A" stroke="#D4BA82" strokeWidth="1.1" />
          <path d="M27 42 L32 49 L37 42" fill="#F0E5CF" />
          {/* Fox head */}
          <path
            d="M15 29 C15 20 22 18 32 18 C42 18 49 20 49 29 C49 39 40 46 32 48 C24 46 15 39 15 29 Z"
            fill="#DC7648"
            stroke="#471F12"
            strokeWidth="1.1"
          />
          {/* Warm cream cheeks */}
          <path d="M16 32 C21 32 27 38 32 47 C23 45 17 39 16 32 Z" fill="#F8F0DF" />
          <path d="M48 32 C43 32 37 38 32 47 C41 45 47 39 48 32 Z" fill="#F8F0DF" />
          {/* Eyes & brow star */}
          <circle cx="24.8" cy="31" r="2.4" fill="#17221E" />
          <circle cx="39.2" cy="31" r="2.4" fill="#17221E" />
          <circle cx="25.6" cy="30.2" r="0.85" fill="#FFFDF7" />
          <circle cx="40" cy="30.2" r="0.85" fill="#FFFDF7" />
          <ellipse cx="32" cy="40.5" rx="3.1" ry="2.2" fill="#2E1E16" />
          <path d="M32 21 L33.1 23.6 L35.8 24.7 L33.1 25.8 L32 28.4 L30.9 25.8 L28.2 24.7 L30.9 23.6 Z" fill="#F5CE78" />
        </g>
      );

    case 'owl': // Velvet Owl
      return (
        <g>
          <rect x="6" y="4" width="52" height="54" rx="22" fill="#281F36" />
          <circle cx="16" cy="14" r="1.3" fill="#EBD191" />
          <circle cx="47" cy="13" r="1.4" fill="#F8F0DF" />
          {/* Ear tufts */}
          <path d="M15 15 L25 21 L17 28 Z" fill="#7D5E78" stroke="#241728" strokeWidth="1.2" />
          <path d="M49 15 L39 21 L47 28 Z" fill="#7D5E78" stroke="#241728" strokeWidth="1.2" />
          {/* Feathered body */}
          <ellipse cx="32" cy="37" rx="18" ry="18" fill="#634A63" stroke="#241728" strokeWidth="1.2" />
          {/* Cream facial discs */}
          <circle cx="24.5" cy="31" r="8.2" fill="#F0E5CF" />
          <circle cx="39.5" cy="31" r="8.2" fill="#F0E5CF" />
          {/* Luminous amber eyes */}
          <circle cx="24.5" cy="31" r="4.8" fill="#E8B94F" />
          <circle cx="39.5" cy="31" r="4.8" fill="#E8B94F" />
          <circle cx="24.5" cy="31" r="2.4" fill="#172026" />
          <circle cx="39.5" cy="31" r="2.4" fill="#172026" />
          <circle cx="25.5" cy="29.8" r="0.9" fill="#FFFDF7" />
          <circle cx="40.5" cy="29.8" r="0.9" fill="#FFFDF7" />
          {/* Beak & scalloped belly */}
          <path d="M29 35.5 L35 35.5 L32 42 Z" fill="#C99A49" stroke="#4F3412" strokeWidth="0.9" />
          <path d="M23 46 Q26.5 49.5 30 46 M34 46 Q37.5 49.5 41 46" stroke="#E8D8BC" strokeWidth="1.6" fill="none" strokeLinecap="round" />
        </g>
      );

    case 'moon': // Crescent Moon
      return (
        <g>
          <rect x="6" y="4" width="52" height="54" rx="22" fill="#182540" />
          <circle cx="32" cy="32" r="21" fill="none" stroke="#D4BA82" strokeWidth="1" strokeDasharray="2.5 3" opacity="0.65" />
          {/* Warm glow behind moon */}
          <circle cx="30" cy="31" r="17" fill="#F5CE78" opacity="0.16" />
          {/* Sculpted golden crescent */}
          <path
            d="M39 13.8 A19 19 0 1 0 39 48.2 A17.5 17.5 0 0 1 39 13.8 Z"
            fill="#F2D180"
            stroke="#8B6B30"
            strokeWidth="1.2"
          />
          <path
            d="M25 17 C18 23 18 39 25 45"
            stroke="#FFF8E8"
            strokeWidth="1.4"
            strokeLinecap="round"
            fill="none"
            opacity="0.7"
          />
          {/* Guiding star */}
          <path d="M43 21 L44.8 25.4 L49.2 27.2 L44.8 29 L43 33.4 L41.2 29 L36.8 27.2 L41.2 25.4 Z" fill="#FFF8E8" />
          <circle cx="44" cy="40" r="2.2" fill="#EBD191" />
          <circle cx="36" cy="19" r="1.4" fill="#F8F0DF" />
        </g>
      );

    case 'mushroom': // Fable Cap
      return (
        <g>
          <rect x="6" y="4" width="52" height="54" rx="22" fill="#182E26" />
          {/* Mossy mound */}
          <path d="M8 48 Q32 40 56 48 L56 58 L8 58 Z" fill="#2E5443" />
          {/* Warm stem */}
          <path d="M25 35 L39 35 L41 51 C36 53 28 53 23 51 Z" fill="#F8F0DF" stroke="#6E5742" strokeWidth="1.1" />
          <path d="M25 35 L39 35 L40 40 L24 40 Z" fill="#DECAA8" />
          {/* Burgundy fairytale cap */}
          <path
            d="M11 36 C11 18 22 12 32 12 C42 12 53 18 53 36 Z"
            fill="#A63B4C"
            stroke="#4A1721"
            strokeWidth="1.3"
          />
          {/* Ivory spots */}
          <circle cx="23" cy="23" r="3.8" fill="#FFF8E8" />
          <circle cx="39" cy="20" r="3.2" fill="#FFF8E8" />
          <circle cx="44" cy="30" r="2.9" fill="#F0E5CF" />
          <circle cx="19" cy="31" r="2.5" fill="#F0E5CF" />
          <circle cx="32" cy="29" r="2.7" fill="#F5CE78" />
        </g>
      );

    case 'cat': // Inkwell Cat
      return (
        <g>
          <rect x="6" y="4" width="52" height="54" rx="22" fill="#E6D5B6" />
          <circle cx="32" cy="31" r="21" fill="#F8F0DF" opacity="0.85" />
          {/* Ears */}
          <path d="M16 14 L27 23 L16 31 Z" fill="#1E242B" stroke="#0F1317" strokeWidth="1.1" />
          <path d="M48 14 L37 23 L48 31 Z" fill="#1E242B" stroke="#0F1317" strokeWidth="1.1" />
          <path d="M18.5 18 L24 23 L18.5 27 Z" fill="#8C4855" />
          <path d="M45.5 18 L40 23 L45.5 27 Z" fill="#8C4855" />
          {/* Velvet black cat head & chest */}
          <path d="M18 55 C20 45 25 43 32 43 C39 43 44 45 46 55 Z" fill="#1E242B" />
          <ellipse cx="32" cy="34" rx="16.5" ry="14" fill="#232A33" />
          {/* Golden collar charm */}
          <circle cx="32" cy="48" r="2.6" fill="#F5CE78" stroke="#7A5A22" strokeWidth="0.9" />
          {/* Luminous amber eyes */}
          <ellipse cx="25" cy="33.5" rx="3.5" ry="4" fill="#F2C864" />
          <ellipse cx="39" cy="33.5" rx="3.5" ry="4" fill="#F2C864" />
          <rect x="24.2" y="30.5" width="1.6" height="6" rx="0.8" fill="#101816" />
          <rect x="38.2" y="30.5" width="1.6" height="6" rx="0.8" fill="#101816" />
          <path d="M30 39 L34 39 L32 41.5 Z" fill="#D4BA82" />
          <path d="M11 37 L21 38 M11 41 L21 40 M43 38 L53 37 M43 40 L53 41" stroke="#3A2D22" strokeWidth="1.2" strokeLinecap="round" />
        </g>
      );

    case 'octopus': // Dream Octopus
      return (
        <g>
          <rect x="6" y="4" width="52" height="54" rx="22" fill="#18323B" />
          <circle cx="16" cy="16" r="2.3" fill="none" stroke="#EBD191" strokeWidth="1.1" />
          <circle cx="48" cy="14" r="1.8" fill="#82EBFA" opacity="0.7" />
          {/* Curling tentacles */}
          <path
            d="M21 37 C14 43 13 48 18 51 M27 39 C23 47 22 52 26 54 M37 39 C41 47 42 52 38 54 M43 37 C50 43 51 48 46 51"
            stroke="#C26478"
            strokeWidth="4.4"
            strokeLinecap="round"
            fill="none"
          />
          {/* Mantle head */}
          <ellipse cx="32" cy="28" rx="15" ry="13.5" fill="#A64E63" stroke="#4D1E2A" strokeWidth="1.2" />
          <ellipse cx="27" cy="22" rx="4.5" ry="3.2" fill="#D98A9C" opacity="0.55" />
          {/* Expressive eyes */}
          <circle cx="26.5" cy="31" r="2.8" fill="#FFF8E8" />
          <circle cx="37.5" cy="31" r="2.8" fill="#FFF8E8" />
          <circle cx="26.9" cy="31" r="1.5" fill="#172426" />
          <circle cx="37.9" cy="31" r="1.5" fill="#172426" />
        </g>
      );

    case 'butterfly': // Gilded Moth
      return (
        <g>
          <rect x="6" y="4" width="52" height="54" rx="22" fill="#162933" />
          <circle cx="32" cy="14" r="1.5" fill="#F5CE78" />
          {/* Upper gilded wings */}
          <path d="M32 31 C21 12 9 16 11 29 C13 38 24 38 32 34 Z" fill="#E3BD6B" stroke="#6B501D" strokeWidth="1.1" />
          <path d="M32 31 C43 12 55 16 53 29 C51 38 40 38 32 34 Z" fill="#E3BD6B" stroke="#6B501D" strokeWidth="1.1" />
          {/* Lower wings */}
          <path d="M32 35 C22 36 16 46 21 51 C26 54 31 46 32 38 Z" fill="#B58E43" stroke="#6B501D" strokeWidth="1" />
          <path d="M32 35 C42 36 48 46 43 51 C38 54 33 46 32 38 Z" fill="#B58E43" stroke="#6B501D" strokeWidth="1" />
          {/* Moon eye spots */}
          <circle cx="20.5" cy="26.5" r="3.6" fill="#1B3033" />
          <circle cx="43.5" cy="26.5" r="3.6" fill="#1B3033" />
          <circle cx="20.5" cy="26.5" r="1.7" fill="#FFF8E8" />
          <circle cx="43.5" cy="26.5" r="1.7" fill="#FFF8E8" />
          {/* Body & antennae */}
          <ellipse cx="32" cy="34" rx="2.8" ry="10.5" fill="#34261D" />
          <path d="M31 23 C29 17 26 15 23.5 15 M33 23 C35 17 38 15 40.5 15" stroke="#F5CE78" strokeWidth="1.4" fill="none" strokeLinecap="round" />
        </g>
      );

    case 'dragon': // Ember Drake
      return (
        <g>
          <rect x="6" y="4" width="52" height="54" rx="22" fill="#2E1B20" />
          {/* Golden horns */}
          <path d="M22 21 C17 13 21 9 27 14" stroke="#F0CC7A" strokeWidth="3.2" strokeLinecap="round" fill="none" />
          <path d="M42 21 C47 13 43 9 37 14" stroke="#F0CC7A" strokeWidth="3.2" strokeLinecap="round" fill="none" />
          {/* Emerald dragon head */}
          <path
            d="M17 30 C17 20 24 17 32 17 C40 17 47 20 47 30 C47 42 39 50 32 51 C25 50 17 42 17 30 Z"
            fill="#2E7D6B"
            stroke="#13382F"
            strokeWidth="1.2"
          />
          {/* Gold snout belly scales */}
          <path d="M23 39 C28 46 36 46 41 39 C36 50 28 50 23 39 Z" fill="#F0CC7A" />
          {/* Fierce luminous eyes */}
          <path d="M21 29 L28.5 31.5 L22.5 34.5 Z" fill="#FFF8E8" />
          <path d="M43 29 L35.5 31.5 L41.5 34.5 Z" fill="#FFF8E8" />
          <circle cx="25.2" cy="31.8" r="1.4" fill="#9E2A3B" />
          <circle cx="38.8" cy="31.8" r="1.4" fill="#9E2A3B" />
          {/* Brow jewel */}
          <path d="M32 21.5 L34 25 L32 28.5 L30 25 Z" fill="#F5CE78" />
        </g>
      );

    case 'whale': // Cloud Whale
      return (
        <g>
          <rect x="6" y="4" width="52" height="54" rx="22" fill="#1C3147" />
          <circle cx="17" cy="16" r="1.5" fill="#F5CE78" />
          <circle cx="45" cy="14" r="1.7" fill="#FFF8E8" />
          {/* Whale body */}
          <path
            d="M11 36 C11 23 22 19 34 21 C43 23 47 29 48 35 L54 29 C55 34 54 39 50 41 L54 46 C49 46 45 43 43 40 C37 46 17 47 11 36 Z"
            fill="#5C8BB5"
            stroke="#1C354F"
            strokeWidth="1.2"
          />
          <path d="M13 37 C20 44 34 45 41 40 C34 41 21 40 13 37 Z" fill="#F8F0DF" />
          <circle cx="20.5" cy="32.5" r="2.1" fill="#13222E" />
          <circle cx="21.2" cy="31.8" r="0.7" fill="#FFFDF7" />
          {/* Starry fountain spout */}
          <path d="M25 20 C24 14 20.5 13 18 14.5 M25 20 C26 14 29.5 13 32 14.5" stroke="#F5CE78" strokeWidth="1.7" strokeLinecap="round" fill="none" />
        </g>
      );

    case 'unicorn': // Prism Colt
      return (
        <g>
          <rect x="6" y="4" width="52" height="54" rx="22" fill="#322340" />
          {/* Spiral golden horn */}
          <path d="M32 9 L35.5 23 L28.5 23 Z" fill="#F5CE78" stroke="#8A6623" strokeWidth="1" />
          {/* Flowing berry-violet mane */}
          <path d="M24 22 C16 26 14 36 19 46 C22 39 25 33 29 28 Z" fill="#B55D82" />
          {/* Ivory head */}
          <path
            d="M25 21 C33 19 43 24 45 33 C46 40 42 45 36 46 L25 44 C22 37 22 27 25 21 Z"
            fill="#FFF8E8"
            stroke="#59463C"
            strokeWidth="1.1"
          />
          <path d="M24 21 L20.5 13.5 L29.5 19.5 Z" fill="#FFF8E8" stroke="#59463C" strokeWidth="1" />
          <circle cx="35.5" cy="31" r="2.2" fill="#2A1E24" />
          <circle cx="36.2" cy="30.2" r="0.8" fill="#FFFDF7" />
          <circle cx="48" cy="18" r="1.8" fill="#F5CE78" />
        </g>
      );

    case 'frog': // Moss Frog
      return (
        <g>
          <rect x="6" y="4" width="52" height="54" rx="22" fill="#173026" />
          {/* Lilypad */}
          <ellipse cx="32" cy="49" rx="22" ry="7" fill="#2E5F48" />
          {/* Eye domes */}
          <circle cx="22.5" cy="25" r="6.5" fill="#6AA35B" stroke="#23421E" strokeWidth="1.1" />
          <circle cx="41.5" cy="25" r="6.5" fill="#6AA35B" stroke="#23421E" strokeWidth="1.1" />
          {/* Cheeky frog face */}
          <ellipse cx="32" cy="37" rx="16.5" ry="12.5" fill="#6AA35B" stroke="#23421E" strokeWidth="1.1" />
          <ellipse cx="32" cy="42" rx="11.5" ry="6.2" fill="#ECE0C2" />
          <circle cx="22.5" cy="25" r="3.5" fill="#FFF8E8" />
          <circle cx="41.5" cy="25" r="3.5" fill="#FFF8E8" />
          <circle cx="22.5" cy="25" r="1.8" fill="#17241D" />
          <circle cx="41.5" cy="25" r="1.8" fill="#17241D" />
          <path d="M25 36.5 Q32 42 39 36.5" stroke="#1E3323" strokeWidth="1.8" fill="none" strokeLinecap="round" />
          {/* Tiny golden frog-prince crown */}
          <path d="M27.5 18.5 L28.5 12.5 L32 16 L35.5 12.5 L36.5 18.5 Z" fill="#F5CE78" stroke="#7A5A1E" strokeWidth="0.9" />
        </g>
      );

    case 'star': // Comet Spark
      return (
        <g>
          <rect x="6" y="4" width="52" height="54" rx="22" fill="#19283B" />
          <circle cx="32" cy="31" r="21" fill="none" stroke="#D4BA82" strokeWidth="1" opacity="0.45" />
          {/* Glowing comet tail */}
          <path d="M12 49 Q23 39 34 30" stroke="#EBD191" strokeWidth="3.2" strokeLinecap="round" opacity="0.8" />
          <path d="M17 53 Q27 43 36 33" stroke="#FFF8E8" strokeWidth="1.5" strokeLinecap="round" opacity="0.6" />
          {/* Radiant 4-point star */}
          <path d="M36 10 L40.5 23.5 L54 28 L40.5 32.5 L36 46 L31.5 32.5 L18 28 L31.5 23.5 Z" fill="#F5CE78" stroke="#8F6A24" strokeWidth="1" />
          <path d="M36 16.5 L38.5 25.5 L47.5 28 L38.5 30.5 L36 39.5 L33.5 30.5 L24.5 28 L33.5 25.5 Z" fill="#FFFDF5" />
          <circle cx="19" cy="17" r="2" fill="#F8F0DF" />
          <circle cx="48" cy="45" r="1.7" fill="#EBD191" />
        </g>
      );

    default:
      return (
        <g>
          <rect x="6" y="4" width="52" height="54" rx="22" fill="#1C2E2B" />
          <path d="M32 12 L47 31 L32 50 L17 31 Z" fill="#8C4251" stroke="#F5CE78" strokeWidth="2" />
          <path d="M32 21 L34.5 28.5 L42 31 L34.5 33.5 L32 41 L29.5 33.5 L22 31 L29.5 28.5 Z" fill="#FFF8E8" />
        </g>
      );
  }
}

/**
 * Miniature physical standee pawn SVG: sculpted colored wooden base ring + painted creature crest.
 * Used both on the illustrated game board and in the rankings legend so players match pawns instantly.
 */
export function StandeePawnSvg({
  avatarId,
  seatColor,
  isMe = false,
  isStoryteller = false,
  isWinner = false,
  className = 'w-full h-full',
}: {
  avatarId: string;
  seatColor: SeatColorSpec;
  isMe?: boolean;
  isStoryteller?: boolean;
  isWinner?: boolean;
  className?: string;
}) {
  const clipId = React.useId();

  return (
    <svg
      viewBox="0 0 64 78"
      className={className}
      aria-hidden="true"
      style={{ overflow: 'visible' }}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="10" y="6" width="44" height="46" rx="20" />
        </clipPath>
      </defs>

      {/* Tabletop cast shadow */}
      <ellipse cx="32" cy="70.5" rx="22" ry="6.2" fill="rgba(7, 13, 16, 0.56)" />

      {/* Current-player or Winner radiant ground ring */}
      {(isMe || isWinner) && (
        <ellipse
          cx="32"
          cy="66.5"
          rx="25.5"
          ry="8.2"
          fill="none"
          stroke={isWinner ? '#FFE592' : '#F8F0DF'}
          strokeWidth={isWinner ? '2.4' : '1.8'}
          strokeOpacity={isWinner ? '0.95' : '0.85'}
        />
      )}

      {/* 3D Painted Wooden Base Pedestal (side wall) */}
      <path
        d="M11 61 L11 66.5 C11 71.5 20.4 74.5 32 74.5 C43.6 74.5 53 71.5 53 66.5 L53 61 Z"
        fill={seatColor.dark}
        stroke="#1B130E"
        strokeWidth="1.2"
      />

      {/* 3D Painted Wooden Base Top Ring */}
      <ellipse
        cx="32"
        cy="61"
        rx="21"
        ry="7.5"
        fill={seatColor.base}
        stroke={seatColor.rim}
        strokeWidth="1.8"
      />

      {/* Base wooden slot highlight */}
      <ellipse
        cx="32"
        cy="60.6"
        rx="15.5"
        ry="4.2"
        fill="none"
        stroke="#FFF8E8"
        strokeOpacity="0.4"
        strokeWidth="1"
      />

      {/* Standee wooden stem connecting crest into base */}
      <path d="M24 49 L40 49 L42 61 L22 61 Z" fill={seatColor.dark} />
      <path d="M25.5 49 L38.5 49 L39.5 60 L24.5 60 Z" fill={seatColor.base} />

      {/* Sculpted Standee Crest Outer Backing */}
      <rect
        x="7.5"
        y="3.5"
        width="49"
        height="51"
        rx="22.5"
        fill={isWinner ? '#F5CE78' : isMe ? '#F8F0DF' : '#EBD191'}
        stroke={seatColor.dark}
        strokeWidth="2.4"
      />

      {/* Seat color enamel inner frame */}
      <rect
        x="9.5"
        y="5.5"
        width="45"
        height="47"
        rx="20.5"
        fill={seatColor.base}
      />

      {/* Clipped Storybook Creature Portrait */}
      <g clipPath={`url(#${clipId})`} transform="translate(0, 1.5)">
        <PawnCreatureArt avatarId={avatarId} />
      </g>

      {/* Subtle glass/lacquer upper rim sheen */}
      <rect
        x="10.2"
        y="6.2"
        width="43.6"
        height="45.6"
        rx="19.8"
        fill="none"
        stroke={isStoryteller || isWinner ? '#FFE592' : seatColor.rim}
        strokeWidth={isStoryteller || isWinner ? '2.2' : '1.4'}
        strokeOpacity="0.92"
      />
    </svg>
  );
}

export interface BoardTokenProps {
  player: PlayerPublicState;
  /** Left % position on the board (0..100) */
  xPct: number;
  /** Top % position on the board (0..100) */
  yPct: number;
  isMe: boolean;
  isStoryteller: boolean;
  isWinner: boolean;
  /** Whether this bot is currently thinking about its move */
  isThinking?: boolean;
  /** Current lap badge (e.g. "+30") when score loops past 30 */
  lapBadge: string | null;
  /** Active positive delta bubble (e.g. +3) shown while scoring */
  deltaBubble: number | null;
  /** Increments on each individual hop step so framer-motion triggers a crisp jump arc */
  hopStepId: number;
  /** Duration of one hop step in seconds */
  hopDurationSec: number;
  /** Whether token is actively mid-hop */
  isHopping: boolean;
  /** Disable motion when prefers-reduced-motion is active */
  reducedMotion: boolean;
  /** Compact size for narrow sidebar vs larger featured size */
  /** Optional scale multiplier when a space is very crowded (5+ pawns) */
  crowdScale?: number;
  size: 'sidebar' | 'featured';
  zIndex: number;
  isActiveTooltip: boolean;
  onActivate: () => void;
  onDeactivate: () => void;
}

export function BoardToken({
  player,
  xPct,
  yPct,
  isMe,
  isStoryteller,
  isWinner,
  isThinking = false,
  lapBadge,
  deltaBubble,
  hopStepId,
  hopDurationSec,
  isHopping,
  reducedMotion,
  crowdScale = 1,
  size,
  zIndex,
  isActiveTooltip,
  onActivate,
  onDeactivate,
}: BoardTokenProps) {
  const seatColor = getSeatColor(player.seatIndex);
  const preset = getAvatarPreset(player.avatar);

  // Size tuned so 12 tokens fit cleanly at 280px sidebar width AND hit 44px touch targets on featured mobile
  const sizeClass =
    size === 'featured'
      ? 'w-11 h-12 sm:w-10 sm:h-12'
      : 'w-7 h-9 sm:w-8 sm:h-10';

  const arcHeight = size === 'featured' ? -18 : -13;

  // Auto-position tooltip to prevent edge overflow
  const tooltipHorizontalClass =
    xPct < 24
      ? 'left-0 translate-x-0'
      : xPct > 76
        ? 'right-0 translate-x-0'
        : 'left-1/2 -translate-x-1/2';
  const tooltipVerticalClass = yPct < 24 ? 'top-full mt-1.5' : 'bottom-full mb-2';

  const ariaLabel = [
    player.name,
    `${player.score} points`,
    isMe ? 'You' : null,
    isStoryteller ? 'Storyteller' : null,
    isWinner ? 'Winner' : null,
    isThinking ? 'Thinking' : null,
    lapBadge ? `Lap ${lapBadge}` : null,
  ]
    .filter(Boolean)
    .join(', ');

  // Outer inset-0 wrapper lets Framer Motion animate GPU transform (x%/y% of board) instead of left/top.
  return (
    <motion.div
      className="pointer-events-none absolute inset-0"
      initial={false}
      animate={{
        x: `${xPct}%`,
        y: `${yPct}%`,
      }}
      transition={
        reducedMotion
          ? { duration: 0 }
          : {
              duration: isHopping ? hopDurationSec : 0.34,
              ease: [0.22, 1, 0.36, 1],
            }
      }
      style={{ zIndex: isActiveTooltip ? 60 : isHopping ? 52 : zIndex }}
    >
      <div
        data-board-token={player.id}
        data-player-name={player.name}
        className="pointer-events-auto absolute left-0 top-0 -translate-x-1/2 -translate-y-[74%]"
      >
      {/* Winner celebratory sparkles & radiant aura */}
      {isWinner && !reducedMotion && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-3 flex items-center justify-center"
        >
          <motion.span
            className="absolute inset-0 rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(255, 224, 130, 0.65) 0%, rgba(245, 206, 120, 0.18) 55%, transparent 75%)',
            }}
            animate={{ scale: [0.92, 1.18, 0.96], opacity: [0.7, 1, 0.72] }}
            transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          />
          {[
            { x: -16, y: -20, delay: 0 },
            { x: 18, y: -18, delay: 0.25 },
            { x: -19, y: 2, delay: 0.5 },
            { x: 19, y: 4, delay: 0.75 },
            { x: 0, y: -26, delay: 0.4 },
          ].map((sp, i) => (
            <motion.span
              key={i}
              className="absolute h-2 w-2 rounded-full bg-[#FFE9A3] shadow-[0_0_8px_#F5CE78]"
              initial={{ x: 0, y: 0, scale: 0.4, opacity: 0 }}
              animate={{
                x: [0, sp.x],
                y: [0, sp.y],
                scale: [0.4, 1.1, 0],
                opacity: [0, 1, 0],
              }}
              transition={{
                duration: 1.6,
                delay: sp.delay,
                repeat: Infinity,
                repeatDelay: 0.5,
                ease: 'easeOut',
              }}
            />
          ))}
        </div>
      )}

      {/* Floating +N score delta bubble */}
      <AnimatePresence>
        {deltaBubble !== null && deltaBubble > 0 && (
          <motion.div
            key={`delta-${player.id}-${deltaBubble}`}
            initial={reducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 6, scale: 0.65 }}
            animate={{ opacity: 1, y: -4, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.8 }}
            transition={{ duration: reducedMotion ? 0 : 0.25 }}
            className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 z-40 whitespace-nowrap rounded-full border border-[#FFE39C]/90 bg-[#18233E] px-1.5 py-0.5 font-code text-[10px] sm:text-[11px] font-extrabold leading-none text-[#FFE699] shadow-[0_4px_12px_rgba(6,12,24,0.85)]"
          >
            +{deltaBubble}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Subtle Bot "thinking…" bubble floating above token when bot still needs to act */}
      {isThinking && !(deltaBubble !== null && deltaBubble > 0) && (
        <span
          aria-hidden="true"
          data-testid="board-token-thinking"
          className="pointer-events-none absolute -top-3.5 left-1/2 -translate-x-1/2 z-40 inline-flex items-center gap-[2px] rounded-full border border-[#EBD191]/85 bg-[#18233E]/95 px-1.5 py-[3px] shadow-[0_4px_10px_rgba(6,12,24,0.85)]"
        >
          {[0, 1, 2].map((idx) => (
            <span
              key={idx}
              className={`inline-block h-1 w-1 rounded-full bg-[#FFE699] ${
                reducedMotion ? 'opacity-90' : 'animate-bot-thinking-dot'
              }`}
              style={reducedMotion ? undefined : { animationDelay: `${idx * 180}ms` }}
            />
          ))}
        </span>
      )}

      {/* Parabolic hop arc wrapper */}
      <motion.div
        key={`hop-arc-${hopStepId}`}
        initial={false}
        animate={
          !reducedMotion && hopStepId > 0
            ? {
                y: [0, arcHeight, 0],
                scale: [1, 1.14, 1],
              }
            : { y: 0, scale: 1 }
        }
        transition={{
          duration: Math.max(0.12, hopDurationSec),
          ease: 'easeInOut',
        }}
      >
        <button
          type="button"
          onMouseEnter={onActivate}
          onMouseLeave={onDeactivate}
          onFocus={onActivate}
          onBlur={onDeactivate}
          onClick={(e) => {
            e.stopPropagation();
            if (isActiveTooltip) {
              onDeactivate();
            } else {
              onActivate();
            }
          }}
          aria-label={ariaLabel}
          style={crowdScale !== 1 ? { transform: `scale(${crowdScale})` } : undefined}
          className={`group relative block ${sizeClass} cursor-pointer rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FFE39C] focus-visible:ring-offset-1 focus-visible:ring-offset-[#131A2F] transition-transform hover:scale-110 ${
            !player.isConnected ? 'opacity-65 grayscale-[40%]' : ''
          }`}
        >
          <StandeePawnSvg
            avatarId={preset.id}
            seatColor={seatColor}
            isMe={isMe}
            isStoryteller={isStoryteller}
            isWinner={isWinner}
          />

          {/* Tiny Crown (Winner) or Sparkle (Storyteller) crest */}
          {isWinner ? (
            <span
              aria-hidden="true"
              className="absolute -top-2 left-1/2 -translate-x-1/2 flex h-4 w-4 items-center justify-center rounded-full border border-[#FFF8E8] bg-gradient-to-br from-[#FFE592] to-[#B68938] text-[#172B27] shadow-md"
            >
              <Crown className="h-2.5 w-2.5" strokeWidth={2.4} />
            </span>
          ) : isStoryteller ? (
            <span
              aria-hidden="true"
              className="absolute -top-1.5 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-[#FFF8E8]/90 bg-[#B69A62] text-[#172B27] shadow-xs"
            >
              <Sparkles className="h-2 w-2" strokeWidth={2.2} />
            </span>
          ) : null}

          {/* Lap badge (+30, +60) when looping past space 30 */}
          {lapBadge && (
            <span
              aria-hidden="true"
              className="absolute -bottom-1 -right-1.5 rounded-full border border-[#EBD191]/85 bg-[#162038] px-1 py-[1px] font-code text-[8px] font-extrabold leading-none text-[#FFE699] shadow-xs"
            >
              {lapBadge}
            </span>
          )}
        </button>
      </motion.div>

      {/* Interactive Tooltip (Hover / Focus / Tap) */}
      {isActiveTooltip && (
        <div
          role="tooltip"
          className={`pointer-events-none absolute ${tooltipVerticalClass} ${tooltipHorizontalClass} z-50 min-w-[128px] max-w-[180px] rounded-xl border border-[#D4BA82]/85 bg-[#151E34]/96 px-2.5 py-1.5 text-left text-[#FFF8E8] shadow-[0_12px_28px_rgba(4,8,16,0.85)] backdrop-blur-xs`}
        >
          <div className="flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/60"
              style={{ backgroundColor: seatColor.base }}
            />
            <span className="truncate font-display text-xs font-bold text-[#FFF8E8]">
              {player.name}
            </span>
          </div>
          <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[#E6D6BC]">
            <span className="font-code font-bold text-[#FFE592]">{player.score} pts</span>
            <span className="truncate text-[10px] text-[#D8C5A5]">
              {isWinner
                ? 'Champion'
                : isStoryteller
                  ? 'Storyteller'
                  : isMe
                    ? 'You'
                    : preset.name}
            </span>
          </div>
          {isThinking && (
            <div className="mt-0.5 font-display text-[10px] font-semibold text-[#EBD191]">
              Thinking…
            </div>
          )}
          {lapBadge && (
            <div className="mt-0.5 text-[10px] font-semibold text-[#82EBFA]">
              Lap bonus {lapBadge}
            </div>
          )}
        </div>
      )}
      </div>
    </motion.div>
  );
}
