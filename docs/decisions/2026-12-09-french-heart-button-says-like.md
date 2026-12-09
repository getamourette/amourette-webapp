# The French heart button says "Like"

Decided by Marwane on 2026-12-09, #616, before the first night on 2026-12-10.

**Context.** Since 2026-09-09 (#43) the heart button read "J'aime" in French. The voice
approved on 2026-11-28 (`docs/voice.md`) uses the verb "liker" and "un like", and the
arrival, profile and night screens now say "like" in every sentence ("Personne ne sait
qui tu likes", "envoyer un like"). The button was the last place with the other word.

**Decision.** The French heart button reads "Like", selected or not
(`room.like`, `room.liked`), its accessible undo reads "Retirer mon like pour {name}"
(`room.removeLike`), and the profile photo preview shows the same label
(`profile.crop.likePreview`). The two places change together so the preview never
differs from the real button.

**Why.** One word everywhere: a guest reads "like" on the landing, at the door and in
the hint, then taps a button with that word.

**Unchanged.** English ("Like") and Spanish ("Me gusta") labels. The Spanish arrival
copy now says "like" in a sentence; whether its button should follow is not decided.

**Supersedes.** The French label of the "French interest action" decision of
2026-09-09 in `docs/design.md`, and the "Kept as they were" and "Open" lines about the
heart label in `docs/decisions/2026-12-09-night-journey-copy-follows-voice.md`.
