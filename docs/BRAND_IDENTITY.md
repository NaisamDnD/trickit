# Trick It — Enchanted Storybook Brand Identity & Visual System

## 1. Visual Direction & Brand Personality

**Trick It** is an heirloom **Enchanted Storybook** tabletop party game — atmospheric, literary, handcrafted, and deeply inviting.

- **Aesthetic**: Illuminated nineteenth-century fairy-tale folio meets candlelit woodland game table. Deep Midnight Forest velvet surfaces, warm Antique Parchment folios, gilded Antique Gold filigree, Deep Burgundy wax seals, and expressive serif typography.
- **What it IS**: Literary, tactile, romantic, mysterious, legible, and celebratory.
- **What it is NOT**: Flat SaaS chrome, neon esports dark mode, or noisy cartoon clutter. The 150 hand-illustrated art cards are the luminous plates of the book; the interface frames them like an heirloom edition.

---

## 2. Color Palette

| Token Name | CSS Variable | HEX | Role & Usage |
| :--- | :--- | :--- | :--- |
| **Midnight Forest** | `--forest` | `#172B27` | Primary dark tabletop & hero canvas, header book-spine, card-back field |
| **Forest Deep** | `--forest-deep` | `#0F1F1C` | Deepest shadow vignettes, recessed dark trays, card inner borders |
| **Forest Canopy** | `--forest-light` | `#223C36` | Elevated dark surfaces, subtle radial glows, online & active badges |
| **Antique Parchment** | `--parchment` | `#F0E5CF` | Primary light folio surface, reading sheets, modal pages, card stock border |
| **Warm Ivory Highlight** | `--parchment-light` | `#F7EFE0` | Elevated parchment cards, hover highlights, luminous stars on dark |
| **Aged Paper** | `--aged-paper` | `#D8C5A5` | Hairline folio borders, double-frame rules, parchment inset shadows |
| **Antique Gold** | `--gold` | `#B69A62` | Gilded frames, botanical filigree, chapter dividers, storyteller rings |
| **Burnished Gold** | `--gold-light` | `#D4BA82` | Shimmering highlights on dark Midnight Forest surfaces, active strokes |
| **Deep Burgundy** | `--burgundy` | `#713D46` | Primary wax-seal CTAs, heirloom medallions, "IT" accent on light |
| **Burgundy Deep** | `--burgundy-deep` | `#572C34` | Pressed wax-seal states, medallion shadow edges |
| **Ink Brown** | `--ink` | `#342820` | Primary body & display text on Antique Parchment surfaces |
| **Soft Sepia** | `--ink-muted` | `#645244` | Secondary captions, literary subtitles, subtle metadata on parchment |

### Contrast & Accessibility Notes
- `#342820` (Ink Brown) on `#F0E5CF` (Antique Parchment) achieves **11.1:1** contrast (AAA).
- `#F0E5CF` (Antique Parchment) on `#172B27` (Midnight Forest) achieves **11.8:1** contrast (AAA).
- `#F0E5CF` on `#713D46` (Deep Burgundy wax-seal buttons) achieves **7.4:1** contrast (AAA).
- High-contrast mode (`html[data-high-contrast="true"]`) deepens ink and widens border contrast automatically.

---

## 3. Typography

| Role | Font Family | CSS Variable | Weights | Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Display Serif** | `Fraunces` | `--font-display` | `600`, `700`, `800` (+ italic) | Brand wordmark, hero titles, phase banners, storyteller clues, round announcements |
| **Literary Serif** | `Cormorant Garamond` | `--font-literary` | `400`, `500`, `600`, `700` (+ italic) | Chapter captions, poetic subtitles, storybook quotes, ornamental labels |
| **Functional UI** | `Manrope` | `--font-sans` | `400`, `500`, `600`, `700` | Navigation, buttons, player names, rules copy, room controls, scores |

---

## 4. Logo Suite & Brand Assets

All SVG brand assets are authored in `assets/brand/` and mirrored to `apps/web/public/brand/` (with `favicon.svg` also mirrored to `apps/web/public/favicon.svg` and `apps/web/src/app/icon.svg`).

| Asset | ViewBox | Path (`apps/web/public/...`) | Purpose |
| :--- | :--- | :--- | :--- |
| **Primary Logo (Light Surfaces)** | `420×112` | `/brand/logo-primary.svg` | Horizontal storybook crest with Midnight Forest + Burgundy wordmark for parchment surfaces |
| **Primary Logo (Dark Surfaces)** | `420×112` | `/brand/logo-primary-light.svg` | Light-ink Antique Parchment & Burnished Gold wordmark for Midnight Forest headers/heroes |
| **Secondary Crest (Parchment)** | `220×220` | `/brand/logo-secondary.svg` | Stacked parchment & gold medallion crest for light folios and modals |
| **Secondary Crest (Midnight)** | `220×220` | `/brand/logo-secondary-dark.svg` | Midnight Forest & gold medallion crest for dark tabletop overlays |
| **App Icon** | `512×512` | `/brand/app-icon.svg` | Midnight Forest rounded crest with Antique Gold filigree, crescent card, and Burgundy wax-seal diamond |
| **Favicon** | `64×64` | `/favicon.svg` & `src/app/icon.svg` | Crisp minimal Midnight Forest & gold browser tab icon |
| **Card Back** | `800×1200` | `/brand/card-back.svg` | Official heirloom 2:3 card back with botanical vines, crescents, and central Burgundy medallion |
| **Social / OpenGraph** | `1200×630` | `/brand/og-image.svg` | Enchanted Storybook OpenGraph & Twitter preview cover |

---

## 5. Official Card Back (`card-back.svg`)

Designed at exact `800×1200` (`2:3`) proportions to match all 150 illustrated art cards:
- **Outer Stock**: Rounded `#F0E5CF` Antique Parchment border (`rx="46"`) with `#D8C5A5` Aged Paper inner rule.
- **Field**: Midnight Forest radial vignette (`#223C36` → `#172B27` → `#0F1F1C`) overlaid with a subtle Antique Gold diamond lattice.
- **Ornamentation**: Symmetrical corner botanical vines, celestial arches, crescent moons, and guiding stars in `#B69A62` / `#D4BA82`.
- **Center Medallion**: Deep Burgundy (`#713D46`) heirloom oval framed in a gilded diamond housing the stacked `LICK / IT` Fraunces monogram.

---

## 6. Ornamental & Tactile UI System

- `.surface-parchment`: Tactile Antique Parchment (`#F0E5CF`) with subtle paper-fiber texture and warm inner glow.
- `.surface-forest`: Deep Midnight Forest (`#172B27`) woodland velvet tabletop texture with radial canopy illumination.
- `.storybook-frame`: Double-bordered gilded ornamental folio frame.
- `.wax-seal-btn`: Deep Burgundy (`#713D46`) embossed wax-seal primary action button with Antique Gold edge highlight.
- `.gold-hairline`: Delicate Antique Gold horizontal hairline rule.
- `StorybookOrnaments.tsx`: Shared `BotanicalCorner`, `ChapterDivider`, `WaxSealBadge`, `WoodlandHorizon`, `PageTurnShell`, and `ParchmentSheet` primitives.
