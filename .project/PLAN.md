# Plan — Pub group account dashboard

CellarBook currently focuses on pub operations rather than customer accounts. Add a central place for Group Admins to manage subscriptions, teams to understand their usage, and staff to find practical help.

## What changes
- **Subscriptions:** Show the current plan and renewal details; let Group Admins change or cancel through a billing portal.
- **Usage:** Summarize active pubs, team members, reconciled documents, stocktakes, and wastage entries.
- **Help:** Add task-focused setup guides, FAQs, and troubleshooting for common pub workflows.
- **Access:** Keep help available to the team; limit billing controls to Group Admins.

## What stays
- The existing role-aware operations dashboard and navigation.
- Supplier paperwork, stock, recipes, wastage, and reports.
- Existing group membership, site assignments, and permissions.
- CellarBook’s paper-and-green visual direction.

## Technical notes
- Calculate usage summaries from saved group records; don’t invent missing activity.
- Keep billing details in the billing provider’s portal, not CellarBook.
- Enforce Group Admin permissions and group-level data boundaries.

## Out of scope
- Changing plans, prices, or subscription packaging.
- Public marketing pages or sales materials.
- A staff-operated support ticketing system.

<!-- Built by the platform on 2026-11-11. -->
