<!-- OWNER: Build (with the user) · READERS: every agent · READ THIS FIRST -->
# CellarBook

**One-liner:** Multi-site pub stock control that shares reconciled supplier paperwork, stock and site-level access across each team.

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
Group Admins can edit supplier pub assignments and share suppliers across selected pubs. The supplier and product catalogues can be filtered by pub, with product visibility following its supplier’s assignments.
The product catalogue includes bottled beer, cider, and alcopops. Packaged products store container volume and containers per case separately, while legacy pack descriptions remain readable and importable. Optional flavour variants are tracked as separate stock items and remain distinct in product matching, counts, transfers, and reports. Group Admins can copy a catalogue item into a new product with its supplier, container details, par levels, and cost prefilled; each copy starts with zero stock. Saved cocktail premix recipes also appear as linked house-made catalogue items for wastage recording, while batch and serving stock remains managed in the recipe view. Group Admins can paste product names or spreadsheet rows, review parsed details and duplicate items, and add valid products in one batch.
Role-aware dashboard, document inbox with phone camera and PDF reading for delivery notes, credit notes and invoices, editable extraction review with live reconciliation, unsaved-draft protection, multi-file queue, product matching and confirmed stock posting with an actor-and-time audit trail. Includes approval/dispute detail, a multi-site stock ledger, full and spot stock takes, quick order checks that compare counted stock against par and export suggested order lists, supplier and product catalogues with selectable draught keg and cask sizes, admin-managed site creation and deletion with related records kept in sync, site overview, team roster, role permissions, daily, weekly and monthly wastage records with an eight-week entry trend, line-cleaning records with next-due tracking, a dedicated cocktail-mixes catalogue category, and gross-profit, stock-variance and delivery/pricing reports with weekly product sales history and itemised Square CSV import. Group Admins can delete saved cocktail recipes; their linked mix leaves active choices while past wastage records remain available. Staff sign in with individual email/password accounts or optional Google sign-in, create a pub group, invite teammates by email, and assign roles and pubs. Shared records, document photos and staff access are stored for the group with server-side role/site checks and revision conflict detection. Legacy browser records can be imported during first-time setup. Supplier paperwork scanning requires the owner’s OpenAI key; live Square account sync remains unconnected.

Per-site stock setup now records each pub’s draught range and the pints drawn off per line clean (3 pints by default). Cleaning entries save ml and pint equivalents; draught and spirits wastage is entered in ml and shown as pints or 700 ml bottle fractions, with catalogue-cost estimates derived from pack volume where available. These settings and records persist in the pub group’s shared stock book.

The document inbox supports selecting suppliers and a date range, then exports matching paperwork, stocktakes, site transfers, wastage entries, and line-cleaning records in one combined PDF with retained document photos. The wastage view combines matching stock-item totals by pub in the monthly register and in dedicated filtered PDF/CSV reports, with expandable register details, exported source-entry details, and estimated values where the role permits it. New wastage entries no longer require a reason; existing reason notes remain intact. Per-site pints drawn off per line clean are shown alongside calculated millilitres. Group Admins, Area Managers, and Site Managers can record stock transfers between pubs; both balances, the movement ledger, and stock variance reports update together. Existing documents created before photo retention include their saved details but cannot include their original scans. Cocktail recipes now save premix ingredients and batch yield, per-drink measures and mixer ingredients, prepared batches, and serving records; each pub’s stock is reduced as batches and serves are recorded. Line-cleaning reports can be filtered by pub and date range and downloaded as CSV or PDF.

Spirit, wine, and packaged soft-drink products can be counted by each bottle/container or by cases of 6, 12, 15, or 24, with container volume retained for cocktail stock deductions. Stocktakes accept full cases plus loose containers for both case-counted and bottle-counted products, then save totals in each product’s existing stock unit.

Group Admins can customize each non-admin role’s action permissions in Settings. Bar Supervisors cannot view the team directory by default; team viewing and team management are separate permissions. Pub managers can be assigned from the active staff roster on existing and newly created pub profiles; removing a staff member clears their manager assignment. Permissions are checked against signed-in staff accounts; there is no role-preview switcher. Suppliers can be removed from active choices and restored later without losing historical paperwork or report references; at least one active supplier must remain.

## Constraints / must-nots
Use the CellarBook hospitality palette and typography in DESIGN_SYSTEM.md. Sign-in, invitation emails and shared group records are connected; new groups start empty, and legacy browser records can be imported during setup. Supplier scanning needs the owner-provided OpenAI key, while live Square account sync remains unconnected.
Per-site stock setup now records each pub’s draught range and the pints drawn off per line clean (3 pints by default). Cleaning entries save ml and pint equivalents; draught and spirits wastage is entered in ml and shown as pints or 700 ml bottle fractions, with catalogue-cost estimates derived from pack volume where available. These settings and records persist in the pub group’s shared stock book.
Soft-drink products can be counted by case, while post-mix stock can be counted by litre; these units carry through stock takes and catalogue exports. Post-mix products can store syrup-to-water ratios, and recipe yields, drink-cost estimates, and concentrate usage reflect the diluted volume. Packaged products can be counted as full cases plus loose containers and saved in their existing case or individual-container stock unit.

Group Admins can remove staff from the roster with confirmation. Historical stock counts and document activity retain the names recorded when those actions occurred, and at least one Group Admin must remain.

Product par levels can now be overridden per pub. Catalogue stock indicators, stock-take reorder suggestions, order-list exports and group ledger totals use the selected sites’ effective par targets; blank site overrides continue to use the product’s default par.

Products can be retired from active choices and restored later. Retiring a product keeps its saved details and historical counts, paperwork, transfers, wastage and reports intact, while excluding it from new counts, wastage entries, draught setup, paperwork matching and transfers.

Daily wastage can be logged for several products in one entry with shared pub, date, reason, staff name and notes; each item remains a separate record in trends and filtered exports. Stock variance reports identify the pub for each product row, use period-weighted catalogue costs, and include pub names in CSV exports. Team navigation follows the role’s directory permission.

Group Admins can add suppliers and build the product catalogue from an empty group. Supplier and product catalogue controls match the server’s Group Admin permissions. Staff invitations remain available for seven days if email delivery fails, with a shareable invite link and exact invited-email matching; confirmation screens offer a resend path without claiming delivery. Invitees who sign in return to invitation acceptance before first-time group setup.

Account & help now summarizes each team’s accessible pubs, active teammates, approved documents, completed stocktakes and wastage entries, with practical workflow guides and troubleshooting. A feedback button opens a pre-addressed email draft when the public feedback inbox is configured. The private owner view summarizes all saved pub groups and their activity; access becomes available when the configured owner email is supplied. Subscription controls remain inactive because payments were skipped.
