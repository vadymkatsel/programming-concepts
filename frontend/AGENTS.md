# Frontend Engineering & Anti-Slop Design Rules

These rules apply strictly to everything inside `frontend/`. Violations of the visual rules below are considered broken builds.

---

## 1. Styling Architecture & Anti-Slop Design System (Non-Negotiable)

We follow the **PyCharm Islands** engineered aesthetic: neutral matte obsidian in dark mode (`#07080a` / `rgba(15, 16, 20, 0.78)`), warm anti-glare paper in light mode (`#F0EDE8` / `#FAF8F4` — NEVER blinding `#FFFFFF`), single orange brand accent (`#FF6500` dark / `#D95500` light), hairline borders, and monospace technical chrome.

### 4-Level Styling Strategy (Reusable & Flexible)
1. **Design Tokens (`src/shared/styles/tokens.css` + Tailwind CSS v4 `@theme`):** Single source of truth for colors, fonts, radii, liquid glass bars, and dark/light themes. Both Tailwind utilities and CSS Modules MUST consume these semantic tokens — never hardcode random hex colors.
2. **Base Primitives (`src/shared/ui/`):** Keep small (~8–10 truly shared components: `Button`, `GlassPanel`, `Input`, `Select`, `Modal`, `Tabs`, `Badge`, `StatusPill`, `DataTable`) built on **Radix UI** (accessible headless primitives) + **`CVA`** (`class-variance-authority`). Every primitive MUST accept `className` merged via `cn()` (`clsx` + `tailwind-merge`) as a clean escape hatch. Never push one-off feature cards into `shared/ui/`.
3. **Feature-Specific Styling (`src/features/<name>/`):** Compose from `shared/ui/` primitives + Tailwind utilities for layout/spacing/hover tweaks. Whenever a component needs genuinely custom visual effects (pseudo-elements, spotlight hovers, complex grids/animations), place a co-located `*.module.css` next to it consuming `var(--...)` tokens.
4. **Course Markdown (`src/shared/markdown/prose.css`):** Dedicated scoped stylesheet for rendered `.md` course content (`.callout-*`, `.panel-tabset`, tables, code blocks, Pyodide cells, KaTeX).

### Strictly Prohibited ("AI Slop" Blacklist)
- **NO generic uncustomized UI kits:** Bootstrap, MUI, Chakra, or raw copy-pasted purple/indigo Shadcn templates are **strictly forbidden**. (Tailwind CSS v4 + headless Radix UI bound strictly to our `@theme` tokens is the approved stack).
- **NO generic AI color palettes:** Never introduce purple, violet, indigo, neon-cyan, or multi-stop rainbow gradients (exception: the 3 existing course cards' subtle original amber/emerald/indigo glows). The **only** brand accent is `--accent-color` (`#FF6500` dark / `#D95500` light), plus restrained semantic statuses.
- **NO blue-tinted dark surfaces or blinding pure-white light surfaces:** Dark theme MUST stay neutral matte obsidian (`#07080a` / `#111216`), NOT bluish slate. Light theme MUST stay warm papery alabaster (`#F0EDE8` / `#FAF8F4` / `#EFECE6`), NEVER pure `#FFFFFF`.
- **NO bulky headers or decorative noise:** Headers on code blocks, Pyodide cells, and callouts MUST stay slim (`~30–32px` height, `0.28–0.34rem` vertical padding). No thick colored top borders, no giant orange "Run" bricks, no full-background neon callout fills.
- **NO box/badge spam:** Do not wrap every breadcrumb, eyebrow, or active nav item in a bordered pill box. Prefer subtle text/icon glow (`text-shadow` / `drop-shadow`) for active navigation and course eyebrows; reserve bordered boxes for true status badges and interactive controls.
- **NO loud liquid-glass borders:** Floating bars (`TopBar`, mobile bottom tab bar) use `.liquid-glass-bar` with subtle translucent fill + `blur(20px) saturate(160%)` and whisper-thin `1px` borders (`0.07–0.08` alpha) — NEVER bright white `inset` rim highlights or heavy `shadow-2xl`.
- **NO raw OS `<select>` dropdowns:** Always use custom rounded dropdowns matching our dark/light theme (never sharp system `<option>` popups).
- **NO bubbly "toy" geometry:** Never use `border-radius > 14px` on cards/panels (no `rounded-2xl`/`rounded-3xl`) or giant pill buttons. Stick to the exact scale:
  - `6px–8px` — badges, tags, inputs, buttons, code inline, compact dropdowns;
  - `10px–12px` — islands, callouts, secondary containers;
  - `14px` — floating glass bars and modals.
- **NO emoji clutter in UI chrome:** Do not sprinkle emojis (`🚀`, `✨`, `📚`, `🎉`) into navbar links, buttons, table headers, empty states, or form labels. Use crisp inline SVG icons (`14px–18px`, `1.75px` stroke) or clean monospace labels.
- **NO bloated card grids or SaaS marketing filler:** Teacher views MUST use compact, high-density data tables with sticky headers and inline controls. On sparse pages (`/profile`, `/defenses`), NEVER pad empty space with fake marketing feature cards, debug buttons (like manual «Оновити профіль»), or technical footer ballast (`[AUTH] Сесія активна...`).
- **Auth & Profile UX Standards:**
  - Guest `TopBar` shows a compact `Увійти` button opening `LoginModal` (Radix `Dialog`) over the current page; `/defenses` guest state renders a subtle blurred queue skeleton behind centered `<LoginCard />`.
  - Google Sign-In button MUST sit on a neutral surface (never orange, which swallows the multicolor Google `G` mark).
  - Active `TopBar` profile button uses a subtle accent border (`border-accent-border bg-accent-soft`), never solid orange fill. Use our crisp neutral matte monogram avatar (`VK`) everywhere so default Google green squares never clash with the palette.
  - Profile page uses a full-width, height-aligned 2-column grid (`items-stretch`, capped internal scroll on lists) with a unique deterministic smooth mesh-gradient cover (no grid/dot overlays).

### Mandatory Design & UX Pillars
1. **Pillar 1 — Typography & Code Parity:**
   - `--font-mono` (`'JetBrains Mono', monospace`) for all technical chrome: system badges, queue positions, timestamps, estimated times, grades, navigation trees, status pills, and code blocks. Always apply `font-variant-numeric: tabular-nums` to numbers, timers, grades, and table columns.
   - `--font-sans` (`'Ubuntu'`, `'SF Pro Display'`, system sans) for course prose and headings (`letter-spacing: -0.01em`, `line-height: 1.72`, restrained size `~1.06rem`).
   - Interactive `PyodideCell` (CodeMirror 6) MUST visually match static `CodeBlock` (Shiki): same GitHub Dark/Light palette, `0.89rem` font size, and spacious `line-height: 1.68` (explicitly overriding CodeMirror's `1.4` default).
2. **Pillar 2 — PyCharm Islands Rhythm:**
   - Desktop layout: `TopBar` (`56px`, `.liquid-glass-bar`) + left `ToolRail` (`64px` with icon + Ukrainian label) + `20px` outer padding & gaps.
   - Full-height page islands MUST use `min-h-[calc(100vh-116px)]` (`56px` bar + `20px` gap + `40px` padding) so their bottom edge aligns pixel-for-pixel with `ToolRail` without unwanted vertical overflow.
   - Course Reader: 3-island workspace (`Project` left syllabus + `Reader` center + `На цій сторінці` right TOC). Collapsing side panels smoothly expands `.article` width (`820px → 980px → 1100px`). Module titles use a clean left accent bar + eyebrow (`BE / Section`), never a double horizontal divider above the first `h2`.
   - Callouts: restrained Quarto style — neutral `--bg-panel-solid` body, low-alpha (`8–9%`) slim header strip, crisp `3px` left accent border.
3. **Pillar 3 — Ukrainian-First Copy & Friendly Errors:**
   - All user-facing navigation, headings, pagination, tooltips, empty states, and student-facing errors MUST be in clear, friendly Ukrainian (avoid internal jargon like "воркер" or leaking raw wrapper tracebacks).
   - Keep English strictly for git/terminal/code aesthetics (`Update log`, `origin/main`, `terminal@user:~$`, `python`, `Ctrl+Enter`, `stdin`, `output`, `Run`, `Reset`, `Copy`).
4. **Pillar 4 — Mobile Hygiene (`360px` / `375px`):**
   - Zero horizontal overflow (`scrollWidth <= innerWidth`) on every route down to `360px`.
   - Always put `min-w-0` on flex/grid children containing `truncate` text or `<Badge>`s; allow long badges to wrap on narrow screens (`max-w-full whitespace-normal`).
   - Collapse secondary feeds (like `Update log`) by default on `< md`; hide non-essential chrome (like terminal `next` button) on small screens; use tighter outer padding (`p-2.5 sm:p-4 md:p-5`) with `pb-[84px]` above the floating mobile bottom tab bar.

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
