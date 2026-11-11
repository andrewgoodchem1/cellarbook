---
name: "CellarBook"
description: "Multi-site pub stock control that shares reconciled supplier paperwork, stock and site-level access across each team."
colors:
  background: "#faf7f2"
  foreground: "#252b26"
  card: "#fffdf9"
  card-foreground: "#252b26"
  popover: "#fffdf9"
  popover-foreground: "#252b26"
  primary: "#14352a"
  primary-foreground: "#fffdf9"
  secondary: "#eae7df"
  secondary-foreground: "#24372e"
  muted: "#f0ede6"
  muted-foreground: "#68716a"
  accent: "#f2ead7"
  accent-foreground: "#513c1d"
  destructive: "#a34235"
  border: "#e2ded4"
  input: "#d9d5ca"
  ring: "#547663"
  sidebar-ring: "#9bb4a2"
  sidebar-border: "#345346"
  sidebar-accent-foreground: "#fffdf9"
  sidebar-accent: "#234638"
  sidebar-primary-foreground: "#102a21"
  sidebar-primary: "#c08a2e"
typography:
  display:
    fontFamily: "\"Instrument Serif\", Georgia, serif"
  body:
    fontFamily: "Inter"
  mono:
    fontFamily: "ui-monospace, SFMono-Regular, \"SF Mono\", Menlo, Consolas, \"Liberation Mono\", monospace"
rounded:
  sm: "calc(var(--radius) * 0.6)"
  md: "calc(var(--radius) * 0.8)"
  lg: "0.625rem"
  xl: "calc(var(--radius) * 1.4)"
  2xl: "calc(var(--radius) * 1.8)"
  3xl: "calc(var(--radius) * 2.2)"
  4xl: "calc(var(--radius) * 2.6)"
---

<!-- Generated from .project/DESIGN_SYSTEM.md + app/globals.css by the engine. Tokens above are normative and mirror the CSS; edit the CSS and DESIGN_SYSTEM.md, not this file. -->

## Overview

CellarBook: a working pub stock ledger on warm paper, with a bottle-green rail, brass markers and neatly ruled records.

## Colors

| Token | Value |
| background | #FAF7F2 |
| surface | #FFFDF9 |
| text / muted | #252B26 / #68716A |
| border | #E2DED4 |
| primary | #14352A |
| accent | #C08A2E |
| success / warning / danger | #32694A / #805B18 / #A34235 |

Declared in `globals.css` as `--color-*` and mirrored in the frontmatter. Use the token, never a raw hex.

## Typography

- Headings: Instrument Serif
- Body: Inter

- Display: `"Instrument Serif", Georgia, serif`
- Body: `Inter`
- Mono: `ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`

## Layout

- Radius / shadow / spacing rhythm: 6–10px corners, hairline paper rules, restrained shadows and a 4px spacing rhythm.
- Shared components: shadcn buttons, inputs, selects, dialogs, tables, tabs, checkboxes, status badges and responsive ledger cards.

## Shapes

Radii: `sm` calc(var(--radius) * 0.6), `md` calc(var(--radius) * 0.8), `lg` 0.625rem, `xl` calc(var(--radius) * 1.4), `2xl` calc(var(--radius) * 1.8), `3xl` calc(var(--radius) * 2.2), `4xl` calc(var(--radius) * 2.6)

## Do's and Don'ts

- Voice: Plain, precise hospitality language. Keep stock actions explicit, label scanned figures as needing review, and describe shared team records and invitation emails plainly.

- Do load faces through Fontsource, not `next/font/google`.
- Don't introduce a colour or radius that isn't a token above.
- Don't use gradient text, or a purple/violet gradient as the brand signal.
- Don't use bounce or elastic easing; real objects decelerate smoothly.
