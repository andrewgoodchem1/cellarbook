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
Order suggestions round up to whole stock units for every product category (including CSV), without rounding the stock itself. New stocktakes include separate Cellar and Bar counts; more named locations can be added. Location inputs sum into the existing pub-wide quantities used by variance, order checks, comparisons and ledger reconciliation on completion. Subsequent sheets at that pub reuse only location names, never prior quantities. Existing sheets are untouched; explicitly adding a location to an unfinished legacy sheet preserves its old combined quantity once as Previously counted. Location breakdowns appear in count CSV and report/blank PDFs. This is stocktake-area counting, not a perpetual per-location movement ledger; transfers remain pub-wide. Organisation-bound saves, staff approvals and existing history are retained. No SQL migration or automatic stock rewrite.
New Full/Spot/Order-check stocktakes start with zero/blank count inputs instead of copying ledger stock; expected stock snapshots remain separate for expected-versus-counted variance. Previously saved sheets are untouched. A read-only between-stocktakes comparison defaults to the most recent earlier completed sheet at the same pub (saved list order for same-day ties), supports choosing an earlier completed baseline and CSV download, and compares each product/size ID independently. Missing lines are Not on sheet/Not comparable rather than zero. In-progress comparisons are labelled provisional, and count-to-count change is not presented as unexplained loss or movement-adjusted variance.
Stocktake draught items now appear once per name/supplier/type with a size selector; each saved size ID retains its own count. Recognised keg/cask volumes support full containers plus total UK gallons in part-used containers (1 UK gallon = 4.54609L), stored as equivalents of that size for unchanged stock/cost calculations. Unknown packs retain original unit entry rather than guessing. Count PDFs/CSV include full-container and UK-gallon breakdowns. Group Admins can confirm deletion of unfinished/completed sheets with provider/pub and server-side role checks; deletion removes count history only, never reverses stock. No historical quantity migration.
Products and Stock Ledger now show category sections on desktop/mobile, splitting Draught beer, Draught cider and Cask ale. Product size groups remain inside their category and existing filters/permissions/balances are unchanged. Combined stock/pricing PDFs repeat category headings per pub and on continuation pages; product and ledger CSV ordering follows category sections. Stocktake supplier-then-category layout is retained.
Stocktake screens, count-report PDFs and blank-count PDFs group saved lines by supplier then category, with numeric pack ordering within each product name and explicit draught size labels. PDF continuation pages repeat supplier/category headings. Existing counts retain original product IDs, quantities and expected values; retired supplier/product lines remain. Count CSV includes supplier and pack and follows the same ordering. No balance changes or automatic additions of new sizes to old sheets.
Products offers one combined Stock & prices PDF for roles with View supplier prices. It follows catalogue search/category/supplier and selected allowed-pub filters, shows each size separately with pack/unit, supplier, per-pub stock/par and current supplier unit cost (not selling price). Each pub has a paginated section with repeated headings; recipes and retired items are excluded. No stock or price changes on export. Existing combined CSV remains.
Draught catalogue sizes now display beneath one product name per supplier/type/flavour and stock unit. Add size creates an independently priced stock ID with zero opening/on-hand balances and its own par; existing size IDs/history stay unchanged. Delivery matching uses a supplied pack to choose a size, leaving absent/unknown or ambiguous sizes unmatched. Stock takes offer the selected sheet as a paginated PDF report or blank handwritten count sheet (pack/unit per row, repeated headings, no prices); CSV remains available. No production data migration.
Delivery-note, credit-note and invoice intake matches and offers catalogue products only from the selected supplier. An explicit supplier selection is kept over scanned supplier text, with a mismatch warning. Changing supplier in review or document editing clears incompatible product links while keeping descriptions, quantities and amounts; unposted review drafts also flag legacy cross-supplier matches. Posted records are not migrated.
Shared select dropdowns include a typed search field filtering supplied labels only, with case/accent-insensitive token matching, query reset on open/close and no-result hint. Grouped product options filter too; selected labels retained via existing registry. Search Enter cannot submit forms; Arrow keys move from search into results; Escape/Tab retain base behavior. No source options/permissions changed.
Draught products support optional Draught beer/Draught cider/Cask ale type, editable in product form and grouped in draught setup, stock sheets and product pickers. Main category stays Draught; no stock-unit/balance conversion. Untagged cask packs display as Cask ale, other untagged draught as beer; no name-based cider guessing. Tag existing cider explicitly.
Draught setup new selections use only active non-recipe draught products from active suppliers assigned to the target pub. Picker/provider/server share eligibility; staff pub/Edit checks retained, duplicate/nonpositive lines rejected. Prior ineligible setup lines appear separately for review/removal and can stay unchanged, avoiding silent deletion. No historical setup or stock correction.
Theme refinement warms the amber navigation/actions to deeper orange #E88916 with #D9780B hover, black writing, peach-amber highlights and light cream background. Contrast tested; colour-only, no data or permission changes.
Amber/black theme uses pale-amber workspace backgrounds, amber sidebar/action buttons and black main text, with dark amber links/focus and contrasting status colours. Shared tokens and action-button styles updated; legacy dark class uses matching readable amber surfaces. No business logic/data changes.
New full/spot/order stocktakes are scoped to non-retired ordinary products from active suppliers assigned to the selected pub. Server rejects foreign-supplier lines and changing existing sheet pub/product IDs; existing sheet histories retain original lines after supplier changes. No saved stock/count migration.
Spirit bottle equivalents in wastage labels/reports now use two-decimal bottles rather than fractions (25ml of 700ml = 0.04 bottles). Uses saved container ml or inferred pack volume, with legacy 700ml fallback. Record quantities/costs unchanged; report/PDF/CSV labels share the formatter.
In-progress stocktake quantity, full-case and loose-container inputs display zero values as blank. Clearing a field still saves numeric zero; non-zero entries and completed reports retain their values. No stored quantities, expected stock or counting calculations changed.
New post-mix wastage is ml of finished drink after dilution, uses a required saved positive water:syrup ratio for cost, and records the ratio with a distinct ml poured unit. Earlier ml syrup records are not reinterpreted. Example 1:5 syrup:water: 600ml poured uses 100ml syrup. Record-only current-main wastage remains unchanged.
Draught wastage supports ml or fractional UK pints (568.26125ml), normalising new pint entries to ml for unchanged costing/report records. Unit changes clear quantity; historical ml/stock and existing cleaning conversion stay unchanged. Current-main wastage remains record-only.
Packaged soft-drink wastage has explicit each/container or ml selection; post-mix litres use ml of syrup. Records keep selected units and cost estimates convert using saved case size/container volume. Legacy case records remain unchanged; this change does not add stock deduction to the current record-only wastage path.
New spirit forms and bulk defaults count each bottle, with ml required and no case-size validation. Other individually counted drinks also skip case size; case products accept any positive whole-number pack size. Legacy spirit case edits retain their stock unit; copies reset cost/par and use each, requiring review. No existing balance conversion.
Numeric text in workspace components uses a shared two-decimal fractional display formatter (whole counts stay whole); number input values and saved calculations remain untouched. Existing organisation role overrides are read dynamically for new members and pub assignments, not copied/reset per staff account. Settings clarifies that new sites still need explicit staff assignment.
Manage products is restored as an explicit role permission on current main. Site Managers default to it when Edit is enabled unless overridden; View prices is also required. Assigned active supplier access is enforced in UI/provider/server; managers cannot retire/restore or add non-zero opening stock and other-pub balances are preserved. Stock scope and shared-catalogue edits are explained in role settings. No production permission values changed.
Supplier scanning on current main parses completed Responses API output message text instead of the SDK-only output_text convenience field. Single-file and combined multi-page scans send explicit pub/group IDs and enforce authenticated membership/upload permissions before API calls; 60s timeout and store:false are set. Product-save conflict recovery remains in the same targeted PR; storage/mobile scanning unchanged. Live extraction still needs a real signed-in document test.
Workspace saves preserve unsaved edits and show Saving/Saved/Retry. Revision conflicts return only the authenticated membership snapshot; independent record changes merge and retry, same-field conflicts stop without reload/overwrite. In-flight local edits are retained and roster-only changes do not rewrite the workspace. Save requests are bound to the rendered group ID. This targeted patch is based on current main and preserves mobile document scanning.
<!-- Kept current by the Build agent after each build -->
Group Admins can edit supplier pub assignments and share suppliers across selected pubs. The supplier and product catalogues can be filtered by pub, with product visibility following its supplier’s assignments.
The product catalogue includes bottled beer, cider, and alcopops. Packaged products store container volume and containers per case separately, while legacy pack descriptions remain readable and importable. Optional flavour variants are tracked as separate stock items and remain distinct in product matching, counts, transfers, and reports. Group Admins can copy a catalogue item into a new product with its supplier, container details, par levels, and cost prefilled; each copy starts with zero stock. Saved cocktail premix recipes also appear as linked house-made catalogue items for wastage recording, while batch and serving stock remains managed in the recipe view. Group Admins can paste product names or spreadsheet rows, review parsed details and duplicate items, and add valid products in one batch.
Role-aware dashboard, document inbox with phone camera and PDF reading for delivery notes, credit notes and invoices, editable extraction review with live reconciliation, unsaved-draft protection, multi-file queue, product matching and confirmed stock posting with an actor-and-time audit trail. Includes approval/dispute detail, a multi-site stock ledger, full and spot stock takes, quick order checks that compare counted stock against par and export suggested order lists, supplier and product catalogues with selectable draught keg and cask sizes, admin-managed site creation and deletion with related records kept in sync, site overview, team roster, role permissions, daily, weekly and monthly wastage records with an eight-week entry trend, line-cleaning records with next-due tracking, a dedicated cocktail-mixes catalogue category, and gross-profit, stock-variance and delivery/pricing reports with weekly product sales history and itemised Square CSV import. Group Admins can delete saved cocktail recipes; their linked mix leaves active choices while past wastage records remain available. Staff sign in with individual email/password accounts or optional Google sign-in, create a pub group, invite teammates by email, and assign roles and pubs. Shared records, document photos and staff access are stored for the group with server-side role/site checks and revision conflict detection. Legacy browser records can be imported during first-time setup. Supplier paperwork scanning requires the owner’s OpenAI key; live Square account sync remains unconnected.

Per-site stock setup now records each pub’s draught range and the pints drawn off per line clean (3 pints by default). Cleaning entries save ml and pint equivalents; draught and spirits wastage is entered in ml and shown as pints or 700 ml bottle fractions, with catalogue-cost estimates derived from pack volume where available. These settings and records persist in the pub group’s shared stock book.

The document inbox supports selecting suppliers and a date range, then exports matching paperwork, stocktakes, site transfers, wastage entries, and line-cleaning records in one combined PDF with retained document photos. The wastage view combines matching stock-item totals by pub in the monthly register and in dedicated filtered PDF/CSV reports, with expandable register details, exported source-entry details, and estimated values where the role permits it. New wastage entries no longer require a reason; existing reason notes remain intact. Per-site pints drawn off per line clean are shown alongside calculated millilitres. Group Admins, Area Managers, and Site Managers can transfer stock between pubs and record internal handovers between pub stock and named kitchen areas; inter-pub transfers update both balances while internal handovers leave pub-wide totals unchanged. Each transfer can be downloaded as a printable sheet, and movements appear in the ledger. Existing documents created before photo retention include their saved details but cannot include their original scans. Cocktail recipes now save premix ingredients and batch yield, per-drink measures and mixer ingredients, prepared batches, and serving records; each pub’s stock is reduced as batches and serves are recorded. Line-cleaning reports can be filtered by pub and date range and downloaded as CSV or PDF.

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

Staff approval restoration: invitation-bound requests, the People & access approval
panel, rejection/cancellation and the staff waiting page are permanent workflows.
Only a Group Admin for the invited group grants access, using the invitation's
current role and valid pub assignments. Existing pending requests are reused;
requests do not create memberships, verify email, or allow accidental new-group
setup. The panel refreshes every 15 seconds and on focus, with a manual refresh.
Isolated Postgres regression tests run before every npm production build. Preserve
this feature when reconciling the product/stocktake branch into main.

Organisation switching is restored on the current product/stocktake/approval branch.
The configured platform owner can create another empty organisation from
/organisations; a name query parameter prefills the form without creating records
on a GET. Existing memberships and stock books remain separate. Switch organisation
is available on desktop and mobile navigation, and waits for saved workspace edits.
Cookies select only among authenticated memberships; snapshot saves, invitations,
staff management, scanning and photo uploads are explicitly bound to their rendered
organisation so another tab cannot redirect writes. Invitation approvals remain
Group Admin-only within the invited organisation and allow membership in multiple
groups. Creation needs verified configured owner email or a configured immutable
CELLARBOOK_OWNER_USER_ID; neither grants membership in other groups automatically.
The reviewed migration migrations/0001_multiple_organisations.sql replaces the
legacy one-membership-per-user index without deleting rows; it must be inspected
and applied separately to production if that index is still unique. No schema
migration or customer organisation is created merely by deploying this code.

World Famous Dive Bars pubs has a name-scoped black/white/deep-red workspace
palette with black navigation, white cards and readable red accents. Other
organisations remain amber. Dialog/menu portals inherit the organisation palette,
and leaving/switching organisations removes it. This is branding only: no saved
records, permissions, memberships or index definitions change.

The Dive Bars palette matches both World Famous Dive Bars (the actual saved
organisation name confirmed in the customer screenshot) and World Famous Dive
Bars pubs. Other names still use amber; no organisation rename is needed.

Organisations includes an explicit Copy suppliers & cost prices form for users
who are Group Admin in both source and destination. A server transaction locks
both memberships/workspaces, refuses non-empty destination catalogues, assigns
fresh IDs and copies supplier names/categories/archive status and ordinary product
pack/container/unit/flavour details/current cost prices. It resets stock/opening
and par levels to zero, clears supplier account numbers/activity, leaves destination
pub assignments empty, and skips recipe-linked or unmatched products. Source and
all destination fields outside suppliers/products/revision stay unchanged. Users
confirm source/destination names and must assign copied suppliers to destination
pubs. No live copy occurs on deploy or GET; signed-in confirmation is required.
