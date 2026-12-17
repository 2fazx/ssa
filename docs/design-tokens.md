# SSA Design Tokens & UX System

The visual system is a dark-first streaming UI built to match the Crunchyroll flow pixel-for-pixel in spacing and hierarchy, with 100 % SSA-owned branding, copy, icons and artwork. One token file drives both apps.

## Source of truth

- Tokens: `packages/ui/tokens.css` (CSS custom properties on `:root`, `[data-theme="dark"]`, `[data-theme="light"]`, responsive overrides at `max-width: 720px`, and `prefers-reduced-motion`).
- Components: `packages/ui/styles.css` (`ssa-*` classes) and `apps/web/src/app/globals.css` (page-level composition).
- Admin console: `apps/admin/src/app/globals.css` (`adm-*` classes) imports the same tokens and layers a dense console aesthetic on top.

Apps import tokens once in their root layout:

```css
@import "@ssa/ui/tokens.css";
@import "@ssa/ui/styles.css";
```

## Colour

| Token | Value | Role |
|---|---|---|
| `--ssa-orange` | `#f47521` | Primary brand accent, CTAs, focus ring |
| `--ssa-orange-hover` / `--ssa-orange-press` | `#ff8a3d` / `#d9621a` | Hover and pressed states |
| `--ssa-orange-soft` | `rgba(244,117,33,.14)` | Tinted chips, active nav, subtle highlights |
| `--ssa-bg` | `#141519` | App background |
| `--ssa-surface` | `#23252b` | Cards, panels, header menus |
| `--ssa-elevated` | `#2e3138` | Hover surfaces, inputs, modal headers |
| `--ssa-border` | `#3a3d44` | Hairlines and dividers |
| `--ssa-text` | `#ffffff` | Primary text |
| `--ssa-text-dim` | `#a0a0a0` | Secondary text, metadata, placeholders |
| `--ssa-gold` | `#ffd54f` | Ratings, filler markers, premium-style accents |
| `--ssa-success` | `#3ddc97` | Ready states, dub badge, success toasts |
| `--ssa-error` | `#ff4d6d` | Errors, destructive actions, LIVE |
| `--ssa-overlay` | `rgba(0,0,0,.72)` | Modal scrims, player gradients |
| `--ssa-header-bg` | `rgba(20,21,25,.85)` | Translucent sticky header |

Light theme overrides only surface/text/border/shadow tokens; brand orange is unchanged. `color-scheme` is set per theme so native controls follow along.

Contrast targets (WCAG 2.2 AA): body text on `--ssa-bg` and `--ssa-surface` is 15.8:1 and 13.6:1; dim text on surface is 5.9:1; white on orange buttons is only used for large/bold labels where ratio passes; focus is always reinforced by a 2 px outline, never colour alone.

## Typography

- Stack: `--ssa-font` → `"Lato", "Inter", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif` (no webfont download — zero third-party requests).
- Mono: `--ssa-font-mono` for timecodes, storage keys, episode IDs in admin.
- Sizes: `--ssa-fs-12/14/16/20/24/32` and fluid hero `--ssa-fs-hero: clamp(40px, 5vw, 56px)`.
- Line heights: `--ssa-lh-body: 1.5`, `--ssa-lh-heading: 1.2`.
- Headings and card titles use weight 700–800 with slight negative tracking; metadata uses 12–14 px dim text.

## Spacing, layout, radii

- 4 px base scale: `--ssa-space-1..16` = 4, 8, 12, 16, 20, 24, 32, 40, 48, 64.
- Content shell: `--ssa-max-width: 1440px`, gutter `--ssa-gutter: 24px` (16 px under 720 px).
- Sticky header height: `--ssa-header-h: 64px` desktop, 56 px mobile.
- Radii: `--ssa-radius: 4px` (cards, buttons, inputs), `--ssa-radius-lg: 8px` (modals, panels), `--ssa-radius-pill: 999px` (chips).
- Shadows: `--ssa-shadow-card`.
- Breakpoints: 360 (min supported), 480, 720, 1024, 1440 (max shell), 2560 (ultrawide — rows stay capped at the shell width while hero art bleeds full-bleed).

## Motion

| Token | Value | Use |
|---|---|---|
| `--ssa-motion-hover` | `150ms ease-out` | Card lift, buttons, menu hover |
| `--ssa-motion-carousel` | `300ms ease-out` | Row scroll snaps, tab indicator |
| `--ssa-motion-hero` | `600ms ease` | Hero slide cross-fade, backdrop pan |
| `--ssa-motion-page` | `200ms ease` | Route-level content fades |

`@media (prefers-reduced-motion: reduce)` collapses all four to `0ms linear`; JS-driven carousels use instant scrolling in that mode. No animation is required to understand state: every hover/focus/open cue has a static counterpart.

## Elevation & layering

`--ssa-z-header: 100`, `--ssa-z-overlay: 200`, `--ssa-z-modal: 300`, `--ssa-z-toast: 400`. The player chrome sits inside the player's own stacking context above the video but below modals.

## Components (`@ssa/ui`)

`Button` (primary/secondary/ghost/danger, sm/md), `Badge` + `AudioBadge` (SUB/DUB pill), `Card`, `Progress`, `Skeleton`, `CarouselRow`, `Modal`, `Tabs`, `Toast` (`ToastProvider` + `useToast`), `EmptyState`, `cn`.

## Accessibility contract (WCAG 2.2 AA)

- Every interactive control is a real `button`, `a`, `input` or Radix primitive with an accessible name; icon-only buttons carry `aria-label`.
- Visible 2 px `--ssa-focus` outline with 2 px offset on `:focus-visible`; focus is trapped in modals and restored on close; Escape closes overlays.
- Hit targets are at least 24 × 24 CSS px (40–44 px for header and player controls) — WCAG 2.5.8.
- Colour is never the only signal: audio badges carry text, status chips include labels, errors use icon + text + `role="alert"`, toasts use `aria-live="polite"`.
- All images carry `alt` (decorative art is `alt=""` with adjacent text). Page landmarks: one `<main>`, `<header>`, `<footer>`, sections with headings. Skip link is the first focusable element.
- Reduced-motion and 200 % zoom are supported; nothing relies on hover alone (touch and keyboard expose the same actions).
- Dynamic player state (quality, audio, subtitle) is announced via `aria-live` regions on the relevant menus.

## Page anatomy (viewer)

- **Header**: SSA wordmark, primary nav (Home, Browse, Schedule, News), search opener, watchlist, notifications bell, profile avatar menu. Translucent background, solid on scroll.
- **Home**: auto-advancing hero (5 titles from the API hero row with logo-styled titles, meta, synopsis, Watch now + Add to watchlist), Continue Watching, Popular, New on SSA, Simulcast Season, Top Rated, genre chips.
- **Series detail**: full-bleed banner with gradient scrim, poster, title, rating, age badge, audio badges, genre links, synopsis expander, Watch/Resume CTA, watchlist + share actions, season tabs, episode list with arc headings and optional filler hiding.
- **Watch**: full-viewport dark player stage, custom control bar, episode rail below (tabs for episodes/comments/details) and next-episode countdown.
- **Browse / Search**: persistent filter rail (genre, season, year, audio, sort) with URL-synced state and infinite "Load more".
- **Player chrome**: orange seek bar with buffered track, hover timestamp, skip chips ("Skip Intro", "Skip Recap", "Skip Credits"), settings popover (quality, speed, subtitles with size/colour/background/outline, audio SUB/DUB), episode next button, PiP, theatre, fullscreen.

## Branding rules

- Name: **SSA**. Logo: bold wordmark + orange underline bar (favicon and maskable icon in `apps/web/public`).
- Artwork: gradient placeholder posters, banners and per-episode thumbs generated for every seeded title (`apps/web/public/demo-art/<slug>/`).
- Avatars: ten generated `apps/web/public/avatars/avatar-1..10.svg`.
- No Crunchyroll logos, fonts, images, copy, or third-party requests anywhere in the repository.
