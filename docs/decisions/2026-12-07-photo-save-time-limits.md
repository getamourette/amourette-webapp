# A photo save gives up after bounded limits, retries once and keeps its staged upload

Decided 2026-12-07, #638, before the first night on 2026-12-10.

**Context.** On 2026-12-03 a founder onboarding on a weak mobile network at the venue
stayed twice on "Enregistrement…" until giving up. The development logs showed the
upload permission and the staged upload answered 200, then no finalisation at all.
Database and Auth requests already gave up after 15 s (#486, #244), but the staged
Storage upload and every call to `/api/profile-photo` had no limit: whether the upload's
answer was lost or the save request never arrived, the browser waited forever and the
error path never ran.

**Decision.**

- Every network step of a photo save has a limit sized for a mobile upload: session
  15 s, upload permission 20 s, staged upload 30 s plus about 200 kbit/s of the file,
  save or recrop request 45 s. Past it the guest gets a calm "connection too weak"
  message, and the same button retries with the selection and crop still in memory.
- One automatic retry, only for the save request, with the identical body. It is safe
  because the server re-checks the revision under lock: a repeat can never publish
  twice. After a lost answer a refusal of the repeat means "maybe already done", and
  onboarding checks the profile row before showing an error, as #485 already did for
  a 409.
- The browser keeps the last staged ticket per selected file and command for eight
  minutes and reuses it on the next attempt, so a retry neither uploads the photo again
  nor claims another ticket from the per-account quota (#376).
- The Storage upload keeps the supabase-js transport, raced against its limit rather
  than replaced by a hand-written request, to keep the change small three days before
  the night. The abandoned request cannot be aborted; the retry sends the ticket first,
  so it does not start a second upload unless the first never landed.

**Why not a speed-up.** #278 and draft #344 make the save faster; this change only
guarantees it ends. They stay separate.
