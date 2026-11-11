---
name: "workspace"
description: "Build a complete, functional multi-site web app called **CellarBook** — stock control for pubs and bars, sold to pub groups as SaaS. **Purpose:** pub operators upload delivery notes, credit notes and supplier invoices in one inbox; the app extracts line items, matches them to a product catalogue, and posts stock movements into a per-site ledger a stock taker works from. Multiple pub sites, multiple suppliers, role-based access from group admin down to bar supervisor. **Look:** professional hospitality back-office. Warm paper background #FAF7F2, deep forest green #14352A primary, brass accent #C08A2E, charcoal text. Editorial serif headings (Instrument Serif), Inter body, tabular numerals for money/quantities. Left sidebar with site switcher; top bar with global search, notifications and a **\"Demo as:\" role switcher** that genuinely changes what each role can see and do. Desktop-first, fully responsive to 390px (sidebar → drawer, tables → stacked cards). **Sites:** The Copper Kettle Group — The Copper Kettle (Leeds), The Old Ship (York), The Crown & Anchor (Harrogate). Plus a Group view that aggregates. **Roles (enforced in UI, with a permission matrix in Settings and tooltips on locked nav):** Group Admin (everything) · Area Manager (assigned sites, view/approve, no user management) · Site Manager (own site, upload/edit/approve/report) · Stock Taker (assigned sites, verify documents and run stock takes, no approvals) · Bar Supervisor (own site, upload delivery notes only, no approvals, prices and totals hidden — quantities only). **Pages:** 1. **Dashboard** — KPI cards (documents to process, awaiting approval, deliveries this week, value received, open credit notes, stock value on hand), a \"Needs attention\" list (unmatched lines, price variances over threshold, unreconciled credit notes), activity feed, 6-week supplier spend bar chart. 2. **Document Inbox** — delivery notes, credit notes and invoices in one table: date, type badge, supplier, doc number, site, lines, total, status (Uploaded / Scanning / Needs review / Approved / Disputed), uploaded by. Filters for site, supplier, type, status, date range; search; bulk approve; tabs All / Delivery notes / Credit notes / Invoices / Needs review. 3. **Upload & Scan** — modal with drag-and-drop, file picker and \"Take photo\" (images and PDFs, multiple). Supplier and site selectors. Each file shows a scanning progress state then resolves into an editable **extraction review**: header fields (supplier, doc number, date, delivery date, account number, subtotal, VAT, total) and line items (product, pack/size, qty, unit cost, line total, \"matched to\" product dropdown flagging unmatched lines in amber), add/remove lines, mark a line as credit, save draft or approve. No OCR is connected, so label the scan clearly as \"Demo extraction — connect a document AI service to go live\" (info tooltip); vary extracted content per supplier (draught for the brewery, spirits/wine for the wholesaler, soft drinks and snacks for cash-and-carry, dairy for the dairy). Approving a delivery increases stock; a credit note decreases stock value; show the stock impact on confirm. Also offer \"Enter manually\". 4. **Document detail** — metadata, line items with match status, price-vs-last-price variance (green/red), totals reconciliation check, status timeline/audit trail, comments, actions Edit / Approve / Dispute / Download CSV / Delete (admin). 5. **Stock Ledger** — per site and product: opening, deliveries in, credits out, transfers, theoretical usage, closing, value; grouped by category (Draught, Spirits, Wine, Soft Drinks, Food, Consumables); clicking a product opens a drawer of every movement linking to its source document. 6. **Stock Take** — create a count (date, taken by, full or spot); count sheet by category with expected quantity prefilled, live variance and value impact; save in progress, complete, variance report; CSV export. 7. **Suppliers** — account number, categories, sites, documents and spend this quarter, last delivery, price-change alert; detail view with document history and last three prices per product. 8. **Products** — name, category, pack size, unit, par level, current cost, supplier, stock on hand per site; filters; add/edit modal. 9. **Sites** — cards per pub with address, manager, staff count, suppliers, documents this month, stock value. 10. **Users** — name, email, role, assigned sites, last active, status; invite modal; inline role editing for admins; locked state for others. 11. **Settings** — Organisation, Roles & permissions matrix, Document scan (\"Not connected — demo extraction active\"), Approvals (variance threshold), Exports, Reset demo data. **Seed data:** suppliers Greene King, Carlsberg Britvic, Matthew Clark, Booker, Brakes, Payne's Dairies. Products incl. Birra Moretti 30L keg, Guinness Draught 11g, Timothy Taylor Landlord 9g, Aspall Cyder 30L, Coca-Cola 24x330ml, Fever-Tree Tonic 24x200ml, Smirnoff Vodka 70cl x6, Hendrick's Gin 70cl, Campo Viejo Rioja 75cl x6, House White 75cl, crisps 48x25g, milk 12x1L plus several food lines. 18–25 documents across the three sites over six weeks in mixed statuses, with two containing an unmatched line and a price variance. 12 users across roles and sites. One completed stock take with realistic variances. A ledger with plausible on-hand quantities. **Quality bar:** everything interactive and coherent — approving a document visibly changes ledger, KPIs and statuses; counts reconcile. Persist to localStorage. Real downloadable CSV exports. Designed empty, loading and permission-denied states. £ with 2dp, dd/mm/yyyy dates, accessible contrast, keyboard-navigable modals. No placeholder copy. No login screen — the role switcher demonstrates access levels."
typography:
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

**No visual direction has been committed for workspace yet.** The project is still on the starter's placeholder palette — shadcn's default neutral, every colour zero-chroma — so it is deliberately NOT listed above as a token set to respect. Treat this project as greenfield: decide the world, then write the palette into `globals.css`, and this file will state it from the next turn onward.

## Colors

| Token | Value |

## Typography

- Headings:
- Body:

- Mono: `ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`

## Layout

- Radius / shadow / spacing rhythm:
- Shared components:

## Shapes

Radii: `sm` calc(var(--radius) * 0.6), `md` calc(var(--radius) * 0.8), `lg` 0.625rem, `xl` calc(var(--radius) * 1.4), `2xl` calc(var(--radius) * 1.8), `3xl` calc(var(--radius) * 2.2), `4xl` calc(var(--radius) * 2.6)

## Do's and Don'ts

- Do load faces through Fontsource, not `next/font/google`.
- Do write the direction's palette into `globals.css` as the token block; keep the token NAMES, replace the values.
- Don't use gradient text, or a purple/violet gradient as the brand signal.
- Don't use bounce or elastic easing; real objects decelerate smoothly.
