---
name: "MoraJaws — Exclusive Tactile Command Center"
description: "Premium 3D tactile enterprise operational command center with layered purple/lilac depth, refined glassmorphism, and unmistakable interactive KPI card states."
---

## Overview

MoraJaws — Exclusive Tactile Command Center is a refined enterprise operational dashboard design system built for telecommunications and field-operations teams (Superadmin, Dispatch, Leader, and Installer). It pairs tactile 3D surface extrusion, restrained glassmorphism, and soft lilac rim lighting with disciplined typographic hierarchy so operational KPI numbers dominate every viewport.

The aesthetic avoids flat generic SaaS templates, neon blobs, and decorative cyan/teal hues. Instead, depth is achieved through layered plum and lavender surfaces, crisp 1px inner highlights, and realistic soft shadows, while every clickable KPI card communicates affordance and selection clarity without guesswork.

## Colors

The color system strictly preserves MoraJaws' Purple and Lilac brand identity across Light and Dark modes, while reserving semantic status hues exclusively for operational states (Success, Warning, Danger, Information, Assigned, Closed).

- **Brand Identity:** Dark Purple (`#160D29`), Deep Purple (`#35105E`), Primary Purple (`#7135B5`), Strong Purple (`#58149C`), Lilac Accent (`#A380FE`), Soft Lilac (`#DAB9FF`), Soft Background (`#EEDBFF`).
- **Light Mode:** Airy lavender-tinted canvas (`#FDF7FF`) with crisp white floating cards (`#FFFFFF`), soft lavender containers (`#F7F4FB`), and deep plum ink (`#1F1638`).
- **Dark Mode:** Deep plum canvas (`#160D29`) with layered dark-purple cards (`#1E1335`), elevated surfaces (`#2C1E4B`), high-contrast off-white text (`#F5F1FC`), and soft lilac secondary text (`#CEC2E4`).
- **Semantic Status:** Green for Success/Completed, Amber for Warning/Pending, Maroon/Red for Danger/Overdue, Blue for Information/In-Progress, Brand Purple for Assigned, and Neutral Slate for Closed.

```yaml
colors:
  dark-purple: "#160D29"
  deep-purple: "#35105E"
  primary-purple: "#7135B5"
  strong-purple: "#58149C"
  lilac-accent: "#A380FE"
  soft-lilac: "#DAB9FF"
  soft-background: "#EEDBFF"
  status-success: "#15803D"
  status-success-bg: "#DCFCE7"
  status-success-dark: "#4ADE80"
  status-success-dark-bg: "#143524"
  status-warning: "#B45309"
  status-warning-bg: "#FEF3C7"
  status-warning-dark: "#FBBF24"
  status-warning-dark-bg: "#3A2711"
  status-danger: "#B91C1C"
  status-danger-bg: "#FEE2E2"
  status-danger-dark: "#F87171"
  status-danger-dark-bg: "#3E151B"
  status-info: "#1D4ED8"
  status-info-bg: "#DBEAFE"
  status-info-dark: "#60A5FA"
  status-info-dark-bg: "#17284E"
  status-assigned: "#7135B5"
  status-assigned-bg: "#EEDBFF"
  status-assigned-dark: "#DAB9FF"
  status-assigned-dark-bg: "#35105E"
  status-closed: "#475569"
  status-closed-bg: "#F1F5F9"
  status-closed-dark: "#CBD5E1"
  status-closed-dark-bg: "#242B3A"
  light:
    canvas: "#FDF7FF"
    on-canvas: "#1F1638"
    surface: "#FFFFFF"
    on-surface: "#1F1638"
    surface-soft: "#F7F4FB"
    on-surface-soft: "#1F1638"
    surface-selected: "#F5ECFF"
    on-surface-selected: "#35105E"
    text-secondary: "#5B4E73"
    border: "#E6D9F5"
    border-hover: "#A380FE"
    primary: "#7135B5"
    on-primary: "#FFFFFF"
    primary-strong: "#58149C"
    on-primary-strong: "#FFFFFF"
    accent-container: "#EEDBFF"
    on-accent-container: "#35105E"
  dark:
    canvas: "#160D29"
    on-canvas: "#F5F1FC"
    surface: "#1E1335"
    on-surface: "#F5F1FC"
    surface-soft: "#2C1E4B"
    on-surface-soft: "#F5F1FC"
    surface-selected: "#35105E"
    on-surface-selected: "#F5F1FC"
    text-secondary: "#CEC2E4"
    border: "#3B2860"
    border-hover: "#A380FE"
    primary: "#A380FE"
    on-primary: "#160D29"
    primary-strong: "#DAB9FF"
    on-primary-strong: "#160D29"
    accent-container: "#35105E"
    on-accent-container: "#EEDBFF"
```

## Typography

**Poppins** anchors KPI numbers, command headers, and section titles with geometric precision (`tabular-nums` for all metrics). **Lato** handles operational labels, descriptions, and table rows with generous x-height and calm legibility. **Red Hat Mono** formats Work Order IDs, contractor codes, and timestamps.

```yaml
typography:
  display-kpi:
    fontFamily: "Poppins"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 40px
    letterSpacing: -0.75px
  display-kpi-mobile:
    fontFamily: "Poppins"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Poppins"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Poppins"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.1px
  title-sm:
    fontFamily: "Poppins"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-md:
    fontFamily: "Lato"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Lato"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Lato"
    fontSize: 13px
    fontWeight: 700
    lineHeight: 18px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "Lato"
    fontSize: 11px
    fontWeight: 700
    lineHeight: 14px
    letterSpacing: 0.4px
  mono-sm:
    fontFamily: "Red Hat Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop dashboards use a 12-column fluid grid inside a comfortable max-width command container (`1360px`) with `24px` page margins and `20px`–`24px` section gaps. KPI groups are organized into clean 4-column or 3-column rows so no section feels overcrowded. Tablet collapses to 2-column KPI grids, and Android Mobile (`390px`) uses a 1-column or 2-column compact stack with `48px+` touch targets and zero horizontal overflow.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 20px
  gutter-xl: 24px
  section: 32px
  page-margin: 24px
```

## Elevation & Depth

Surfaces communicate hierarchy through tactile 3D extrusion and layered plum/lilac lighting rather than flat boxes:

- **Default KPI Card:** Elevated surface (`#FFFFFF` light / `#1E1335` dark) with a subtle top inner-highlight, soft tinted ambient shadow (`0 8px 24px -6px rgba(53, 16, 94, 0.08)` in light; `0 10px 28px -6px rgba(10, 4, 22, 0.55)` in dark), and a crisp bottom 3D tactile lip (`border-b-2`).
- **Hover State:** Lifts `-2px` on Y-axis with expanded lilac-tinted shadow and `#A380FE` border illumination.
- **Pressed State:** Compresses `+1px` downward with reduced shadow and tightened tactile lip for immediate physical feedback.
- **Selected State ("Dipilih"):** Crisp `2px` `#A380FE` (Lilac Accent) border, subtle tinted background (`#F5ECFF` light / `#35105E` dark), a check-circle badge + `"Dipilih"` pill in the upper-right corner so selection is unmistakable without hovering.
- **Focus State:** Distinct `3px` high-contrast keyboard focus ring (`ring-offset-2`) visually separate from the Selected state.
- **Glassmorphic Command Header:** Translucent frosted surface (`backdrop-blur-md`) with subtle lilac border hairline.

## Shapes

Generous, modern enterprise radii give cards a comfortable, tactile cushion. Outer KPI cards use `16px` (`lg`), nested icon containers and status pills use `10px` (`md`) or `full` pills, and command hero banners use `20px` (`xl`).

```yaml
rounded:
  sm: 6px
  DEFAULT: 10px
  md: 12px
  lg: 16px
  xl: 20px
  full: 9999px
```

## Motion & Micro-interaction

Interactive feedback is immediate and tactile: card hover and press transitions resolve in `150ms` with a crisp `cubic-bezier(0.2, 0, 0, 1)` curve, animating only `transform`, `opacity`, and `box-shadow`/`border-color`. Loading states preserve exact card dimensions with a restrained lilac pulse shimmer.

```yaml
motion:
  card-press:
    duration: 120ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  card-hover:
    duration: 180ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  state-fade:
    duration: 200ms
    delay: 0ms
    timingFunction: ease-out
```

## Voice & Content Strategy

- **Operational Terminology:** Retain exact MoraJaws operational terms (`Work Order`, `Field Report`, `Verification`, `Approval`, `Check-In`, `Dipilih`, `Assigned`, `Closed`).
- **Clarity & Restraint:** Every KPI card presents one primary numeric metric, a clear title, a concise supporting delta/context line, and a subtle directional cue—never duplicated across sections.
- **Numbers:** Always use `tabular-nums` for KPI counts, percentages, and timestamps.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
