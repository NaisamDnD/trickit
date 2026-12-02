# LICK IT — Brand Identity & Visual System

## 1. Visual Direction & Brand Personality

**LICK IT** is a warm storybook gallery and tactile tabletop party game — imaginative, playful, editorial, and inviting.

- **Aesthetic**: Illustrated European board-game publisher meets cozy candlelit living room. Tactile paper stocks, warm parchment surfaces, deep ink typography, gilded celestial accents, and mischievous coral energy.
- **What it IS**: Whimsical, artistic, warm, handcrafted, expressive, legible, and celebratory.
- **What it is NOT**: Generic esports dark-mode, neon cyberpunk, flat SaaS blue, or noisy cartoon clutter. The 150 hand-illustrated art cards are the heroes of every screen; the interface frames them like a curated gallery table.

---

## 2. Color Palette

| Token Name | CSS Variable | HEX | Role & Usage |
| :--- | :--- | :--- | :--- |
| **Warm Parchment Canvas** | `--bg-canvas` | `#FBF7F0` | Primary page background, card stock outer borders, airy gallery canvas |
| **Soft Cream Surface** | `--bg-surface` | `#F3ECE0` | Elevated panels, lobby trays, secondary cards, clue banners, modals |
| **Deep Midnight Ink** | `--ink-primary` | `#1B1726` | Primary headings, body text, strong emblem strokes, high-contrast pills |
| **Twilight Plum** | `--ink-secondary` | `#2E2640` | Secondary body text, subtle subtitles, dark tabletop headers & card-back glow |
| **Card Back Midnight Plum** | `--card-back-bg` | `#231C35` | Deep plum field of the official `card-back.svg` and dark game-table accents |
| **Vermilion Coral** | `--accent-coral` | `#E8543E` | Primary CTA buttons, active focus states, playful brand stamp & "IT" wordmark |
| **Marigold Gold** | `--accent-gold` | `#E8A838` | Storyteller badge, turn highlight, celestial filigree, crown/victory moments |
| **Sage Teal** | `--accent-teal` | `#2F8F83` | Ready states, confirmed votes, connected room indicators, positive score ticks |
| **Dusty Lavender** | `--accent-lavender` | `#7A63A8` | Subtle decorative arches, secondary accents, bluff/decoy badges, back-card tint |
| **Warm Sand Border** | `--border-sand` | `#E3D7C3` | Hairline dividers, card trays, input borders, subtle gallery framing |

### Contrast & Accessibility Notes
- `#1B1726` on `#FBF7F0` achieves **16.5:1** contrast (AAA).
- `#2E2640` on `#F3ECE0` achieves **11.8:1** contrast (AAA).
- `#FBF7F0` on `#E8543E` (primary buttons) should use bold `700` weight (`>= 16px`) for crisp legibility.
- `#1B1726` on `#E8A838` (Storyteller badges) provides high contrast and warm celebratory clarity.

---

## 3. Typography

| Role | Font Family | Weights | Usage |
| :--- | :--- | :--- | :--- |
| **Editorial Display** | `Fraunces` (optical size, soft serif) | `600`, `700`, `800` (+ italic) | Brand wordmark, hero titles, phase banners, storyteller clues, round announcements |
| **UI & Body** | `Plus Jakarta Sans` | `400`, `500`, `600`, `700` | Navigation, buttons, player names, rules copy, lobby controls, tooltips |
| **Mono / Codes** | `JetBrains Mono` | `500`, `700` | 6-character room codes, live scores, round counters, timer readouts |

### Type Scale
- **Display Hero**: `Fraunces` `clamp(2.5rem, 5vw, 4rem)` / line-height `1.05` / tracking `-0.02em`
- **Section / Phase Title**: `Fraunces` `1.75rem–2.25rem` / line-height `1.15`
- **Storyteller Clue Quote**: `Fraunces` italic `1.5rem–2rem` / line-height `1.25`
- **Card / Panel Title**: `Plus Jakarta Sans` `1.125rem` (`700`)
- **Body**: `Plus Jakarta Sans` `0.95rem–1rem` (`400`/`500`) / line-height `1.55`
- **Eyebrow / Micro Label**: `Plus Jakarta Sans` `0.75rem` (`700`) / uppercase / tracking `0.14em`
- **Room Code**: `JetBrains Mono` `1.25rem–1.75rem` (`700`) / tracking `0.18em`

---

## 4. Logo Suite & Brand Assets

All SVG brand assets are authored in `assets/brand/` and mirrored to `apps/web/public/brand/` (with favicons mirrored to `apps/web/public/favicon.svg` and `apps/web/src/app/icon.svg`).

| Asset | ViewBox | Path (`apps/web/public/...`) | Purpose |
| :--- | :--- | :--- | :--- |
| **Primary Logo** | `420×112` | `/brand/logo-primary.svg` | Main horizontal lockup for landing hero, navbar, and documentation |
| **Secondary Crest (Light)** | `220×220` | `/brand/logo-secondary.svg` | Stacked storybook stamp badge for light headers, lobbies, and print/modals |
| **Secondary Crest (Dark)** | `220×220` | `/brand/logo-secondary-dark.svg` | Nocturnal plum & gold crest for dark table surfaces and overlays |
| **App Icon** | `512×512` | `/brand/app-icon.svg` | Rounded-square app icon, clear from `32×32` up to `512×512` |
| **Favicon** | `64×64` | `/favicon.svg` & `src/app/icon.svg` | Crisp minimal browser tab icon |
| **Card Back** | `800×1200` | `/brand/card-back.svg` | Official face-down 2:3 card back for dealing, shuffling, and hidden hands |
| **Social / OpenGraph** | `1200×630` | `/brand/og-image.svg` | OpenGraph & Twitter link preview card |

### Logo Usage Guidelines
- **Clear space**: Keep at least `0.5×` the emblem height clear on all sides.
- **Minimum size**: Do not render `logo-primary.svg` narrower than `140px`; switch to `favicon.svg` or `app-icon.svg` for compact icon slots.
- **Background pairing**: Use `logo-primary.svg` and `logo-secondary.svg` on Warm Parchment (`#FBF7F0`) or Soft Cream (`#F3ECE0`). Use `logo-secondary-dark.svg` on Deep Midnight Ink (`#1B1726`) or Twilight Plum (`#2E2640`).
- **Do not** distort aspect ratios, add neon drop-shadows, or recolor the emblem outside the defined palette.

---

## 5. Official Card Back (`card-back.svg`)

Designed at exact `800×1200` (`2:3`) proportions to match all 150 illustrated art cards:
- **Outer Stock**: Rounded `#FBF7F0` ivory border (`rx="46"`) with subtle `#E3D7C3` inner edge, matching the rounded corners of the 150 card PNGs/WebPs.
- **Field**: Deep Twilight Plum radial vignette (`#312749` → `#231C35` → `#181326`) overlaid with a delicate gold diamond star-lattice.
- **Ornamentation**: Symmetrical top-and-bottom celestial arches, crescent moons, botanical corner fleurons, and side compass diamonds in gilded `#E8A838`.
- **Center Medallion**: Gilded diamond-and-oval crest housing the stacked `LICK / IT` serif monogram with vermilion coral jewel accents. Fully symmetrical vertically for authentic tabletop presentation.

---

## 6. UI Styling Tokens

```css
:root {
  /* Palette */
  --bg-canvas: #FBF7F0;
  --bg-surface: #F3ECE0;
  --ink-primary: #1B1726;
  --ink-secondary: #2E2640;
  --card-back-bg: #231C35;
  --accent-coral: #E8543E;
  --accent-gold: #E8A838;
  --accent-teal: #2F8F83;
  --accent-lavender: #7A63A8;
  --border-sand: #E3D7C3;

  /* Radii */
  --radius-sm: 10px;
  --radius-md: 16px;
  --radius-lg: 24px;
  --radius-card: 18px;
  --radius-pill: 9999px;

  /* Tactile Tabletop Shadows */
  --shadow-card: 0 8px 20px -6px rgba(27, 23, 38, 0.16), 0 2px 6px -1px rgba(27, 23, 38, 0.08);
  --shadow-card-hover: 0 18px 34px -8px rgba(27, 23, 38, 0.24), 0 6px 12px -2px rgba(27, 23, 38, 0.10);
  --shadow-panel: 0 4px 16px -4px rgba(27, 23, 38, 0.08);

  /* Motion */
  --ease-card: cubic-bezier(0.22, 1, 0.36, 1);
  --duration-deal: 380ms;
  --duration-flip: 480ms;
}
```

### Tactile Card & Table Feel
- Cards always preserve their `2:3` aspect ratio (`aspect-[2/3]`) and transparent rounded corners.
- Hovering a playable card gently lifts it (`translateY(-8px) scale(1.02)`) with `--shadow-card-hover`.
- Selected cards receive a `3px` Vermilion Coral (`#E8543E`) or Marigold Gold (`#E8A838`) ring with a crisp warm offset.
- Keep animations purposeful and physical — cards deal, fan, and flip like heavyweight linen cardstock.

---

## 7. Card Asset Pipeline Reference

The 150 original cards are imported via `pnpm import-cards` (`node scripts/import-cards.mjs`):
- Preserves untouched originals in `assets/cards/original/`
- Generates `800×1200` WebP (q85) in `assets/cards/optimized/` & `apps/web/public/cards/optimized/`
- Generates `320×480` WebP (q80) in `assets/cards/thumbnails/` & `apps/web/public/cards/thumbnails/`
- Generates a `15×10` visual contact sheet at `assets/cards/contact-sheet.webp`
- Writes canonical `manifest.json` to both `assets/cards/manifest.json` and `apps/web/public/cards/manifest.json`
