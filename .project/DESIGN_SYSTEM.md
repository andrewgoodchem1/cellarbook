<!-- OWNER: Design / Build · READERS: Build, Landing, SEO -->
# Design System

The **committed** visual direction. Build / Landing / Design MUST follow this so the
product stays consistent. Change it deliberately, and commit the change.

## Direction
CellarBook: a working pub stock ledger on pale amber paper, with a burnt-orange amber rail, black writing and neatly ruled records.

## Palette
| Token | Value |
|-------|-------|
| background | #FFF8EF |
| surface | #FFFFFF |
| text / muted | #000000 / #4B3B20 |
| border | #D4A348 |
| primary | #854D0E |
| accent | #F9BC70 |
| success / warning / danger | #32694A / #805B18 / #A34235 |

## Typography
- Headings: Instrument Serif
- Body: Inter

## Tokens & primitives
- Radius / shadow / spacing rhythm: 6–10px corners, hairline paper rules, restrained shadows and a 4px spacing rhythm.
- Shared components: shadcn buttons, inputs, selects, dialogs, tables, tabs, checkboxes, status badges and responsive ledger cards.

## Voice & tone
Plain, precise hospitality language. Keep stock actions explicit, label scanned figures as needing review, and describe shared team records and invitation emails plainly.

## Operational workflows
Recipe cards separate batch ingredients from per-serve mixers; stock actions use measured ml and the product’s bottle or case volume. Keep case counts explicit wherever a product quantity is shown.

## Amber and black theme
Main text is black, muted text is dark brown. Navigation and action buttons use deeper orange amber #E88916 with black text; hover uses #D9780B. Primary semantic ink remains dark amber #854D0E for readable links and checked controls; their inverse control glyphs remain white where needed for contrast. Both root and legacy dark-class palettes retain amber/black reading surfaces. Status red/green/blue remain distinct; do not flatten errors into amber. Typography and layout unchanged.

## World Famous Dive Bars pubs
Organisations whose normalized name is `world famous dive bars` or
`world famous dive bars pubs` use the dive-bars palette. Black navigation (#151515), white cards, near-white
page canvas, charcoal text and deep-red (#B91C1C) primary controls/links. Buttons
use white text, red hover darkens to #991B1B, and sidebar accent links use light
red for contrast. Body copy is never red-on-black. Success/warning/info keep
separate accessible semantic colours and text labels. Existing organisations keep
the amber palette. Theme boundary covers portalled menus/dialogs/mobile sheets and
is cleaned up when leaving the workspace; no data, role or membership changes.

## Saved-site icon
Phone home-screen shortcuts and browser bookmarks use a black barrel on a solid
yellow (#F5C842) square. Keep the barrel inside the central mask-safe area; the
phone supplies its own rounded corners. This shared site icon is independent of
the signed-in organisation palette.
