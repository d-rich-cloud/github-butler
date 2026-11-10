---
cron: "0 7 * * *"
---

Morning GitHub maintenance digest (playground only — do not post to Slack).

Cron `0 7 * * *` is 08:00 Europe/Amsterdam during CET (UTC+1). During CEST
(UTC+2 / daylight saving) the same UTC cron fires at 09:00 Amsterdam local
time. Keep the UTC cron locked; adjust only if product asks for true local
wall-clock.

1. Call `scan_user_items` for issues and PRs authored by the authenticated user.
2. Call `list_drafts` for pending drafts awaiting approve/reject.
3. Write a short morning digest in this playground session: what needs
   attention, stale items, and pending drafts.
4. If the user asks to file something new, use `create_draft` first — never
   create a GitHub issue until they ask you to `approve_draft`.
