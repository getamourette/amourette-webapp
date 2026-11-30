# 2026-11-30: No standing Stripe webhook or automation bypass for previews

Stripe warned that the sandbox endpoint for the October `#185` test preview had
failed with HTTP 503 since 2026-11-25 and would be disabled on 2026-12-04. That
endpoint and the one for the pass 1 rehearsal preview both carried the Vercel
"Protection Bypass for Automation" token in their URL, and the URL had been
pasted in a private chat.

Decision:

- Both Stripe sandbox webhook endpoints are deleted, not repaired. The `#185`
  alias still served code from 2026-10-07 against today's development schema,
  and the rehearsal preview no longer exists. The likely cause of the 503 is
  sandbox events from Checkouts created elsewhere (a local real-Stripe journey
  run that evening) whose reservations the development database does not know;
  the Vercel logs of that hour were no longer retained, so this is inferred.
- The automation bypass is revoked in Vercel and not replaced, and the
  development Vault `launch_worker_bypass` is deleted. Nothing used them any
  more: no GitHub secret, no Vercel variable and no checkout on Forge holds the
  token, and the development payments worker already pointed at a removed
  preview.
- A future rehearsal on a preview creates its own sandbox endpoint and a fresh
  bypass for its duration, and removes both when it ends.

Why: an unused credential that opens every preview (and so the development
database) is risk with no benefit, and a dead endpoint only produces failure
mail. Production is unaffected: its live endpoint
`https://getamourette.com/api/launch/webhook` was read on 2026-11-30 as active,
seven events, 0 % error rate, and the route refuses unsigned and wrongly signed
requests with 400.
