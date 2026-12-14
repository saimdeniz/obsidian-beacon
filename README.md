# Beacon Studio — Editorial Archive & Analytics Studio for Obsidian

**Beacon** turns any folder, tag, or YAML property collection in your Obsidian Vault into a **schema-driven analytics studio, visual library, calendar, history ledger, notes feed, and customizable dashboard** — with **zero hardcoded property names** and **100% local Vault data**.

Whether you track games, books, films, comics, research papers, projects, workouts, or daily habits, Beacon automatically discovers your YAML frontmatter schema and builds tailored visualizations, filters, formulas, and interactive views around your own properties.

![Beacon Studio Dashboard](docs/media/dashboard.png)

---

## Core Philosophy

- **Zero Hardcoding (Schema-First):** Never forces fixed frontmatter names like `genre`, `rating`, or `status`. Point a Space at any folder, tag, or property filter and Beacon discovers every property's type (`text`, `number`, `date`, `boolean`, `list`, `url`, `image`) directly from your Markdown notes.
- **100% Local & Non-Destructive:** Reads your existing Obsidian Markdown & YAML frontmatter directly through Obsidian's metadata cache. Inline edits write back cleanly to frontmatter without altering your note body.
- **Editorial Design Language:** High-contrast broadsheet typography, 12-column responsive grids, cohesive hover focus animations, full **Dark & Light** modes, **16M custom accent color engine**, optional solid/gradient backdrops, and subtle **Seasonal Ambient** overlays.
- **Responsive Everywhere:** Adapts fluidly across full desktop windows, narrow Obsidian split panes (dynamic 5-tier top bar that smoothly shifts labels to icons), and touch/mobile viewports.
- **Bilingual UI:** Built-in **English** and **Türkçe** localization (`Settings → Appearance`).

---

## Views & Capabilities

### 1. Dashboard (Customizable Home)
A customizable Space home combining an editorial **Hero Banner**, a **1–6 tile customizable KPI ribbon**, a **12-month Year-to-Date (YTD) Tempo Strip**, embedded **Stats widgets**, and modular **Poster Shelves**.

- Built-in & rule-driven shelves: **In Progress**, **Upcoming**, **Recently Logged**, **On This Day (Past Years)**, **Pinned Library View**, and **Custom Shelves** (`property_match`, `date_span`, `date_upcoming`, `date_recent`, `date_on_this_day`, `all`).
- Full-width or half-width (50/50 side-by-side) block layout with live drag/reorder and live poster display controls (**Card Size · Aspect Ratio · Cover/Contain**).
- Every KPI tile, YTD month bar, and shelf link drills straight into an accurately pre-filtered **Library**, **Calendar**, or **History** view.

*(See the hero screenshot above for the full Dashboard view.)*

---

### 2. Library (Bases-Style Explorer)
A fast, visual explorer for browsing, filtering, grouping, and organizing thousands of notes in a Space.

- **Cards & Table Layouts:** Switch seamlessly between responsive poster grids (with live card size, aspect ratio, and `cover`/`contain` fit) and structured data tables.
- **Saved Views & Multi-Layer Filters:** Save unlimited custom views per Space with nested `AND`/`OR` filter groups (`All views` & `This view`), dynamic relative date operators (`last 7/30/90 days`, `this month`, `this year`, `next 30 days`), Obsidian Bases-style zero-shift Sort/Group/Filter/Properties popovers with property-type icons, inline Display sliders inside **Configure view**, in-place Properties drag-reordering, and column summary footers (`count`, `sum`, `avg`, `min`, `max`, `filled`, `empty`).
- **Inline Table Editing:** Double-click table cells to edit text, numbers, booleans, dates, or tags/lists inline with autocomplete suggestions.
- **Endless Scroll or Pagination:** Switch globally between smooth endless batch loading and classic bottom pagination (`Settings → Appearance`).
- **Filtered Serendipity:** Pick a random record respecting your active Library filters via Command Palette (`Pick Random Record`).

![Library Poster Grid](docs/media/library.png)

---

### 3. Stats & Cross-Space Overview (14 Analytical Widgets)
Build multi-tab analytics dashboards tailored to each Space with a **12-column drag-and-drop grid**, a **2–5 card Index Strip**, and global **All Time | Year | Month** time scoping (with inline period jumper and date-role switcher).

| Category | Widget | What It Visualizes |
| :--- | :--- | :--- |
| **Time & Activity** | **Timeline (`activity`)** | Monthly, weekly, or yearly bars/area with Count, Average, or Sum Y-axis, optional Stack By, and 4-step intensity color ramp |
| | **Calendar Heatmap (`heatmap`)** | 52-week annual matrix or full-width monthly calendar grid (count or numeric-weighted) |
| | **Weekday Pattern (`weekday`)** | Mon–Sun activity distribution with optional category stacking |
| | **Last 30 Days (`last_30_days`)** | Rolling 30-day bar pulse with active days, peak day, and weekly average |
| | **Activity Streak (`streak`)** | Current streak, longest streak, date ranges, and interactive 30-day pulse ribbon |
| **Categories & Ranks** | **Distribution (`distribution`)** | Adaptive Donut, Horizontal Bar, Vertical Bar, or Pill Cloud with Include/Exclude value filters and `+N more` directory modal |
| | **Treemap (`treemap`)** | Proportional area tiles weighted by count or any numeric/formula property |
| | **Ranking (`ranking`)** | Top/bottom records ranked with `#1–#3` accented badges (Donut, H-Bar, V-Bar, Pills) |
| | **Funnel (`funnel`)** | Ordered pipeline stages with left-accented framed steps |
| | **Cross-Tab Matrix (`crosstab`)** | 2D row × column heat matrix with automatic year bucketing for dates and 2-rule AND drilldown |
| **Numeric & KPIs** | **Histogram (`histogram`)** | Numeric bucket distribution or duration spans with P95 outlier trimming and median/P75/P90 summary |
| | **Score Distribution (`score_dist`)** | Auto-scaled score histogram (5, 10, 100, or custom scale) with average, mode, and top-tier stats |
| | **KPI Metric (`metric`)** | Hero metric card with 12-month sparkline, optional Goal & Pacing tracker, and Period-over-Period comparison |
| | **Formula (`formula`)** | Live expression KPI (`playtime / 60`, `if(...)`, `today()`, `len(...)`, `lookup(...)`) with sparkline |

- **Per-Widget 16M Accent Color:** Give any individual widget its own custom color from a full 2D HSL picker (`Edit Widget → Display & Layout → Widget accent color`) with live 60fps preview and 1-click reset to Studio default.
- **In-Widget Field Tabs:** Attach up to 4 alternate properties to any widget to flip perspectives in place without duplicating cards.
- **Reusable Templates & Sub-Tabs:** Save/apply dashboard layouts as templates, organize Space analytics into custom filterable sub-tabs, and optionally set a tab-level **Click opens** default (with per-widget override) to route clicks to Library or any linked Addon view.
- **Cross-Space Overview:** Toggle **Overview** in the Stats header to compare **Archive Mix**, **Cross-Space Activity**, **Unified Heatmap**, and **Pinned Widgets** across all your Spaces at once.

![Stats Analytics Dashboard](docs/media/stats.png)

<details>
<summary>More Stats Views: Cross-Space Overview & Widget Builder</summary>

![Cross-Space Stats Overview](docs/media/stats-overview.png)

![Categorized Widget Builder & Live Preview](docs/media/widget-builder.png)

</details>

---

### 4. Calendar (Grid · Agenda · List · Year)
A visual release & activity calendar inspired by editorial media calendars, with a collapsible mini-month sidebar, scroll-linked active-week/day focus, and **drag-and-drop rescheduling** (drag any card onto another day to update its YAML date).

- **4 Modes:** Full-width **Grid**, **Agenda**, **List**, and **Year** overview.
- **Dual Date Layer:** Optionally overlay a secondary date property (e.g. `releaseDate` alongside `endDate`).
- **Dimming Rules & Display Controls:** Fade or hide entries matching any property rule (e.g. already completed) and tune poster size/fit per Space.

<!-- Optional: Add a Calendar capture at docs/media/calendar.png and uncomment below -->
<!-- ![Calendar View](docs/media/calendar.png) -->

---

### 5. History (Diary Ledger & Poster Feed)
Chronological activity log for Spaces with start/end date tracking.

- **Ledger & Poster Layouts:** Switch between a dense Letterboxd-style ledger with custom metadata columns & normalized 5★ half-star ratings, or a visual day-grouped Poster Feed.
- **On This Day Strip:** Automatically surfaces past-year anniversaries for today's date in a collapsible memory strip right at the top of History.
- **In Progress Band:** Highlights active items (`startDate` present, `endDate` empty) with elapsed day counters.

![History Ledger & On This Day](docs/media/history-ledger.png)

<details>
<summary>Poster History Layout</summary>

![History Poster Feed & On This Day](docs/media/history-posters.png)

</details>

---

### 6. Notes & Shelves
- **Notes:** Opt-in reading feed & card grid that extracts note content from a chosen Markdown heading (e.g. `## Notes` or `## Review`), a frontmatter text property, or the full note body — with background chunked indexing and in-place editing from the Side Inspector.
- **Shelves (Taxonomy Explorer):** Browse any list/text/tag property across your Space as a dense index or visual cover-collage shelf cards with instant count thresholds and 1-click drilldown into Library.

![Notes Feed](docs/media/notes.png)

![Visual Shelves Explorer](docs/media/shelves.png)

---

### 7. Side Inspector & Profile
- **Side Inspector:** Slide-over editorial drawer for any record featuring a cover-mounted favorite toggle, half-star rating bar (auto-scaled to your Space's numeric scale), pinned external URL links, **Pinned Readouts** (formatted metric cards honoring your Space's duration/number display formats), **2 / 3 / 4-column** draggable **Quick Fields**, searchable property organizer, read-only `[[Wikilink]]` cross-Space navigation with back-stack + **Referenced By** backlinks, an optional bottom **Note** editor that safely preserves YAML frontmatter, and opt-in Addon slots (`body` sections & Hero corner badges).
- **Profile:** Personal archive hub with customizable banner/avatar/bio, 1–6 customizable Bento summary cards, pinned Favorites shelf, and embedded Stats widgets.

![Side Inspector](docs/media/inspector.png)

<details>
<summary>Space Configuration (Settings → Spaces)</summary>

![Settings — Spaces & Schema Roles](docs/media/settings.png)

</details>

---

## Navigation, Multi-Leaf & Shortcuts

- **Global Quick Switcher (`Ctrl/Cmd + K`):** Instantly jump to any Space, Saved Library View, or record across your entire Vault from anywhere inside Beacon.
- **Independent Multi-Leaf Tabs:** Open multiple Beacon tabs side by side in Obsidian — each tab preserves its own active Space, View, and Time Scope independently.
- **Obsidian Command Palette:** Bind custom hotkeys in Obsidian's native **Settings → Hotkeys** for `Open Dashboard`, `Open Library`, `Open Calendar`, `Open Stats`, `Open History`, `Open Shelves`, `Open Stats Overview`, `Open Settings`, `Pick Random Record`, `Jump to Today`, `Previous Period`, and `Next Period`.
- **Full JSON Backup & Space Cloning:** Export/import your entire Beacon configuration (all Spaces, themes, widgets, views, profiles, and layouts) or clone any Space setup in `Settings → Backup`.

---

## Addon Extension API & SDK (`v2`)

Beacon includes an opt-in **Extension API** so independent Obsidian companion plugins can extend any Space cleanly while keeping Beacon's core 100% domain-agnostic:

- **Zero-Touch Core & Central Management:** Enable/disable installed addons and link them to specific Spaces centrally in **Settings → Addons** (with native Obsidian `SecretComponent` styling and autocomplete suggesters).
- **Shared Addon Shell & Library Parity:** Addons mount under the top-bar **Addons** tab using Beacon's shared Archive Banner, sub-tab switcher, Top Bar utility actions, and **`api.ui.renderCollectionView`** (inheriting Saved Views, isolated `All views` + `This view` filters, Cards/Table layouts, Display sliders, Sort/Group/Properties, and Stats drilldown `Save as View` with zero duplicated UI).
- **Virtual Read-Only Record Fields (`registerRecordFields`):** Inject computed read-only fields into Beacon's `SpaceIndex` (never written to YAML) to unlock all 14 native Stats widgets and Library/Addon filtering & sorting automatically.
- **Stats Index Metrics & Side Inspector Slots:** Register custom KPI tiles in the Stats Index Strip (`registerIndexMetric`) and contextual blocks or compact Hero corner badges in the Side Inspector (`registerInspectorSection` with `slot: 'body' | 'hero'`).

Build your own Beacon addon using the developer guide and TypeScript definitions:
- [docs/ADDONS.md](docs/ADDONS.md) — Architecture, lifecycle, quick-start template, and best practices
- [docs/beacon-api.d.ts](docs/beacon-api.d.ts) — Complete TypeScript declarations for `BeaconPublicAPI` (`v2`)

---

## Installation (Manual / Local Testing)

1. Download or build the release artifacts: `main.js`, `styles.css`, and `manifest.json`.
2. Copy all three files into your Vault at:
   ```text
   <YourVault>/.obsidian/plugins/beacon-studio/
   ```
3. Restart Obsidian (or reload plugins) and enable **Beacon** under **Settings → Community Plugins**.
4. Open Beacon from the left ribbon icon or Command Palette (`Beacon: Open Dashboard`), then configure your first Space in **Settings → Spaces**.

---

## Development

```bash
# Install dependencies
npm install

# Run TypeScript type check
npx tsc --noEmit

# Run unit test suite (Vitest)
npx vitest run

# Build production bundle into dist/
npm run build
```

### Project Structure

```text
docs/
├── ADDONS.md        # Beacon Addon Extension API (v2) developer guide
└── beacon-api.d.ts  # Public TypeScript SDK declarations

src/
├── core/            # SpaceIndex, QueryEngine, FormulaEngine, ExtensionRegistry, ColorEngine, AmbientEngine
├── i18n/            # English & Turkish locales (100% key parity enforced by tests)
├── settings/        # Modular Settings tabs (Spaces, Profile, Appearance, Addons, Backup)
├── styles/          # 18 modular CSS files bundled into dist/styles.css
├── types/           # Strict TypeScript interfaces for Spaces, Views, Widgets & Settings
├── ui/              # Primitives, SideInspector, WidgetBuilderModal, QuickSwitcher, FilterEditor
├── views/           # HomeDashboard, Records/CollectionViewHost, Calendar, Stats/Overview, History, Notes, Shelves, Profile
└── widgets/         # 14 analytical widget renderers & shared WidgetCardChrome
```

---

## License

[MIT](LICENSE)
