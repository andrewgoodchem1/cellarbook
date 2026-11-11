<!-- Generated from .project/PROJECT.md by the engine — do not run `impeccable init`, which would interview a user who isn't here. Edit .project/PROJECT.md; this file is regenerated from it. -->
# CellarBook

**Platform:** Responsive web — Next.js, React, Tailwind. shadcn/ui and lucide are installed and available; the direction decides whether they fit or whether this surface needs its own vocabulary.
**Task mode:** Operate (pass as `--mode operate` to any script)

## What this is

Multi-site pub stock control that reconciles supplier paperwork, sales and stock variance for each site.

## What it enables

Help pubs and bar groups keep delivery notes, credit notes and invoices together, match supplier lines to a product catalogue, and maintain an accurate stock position for each site.

## Primary user

Pub groups, site managers, area managers, stock takers and bar supervisors.

## What exists today

Role-aware dashboard, document inbox with phone camera and PDF reading for delivery notes, credit notes and invoices, editable extraction review with live reconciliation, unsaved-draft protection, multi-file queue, product matching and confirmed stock posting with an actor-and-time audit trail. Includes approval/dispute detail, a multi-site stock ledger, full and spot stock takes, quick order checks that compare counted stock against par and export suggested order lists, supplier and product catalogues with selectable draught keg and cask sizes, admin-managed site creation and deletion with related records kept in sync, site overview, team roster, role permissions, daily, weekly and monthly wastage records with an eight-week entry trend, line-cleaning records with next-due tracking, a dedicated cocktail-mixes catalogue category, and gross-profit, stock-variance and delivery/pricing reports with weekly product sales history and itemised Square CSV import. Demo edits, sales, pending reviews, wastage and line-cleaning records persist in browser local storage; document reading requires the owner-provided key, live Square account sync and shared team storage remain unconnected. Per-site stock setup now records each pub’s draught range and the pints drawn off per line clean (3 pints by default). Cleaning entries save ml and pint equivalents; draught and spirits wastage is entered in ml and shown as pints or 700 ml bottle fractions, with catalogue-cost estimates derived from pack volume where available. These settings and records persist with the browser demo and clear on reset. The document inbox supports selecting suppliers and a date range, then exports matching paperwork, stocktakes, site transfers, wastage entries, and line-cleaning records in one combined PDF with retained document photos. The wastage view also exports a dedicated filtered PDF or CSV by date range and permitted pub, with quantities, reasons, staff names, notes, and estimated value where the role permits it. Per-site pints drawn off per line clean are shown alongside calculated millilitres. Group Admins, Area Managers, and Site Managers can record stock transfers between pubs; both balances, the movement ledger, and stock variance reports update together. Existing documents created before photo retention include their saved details but cannot include their original scans. Group Admins can customize each non-admin role’s action permissions in Settings. Bar Supervisors cannot view the team directory by default; team viewing and team management are separate permissions. Permission choices persist in browser demo storage, and the top-bar role selector remains a preview rather than signed-in identity or account-level access control.

## Brand commitments & durable constraints

Use the CellarBook hospitality palette and typography in DESIGN_SYSTEM.md. Invitation email delivery, authentication and shared server-side persistence are not connected; seeded business data remains a local demo. Keep the role switcher as the access-level demonstration and do not add a login screen unless asked. Per-site stock setup now records each pub’s draught range and the pints drawn off per line clean (3 pints by default). Cleaning entries save ml and pint equivalents; draught and spirits wastage is entered in ml and shown as pints or 700 ml bottle fractions, with catalogue-cost estimates derived from pack volume where available. These settings and records persist with the browser demo and clear on reset. Soft-drink products can be counted by case, while post-mix stock can be counted by litre; these units carry through stock takes and catalogue exports. Group Admins can remove staff from the roster with confirmation. Historical stock counts and document activity retain the names recorded when those actions occurred, and at least one Group Admin must remain. Product par levels can now be overridden per pub. Catalogue stock indicators, stock-take reorder suggestions, order-list exports and group ledger totals use the selected sites’ effective par targets; blank site overrides continue to use the product’s default par.

- **This project already HAS a committed visual world — do NOT offer a design picker.** `.project/DESIGN_SYSTEM.md` records a direction someone decided on, and the code, tokens and components are built around it. Read it, inherit it, and make the requested change inside it. Dealing six alternative worlds here offers to throw away a working design system nobody asked you to replace.
- **Tailoring is not redesigning.** "Make it about my business", new copy, a different logo, swapped imagery, a brand colour — all of that lands INSIDE the committed world. Change what was asked for and leave the direction alone.
- **The one exception is an explicit, whole-app redesign** — the user asking for a different look outright, not merely a change that happens to be large. Then the direction is open again and the picker applies. When they name the new direction themselves, that is the decision: pin it and build, still without a picker.
- Never run `impeccable serve-question`, with any flag (`--schema` included). It is disabled in this sandbox and always fails. Ask only through the design-picker command, and only when the instructions above say the user is choosing.
- Design tooling is one launcher, `scripts/impeccable <verb>` in the skill folder (`build-phase status`, `concept-seed`, and so on). The `node …/scripts/*.mjs` files from older versions do not exist here; never run one.
- The user's own words always outrank the roll. A direction, palette, face or reference they named is pinned; the roll only decides what they left open.
- Two review rounds is the budget, then ship and report open items honestly under the reviewer's own verdict — never announce a table with open findings as a pass.
- Web fonts load through Fontsource, never `next/font/google` — this sandbox has no Google egress, so the fetch hangs at compile and the preview renders blank.
- No AI-builder badge, watermark, or attribution anywhere in the product.
- Decisions recorded in `.project/` (ledger, DESIGN_SYSTEM.md) are commitments; contradict one only when the user asks.

## Positioning

Multi-site pub stock control that reconciles supplier paperwork, sales and stock variance for each site.

## Operating Context

Responsive web, built unattended in one pass. Task mode: Operate.

## Evidence on Hand

Role-aware dashboard, document inbox with phone camera and PDF reading for delivery notes, credit notes and invoices, editable extraction review with live reconciliation, unsaved-draft protection, multi-file queue, product matching and confirmed stock posting with an actor-and-time audit trail. Includes approval/dispute detail, a multi-site stock ledger, full and spot stock takes, quick order checks that compare counted stock against par and export suggested order lists, supplier and product catalogues with selectable draught keg and cask sizes, admin-managed site creation and deletion with related records kept in sync, site overview, team roster, role permissions, daily, weekly and monthly wastage records with an eight-week entry trend, line-cleaning records with next-due tracking, a dedicated cocktail-mixes catalogue category, and gross-profit, stock-variance and delivery/pricing reports with weekly product sales history and itemised Square CSV import. Demo edits, sales, pending reviews, wastage and line-cleaning records persist in browser local storage; document reading requires the owner-provided key, live Square account sync and shared team storage remain unconnected. Per-site stock setup now records each pub’s draught range and the pints drawn off per line clean (3 pints by default). Cleaning entries save ml and pint equivalents; draught and spirits wastage is entered in ml and shown as pints or 700 ml bottle fractions, with catalogue-cost estimates derived from pack volume where available. These settings and records persist with the browser demo and clear on reset. The document inbox supports selecting suppliers and a date range, then exports matching paperwork, stocktakes, site transfers, wastage entries, and line-cleaning records in one combined PDF with retained document photos. The wastage view also exports a dedicated filtered PDF or CSV by date range and permitted pub, with quantities, reasons, staff names, notes, and estimated value where the role permits it. Per-site pints drawn off per line clean are shown alongside calculated millilitres. Group Admins, Area Managers, and Site Managers can record stock transfers between pubs; both balances, the movement ledger, and stock variance reports update together. Existing documents created before photo retention include their saved details but cannot include their original scans. Group Admins can customize each non-admin role’s action permissions in Settings. Bar Supervisors cannot view the team directory by default; team viewing and team management are separate permissions. Permission choices persist in browser demo storage, and the top-bar role selector remains a preview rather than signed-in identity or account-level access control.

## Product Principles

- Clarity of the task beats decoration; the interface earns attention only where the product does.
- Say what is true: no invented prices, customers, benchmarks or capabilities the product does not have.
