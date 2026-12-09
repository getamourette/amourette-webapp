# Blocking from the chat is one confirmation, like in the room

Decided 2026-12-09 after the guest journey audit, before the first night on
2026-12-10. The founder approves it by merging the pull request that carries this
file.

**Context.** Since #111 the room's block form is itself the confirmation: the
explanation is on the form, the reason is optional behind "Add a reason", and the
native `window.confirm` is gone. That decision left the chat's own block flow out of
scope. In the chat a guest still filled a form with a visible reason and note, then
got a second, grey browser dialog repeating the question. Two designs for the same
safety action, and the slower one sat where a guest is most likely to need it.

**Decision.** The chat's block form shows the same explanation (`room.blockBody`),
folds the reason and note behind the same optional disclosure with the same default
reason, and submits on one tap. The native confirmation and the `room.blockConfirm`
string are removed.

**Why.** Invariant 5 (women first): a safety control must be immediate and look
deliberate. A browser dialog in another typeface, on top of a form that already
asked, is neither.

**Kept as it was.** The block command, its default reason, the "also report" option
(the report still goes first and still needs a note for the reason "Other"), and the
safety colours (blush on bordeaux, never red).
