# Frontend Engineering & Anti-Slop Design Rules

These rules apply strictly to everything inside `frontend/`. Violations of the visual rules below are considered broken builds.

---

## 1. Styling Architecture & Anti-Slop Design System (Non-Negotiable)

We preserve and evolve the engineered aesthetic established in the original platform (`#08090d` deep dark / `#FCF7F8` warm light, `#FF6500` orange accent, hairline glass panels, monospace technical chrome).

### 4-Level Styling Strategy (Reusable & Flexible)
1. **Design Tokens (`src/shared/styles/tokens.css` + Tailwind CSS v4 `@theme`):** Single source of truth for colors, fonts, radii, and dark/light themes. Both Tailwind utilities and CSS Modules MUST consume these semantic tokens — never hardcode random hex colors.
2. **Base Primitives (`src/shared/ui/`):** Keep small (~8–10 truly shared components: `Button`, `GlassPanel`, `Input`, `Select`, `Modal`, `Tabs`, `Badge`, `StatusPill`, `DataTable`) built on **Radix UI** (accessible headless primitives) + **`CVA`** (`class-variance-authority`). Every primitive MUST accept `className` merged via `cn()` (`clsx` + `tailwind-merge`) as a clean escape hatch. Never push one-off feature cards into `shared/ui/`.
3. **Feature-Specific Styling (`src/features/<name>/`):** Compose from `shared/ui/` primitives + Tailwind utilities for layout/spacing/hover tweaks. Whenever a component needs genuinely custom visual effects (pseudo-elements, spotlight hovers, complex grids/animations), place a co-located `*.module.css` next to it consuming `var(--...)` tokens.
4. **Course Markdown (`src/shared/markdown/prose.css`):** Dedicated scoped stylesheet for rendered `.md` course content (`.callout-*`, `.panel-tabset`, tables, code blocks, KaTeX).

### Strictly Prohibited ("AI Slop" Blacklist)
- **NO generic uncustomized UI kits:** Bootstrap, MUI, Chakra, or raw copy-pasted purple/indigo Shadcn templates are **strictly forbidden**. (Tailwind CSS v4 + headless Radix UI bound strictly to our `@theme` tokens is the approved stack).
- **NO generic AI color palettes:** Never introduce purple, violet, indigo, neon-cyan, or multi-stop rainbow gradients (e.g., `bg-indigo-*`, `from-purple-*`). The **only** brand accent is `--accent-color` (`#FF6500` dark / `#F97316` light), plus restrained semantic statuses (muted green/amber/red at low background alpha `0.08–0.14` with `1px` border).
- **NO bubbly "toy" geometry:** Never use `border-radius > 14px` on cards/panels (no `rounded-2xl`/`rounded-3xl`) or giant pill buttons. Stick to the exact scale:
  - `6px` — badges, tags, inputs, buttons, code inline;
  - `10px` — top bars, callouts, secondary containers;
  - `14px` — primary glass panels and modals.
- **NO emoji clutter in UI chrome:** Do not sprinkle emojis (`🚀`, `✨`, `📚`, `🎉`) into navbar links, buttons, table headers, empty states, or form labels. Use crisp inline SVG icons (`16px–18px`, `1.5px–1.75px` stroke) or clean monospace labels (`[STATUS: OPEN]`, `POS #03`).
- **NO bloated card grids for dense data:** Teacher views (especially the Defense Session Queue & Moodle Grading view) MUST use compact, high-density data tables with sticky headers, row hover states, and inline controls — never giant sprawling cards with wasted whitespace.
- **NO heavy shadows or bouncy animations:** Use `1px solid var(--border-glass)` hairline borders and subtle transitions (`150ms–250ms ease`), never dramatic drop-shadows (`shadow-2xl`) or spring/bounce effects.

### Mandatory Design Pillars
1. **Pillar 1 — Typography Segregation:**
   - `--font-mono` (`'JetBrains Mono', monospace`) for all technical chrome: system badges, queue positions, timestamps, estimated times, grades, navigation trees, status pills, and code blocks. Always apply `font-variant-numeric: tabular-nums` to numbers, timers, grades, and table columns so digits align vertically.
   - `--font-sans` (`'Ubuntu'`, `'SF Pro Display'`, system sans) for course prose and headings (`letter-spacing: -0.01em`, `line-height: 1.6`).
2. **Pillar 2 — Surface & Atmosphere:**
   - Dark theme (`default`): `--bg-deep: #08090d`, `--bg-panel: rgba(13, 16, 25, 0.72)` with `backdrop-filter: blur(16px)`, `--border-glass: rgba(255, 255, 255, 0.08)`, hover `rgba(255, 255, 255, 0.16)`.
   - Light theme: `--bg-body: #FCF7F8`, `--fg-text: #413C3A`, `--code-bg: #EEE7E9`, crisp `1px solid rgba(0, 0, 0, 0.08)` borders (no muddy gray shadows).
   - Ambient background: subtle `36px–48px` hairline grid + ultra-low opacity (`0.035`) radial glow (`pointer-events: none`, fixed behind content).
3. **Pillar 3 — Unified Layout Rhythm:**
   - Consistent `Top Navbar` across Landing (`/`), Courses (`/courses/:slug/:module`), and Services (`/defenses`, `/teacher/*`, `/admin/*`).
   - Responsive collapse: right TOC hides `<= 1100px`; left sidebar converts to clean drawer `<= 860px`.

---

## 2. Frontend Architecture & Performance Rules

1. **Feature-Based Boundaries (`app -> pages -> features -> shared`):**
   - `features/<name>` must NEVER import internals from another `features/<other>`. Cross-cutting primitives belong in `shared/`.
2. **State & Contracts:**
   - Server state via `TanStack Query` only (no Redux).
   - All API request/response types must come from `openapi-typescript` generated schemas (`shared/lib/api-types.ts`) — do not hand-roll duplicate backend DTO interfaces.
3. **Security in Browser:**
   - Never store Moodle tokens in `localStorage` or `sessionStorage`. Hold non-persistent Moodle tokens strictly in React memory (`Context` / `useRef`), cleared on tab close.
4. **Zero-Bloat Content Rendering:**
   - `Pyodide` WebAssembly runtime and `Mermaid` must load **lazily** (on first "Run" click / dynamic `import()`), never blocking initial page paint.
   - Preserve full parity with existing Quarto syntax: `.callout-{note,tip,warning,important,caution}` (`title`, `collapse`, `appearance="minimal"`), `.panel-tabset`, `.column`, KaTeX math, and Shiki code highlighting.
