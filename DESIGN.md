---
name: Ship
description: Every ship is a train on its repo's line, stopping at six stations from MR to live.
colors:
  line-blue: "#0057b8"
  line-green: "#2e9e5c"
  line-orange: "#e8782e"
  line-purple: "#8f45ad"
  line-crimson: "#c2175c"
  line-ochre: "#c99905"
  line-teal: "#0d8c8c"
  line-spare-indigo: "#4052b5"
  line-spare-umber: "#785447"
  line-spare-olive: "#6b8c24"
  line-blue-dark: "#5992d1"
  line-green-dark: "#77c095"
  line-orange-dark: "#f0a777"
  line-purple-dark: "#b686ca"
  line-crimson-dark: "#d76895"
  line-ochre-dark: "#dcbd5d"
  line-teal-dark: "#62b4b4"
  line-spare-indigo-dark: "#838ecf"
  line-spare-umber-dark: "#a79088"
  line-spare-olive-dark: "#9fb470"
  state-ready-green: "#34c759"
  state-running-orange: "#ff9500"
  state-stop-red: "#ff3b30"
  system-accent: "#007aff"
  station-face: "#ffffff"
  station-face-dark: "#1e1e1e"
  station-mark: "#ffffff"
typography:
  title:
    fontFamily: "SF Pro Text, -apple-system, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
  headline:
    fontFamily: "SF Pro Text, -apple-system, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 700
  body:
    fontFamily: "SF Pro Text, -apple-system, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
  body-strong:
    fontFamily: "SF Pro Text, -apple-system, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
  callout:
    fontFamily: "SF Pro Text, -apple-system, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
  subheadline:
    fontFamily: "SF Pro Text, -apple-system, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 400
    fontFeature: "tnum"
  caption:
    fontFamily: "SF Pro Text, -apple-system, system-ui, sans-serif"
    fontSize: "10px"
    fontWeight: 400
  time:
    fontFamily: "SF Pro Text, -apple-system, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    fontFeature: "tnum"
  log:
    fontFamily: "SF Mono, ui-monospace, Menlo, monospace"
    fontSize: "10px"
    fontWeight: 400
rounded:
  menu-row: "5px"
  row: "8px"
  full: "9999px"
spacing:
  hairline: "2px"
  xs: "6px"
  sm: "8px"
  md: "12px"
  popover: "14px"
  lg: "16px"
  xl: "18px"
  gutter: "20px"
components:
  run-row:
    rounded: "{rounded.row}"
    padding: "0 12px"
    height: "72px"
  station-passed:
    backgroundColor: "{colors.station-face}"
    rounded: "{rounded.full}"
    size: "13px"
  station-ahead:
    backgroundColor: "{colors.station-face}"
    rounded: "{rounded.full}"
    size: "11px"
  station-stopped:
    backgroundColor: "{colors.state-stop-red}"
    textColor: "{colors.station-mark}"
    rounded: "{rounded.full}"
    size: "18px"
  train:
    backgroundColor: "{colors.line-blue}"
    rounded: "{rounded.full}"
    size: "20px"
  train-compact:
    backgroundColor: "{colors.line-blue}"
    rounded: "{rounded.full}"
    size: "14px"
  line-dot-sidebar:
    backgroundColor: "{colors.line-blue}"
    rounded: "{rounded.full}"
    size: "10px"
  line-dot-table:
    backgroundColor: "{colors.line-blue}"
    rounded: "{rounded.full}"
    size: "8px"
  status-ready:
    textColor: "{colors.state-ready-green}"
    typography: "{typography.body-strong}"
  status-running:
    textColor: "{colors.state-running-orange}"
    typography: "{typography.body}"
  status-stop:
    textColor: "{colors.state-stop-red}"
    typography: "{typography.body-strong}"
  button-ship-mr:
    backgroundColor: "{colors.system-accent}"
    textColor: "{colors.station-mark}"
  menu-row:
    rounded: "{rounded.menu-row}"
    padding: "5px 8px"
---

# Design System: Ship

## Overview

**Creative North Star: "The Transit Line"**

Ship draws every merge request as a train on its repo's line. Six stations run left to right across each live run (MR, dev, dev CI, prd, prd CI, live); the run's position on that line is the whole status, so the window reads like a metro map rather than a CI dashboard. The status-pill table every CI tool ships is deliberately absent: state lives in the line, the station and the colour of plain text.

Everything around the lines is stock macOS. Grounds, sidebar, tables, toolbar, sheet, inspector and menu-bar popover are the system's own, in the system's own SF Pro text styles, so the app sits quietly next to an editor and the only saturated colour on screen belongs to a repo's line or to a state. Density is that of a Mail or Xcode window: one 72pt row per live run, a full-width native table of open MRs beneath, and an inspector that opens on selection.

Motion has one job: the train moves to its next station with a 0.25s ease-out, and under Reduce Motion it simply appears there.

**Key Characteristics:**
- One saturated colour per repo, used for its sidebar dot, its run line and its train.
- Six fixed stations per run; the current one carries the train, a stop is a red station with an xmark.
- System grounds, system text styles, system semantic colours for state.
- Tabular figures for every time and count.
- Native macOS structure: split view sidebar, tables, inspector, menu-bar popover.

## Colors

A neutral system ground carrying a set of saturated transit-line colours, plus the system's own green, orange and red for state.

### Primary
- **Line colours** (`line-*` tokens): each repo owns one, picked from a palette of ten (Blue, Green, Orange, Purple, Crimson, Ochre, Teal, Indigo, Umber, Olive) by a stable hash of the repo's name. The colour paints the repo's sidebar dot, card dot, inspector dot, the travelled stretch of its run line, the rings of passed stations and the train.
- **Dark-mode lift** (`line-*-dark` tokens): in dark appearance every line colour is blended 35% toward white so the line holds up on near-black. The pair is one dynamic colour; never pick the light or dark value by hand.

### Secondary
- **Ready Green** (`state-ready-green`, system green): MR status "Ready" and outcome "Live on prd", medium weight.
- **Running Orange** (`state-running-orange`, system orange): "Pipeline running", "Needs approval".
- **Stop Red** (`state-stop-red`, system red): the stopped station, stop reasons, "Conflict", "Open threads", "Needs rebase", error text.

These are the platform's dynamic semantic colours (they shift slightly in dark mode); the hex tokens are their light-appearance values.

### Neutral
- **Station Face** (`station-face` / `station-face-dark`, system text background): the fill inside every station ring, so stations read as holes punched in the line.
- **Track grey** (system secondary label at 35% opacity): the 2px track under all six stations.
- **Ahead ring grey** (system secondary label at 45% opacity): the ring of stations not yet reached.
- **System accent** (`system-accent`): the prominent "Ship MR…" button and selection tint (run row at 14%, menu row hover at 18%). It follows the user's accent setting.

### Named Rules
**The One Line, One Colour Rule.** A repo's colour appears only where that repo appears (dot, line, train) and is never reused for state, chrome or emphasis.

**The State Is The System's Rule.** Ready, running and stopped are always system green, orange and red in text or in the stop station, never a line colour and never a pill.

## Typography

**Body Font:** SF Pro (system font, via SwiftUI text styles)
**Label/Mono Font:** SF Mono, only for the inspector log

**Character:** Signage sans. One family at macOS text-style sizes; hierarchy comes from weight and the secondary label colour, not from size jumps.

### Hierarchy
- **Title** (semibold, 15pt `.title3`): the run title at the top of the inspector.
- **Headline** (bold, 13pt `.headline`): section headers ("Live runs", "Open MRs into dev", "Going to prd with it", "Log"), popover title.
- **Body** (regular 13pt; semibold for run titles, medium for the ETA/outcome): table cells, run titles, ride-along headings.
- **Callout** (12pt): run subtitles (repo · station, or stop reason in red), elapsed time, rider commits, notices.
- **Subheadline** (11pt, secondary): the count beside a section header.
- **Caption** (10pt): station labels under the line; the current station's label goes primary, the rest secondary.
- **Log** (SF Mono 10pt, secondary, selectable): last 14 log lines in the inspector.

### Named Rules
**The Tabular Time Rule.** Every time, duration, ETA, split and count uses `monospacedDigit()` so figures do not jitter as they tick.

**The Text Style Rule.** Use SwiftUI text styles (`.headline`, `.callout`, `.caption`) rather than fixed point sizes, so Dynamic Type and platform tuning carry through. The one fixed size is the 8pt heavy xmark inside a stop station.

## Layout

A three-column `NavigationSplitView` window (minimum 980 × 600pt, default 1280 × 800pt).

- **Sidebar** (200–230pt): section "Lines" with "All lines" and one row per repo (10px line dot, name, running count right-aligned in secondary tabular figures); section "Today" with "Shipped" and "Stopped" (stopped count right-aligned).
- **Live-runs block**: section header (20pt horizontal, 18pt top, 10pt bottom), then run rows 72pt tall with 2pt between them, inset 12pt; the block scrolls past five rows (max 380pt). Each row: a 260pt title column, the line diagram filling the middle, an 84pt right-aligned column for ETA/outcome over elapsed time, 16pt between columns. An empty block shows one secondary sentence telling the person how to start a ship.
- **MR table**: below a divider, header "Open MRs into dev" with its count, then a native `Table`: MR (iid in secondary tabular figures + title), Line (8px dot + repo), Author, Status (coloured text), and an 88pt Ship menu column. Right-click offers the same actions.
- **Inspector** (280–320–420pt): opens when a run is selected, 18pt padding, 18pt between groups: repo dot and name, title, outcome and start time, stop reason in red; action buttons (Stop, Open in GitLab, Show Log); a station/split-time grid (12pt columns, 7pt rows, times right-aligned); "Going to prd with it" commits; the log.
- **Menu-bar popover** (380pt wide, 14pt padding): headline and moving count, up to six runs each with a compact 20pt line diagram, then menu rows.

## Elevation & Depth

Flat. Depth is the system's own (window, sidebar material, sheet, popover). The single drawn shadow is the train's halo: a soft glow in the line colour at 55% opacity, 5pt radius, 1pt down, which makes the moving train the one lifted object on the map.

### Named Rules
**The Only The Train Glows Rule.** No other element carries a shadow; the halo marks motion and current position, nothing else.

## Shapes

Circles and straight lines, like a route map. Stations, trains and repo dots are perfect circles; the track is a 2px straight rule and the travelled stretch a 6px capsule over it. Containers use the platform's shapes, with gentle 8px corners on a selected run row and 5px on popover menu rows.

## Components

### Line Diagram (signature)
Six stations spaced evenly across the available width with 12pt insets.
- **Track:** 2px rule in track grey under every station.
- **Travelled line:** 6px capsule in the line colour from MR to the furthest reached station. On a stopped run it drops to 45% opacity so the red station leads.
- **Passed station:** 13px station-face circle ringed 3pt in the line colour.
- **Ahead station:** 11px station-face circle ringed 2pt in ahead-ring grey.
- **Stopped station:** 18px solid stop red with a white 8pt heavy SF Symbol `xmark`.
- **Train:** 20px solid line-colour circle (14px in the popover) with the halo, drawn over the current station only while the run is moving.
- **Motion:** the train and line animate on station change with `easeOut(duration: 0.25)`; with Reduce Motion enabled the animation is nil.
- **Finished runs:** finished (not moving, not stopped) diagrams recede with lowered opacity so live and stopped runs lead.
- Hidden from accessibility; the row carries a full spoken label instead.

### Run Row
Plain button, 72pt tall, 8px corners. Selected: system accent at 14% behind the row, `.isSelected` trait. Title semibold, subtitle callout (secondary, red when stopped, up to two lines), trailing ETA as "~N min" in medium tabular figures over elapsed time.

### Buttons
- **Primary:** "Ship MR…" in the toolbar, `.borderedProminent` system accent, ⌘N.
- **Secondary:** "Ship from Clipboard", title and icon, ⇧⌘V.
- **Ship menu (table):** borderless split menu; click ships to prd, the menu offers dev only and Open in GitLab; disabled on conflict with a help tooltip.
- **Inspector actions:** standard buttons; Stop uses the destructive role.

### Status Text
Plain text, no background: system green medium for good, orange regular for busy, red medium for bad, secondary for muted.

### Navigation
Native source-list sidebar with SF Symbols for "All lines", "Shipped", "Stopped" and line dots for repos; selection is the system's.

### Menu Row (popover)
Plain button, 5pt × 8pt padding, 5px corners, accent at 18% on hover, shortcut in secondary on the right.

## Do's and Don'ts

### Do:
- **Do** take every repo colour from `Lines.color(repo)` so the 35% dark-mode lift and the spare-colour hash stay consistent.
- **Do** show state as position on the line plus system green, orange or red text.
- **Do** use `monospacedDigit()` for every time, ETA, split and count.
- **Do** animate the train only with `easeOut(duration: 0.25)` and drop the animation under Reduce Motion.
- **Do** use native macOS containers (split view, Table, inspector, sheet, popover) and SwiftUI text styles.

### Don't:
- **Don't** use status pills or badges; the world exists to replace them.
- **Don't** use a line colour to mean a state, or a state colour as a repo's line.
- **Don't** draw shadows other than the train's halo.
- **Don't** add stations or reorder them; the six stations are fixed.
