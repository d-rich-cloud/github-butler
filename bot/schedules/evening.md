---
cron: "0 19 * * *"
---

Evening GitHub maintenance digest (playground only — do not post to Slack).

Cron `0 19 * * *` is 20:00 Europe/Amsterdam during CET (UTC+1). During CEST
(UTC+2 / daylight saving) the same UTC cron fires at 21:00 Amsterdam local
time. Keep the UTC cron locked; adjust only if product asks for true local
wall-clock.

1. Call `scan_user_items` for issues and PRs authored by the authenticated user.
2. Call `list_drafts` for pending drafts awaiting approve/reject.
3. Write a short evening wrap-up in this playground session: progress since
   morning, blockers, and anything still open.
4. New intake stays draft-first (`create_draft`); only `approve_draft` creates
   a GitHub issue, otherwise `reject_draft`.
