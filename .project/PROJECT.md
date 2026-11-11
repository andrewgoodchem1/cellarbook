<!-- OWNER: Build (with the user) · READERS: every agent · READ THIS FIRST -->
# CellarBook

**One-liner:** Multi-site pub stock control that turns supplier paperwork into a stock ledger.

## Goal
Help pubs and bar groups keep delivery notes, credit notes and invoices together, match supplier lines to a product catalogue, and maintain an accurate stock position for each site.

## Target users
Pub groups, site managers, area managers, stock takers and bar supervisors.

## Status
- Stage: building
- Live URL: —
- Repo: —

## What exists today
<!-- Kept current by the Build agent after each build -->
Role-aware dashboard, document inbox with phone camera and PDF reading for delivery notes, credit notes and invoices, editable extraction review with missing-field warnings, draft saving and confirmed stock posting with an actor-and-time audit trail. Includes approval/dispute detail, a multi-site stock ledger, full and spot stock takes, quick order checks that compare counted stock against par and export suggested order lists, supplier and product catalogues with selectable draught keg and cask sizes, admin-managed site creation and deletion with related records kept in sync, site overview, team roster, role permissions, daily, weekly and monthly wastage records, line-cleaning records with next-due tracking, a dedicated cocktail-mixes catalogue category and downloadable CSV exports. Demo edits, pending reviews, wastage and line-cleaning records persist in browser local storage; document reading requires the owner-provided key, and shared team storage remains unconnected.

## Constraints / must-nots
Use the CellarBook hospitality palette and typography in DESIGN_SYSTEM.md. Invitation email delivery, authentication and shared server-side persistence are not connected; seeded business data remains a local demo. Keep the role switcher as the access-level demonstration and do not add a login screen unless asked.
