# The night screens after the profile follow the approved voice

Decided 2026-12-09, #616, before the first night on 2026-12-10. The founder approves
it by merging the pull request that carries this file.

**Context.** The landing and reservation pages were rewritten on 2026-11-28 with the
voice recorded in `docs/voice.md`. The screens a guest sees afterwards (waiting room,
live room, match reveal, conversation, screen after leaving, end of night, with their
errors and dialogs) still carried the September wording approved under #43: "counted
as here", "in the room", "discovery", "you match", "make the first move". A guest who
read the landing met another vocabulary once inside.

**Decision.**

- The `room`, `chat` and `session` dictionary sections follow `docs/voice.md` in French;
  English and Spanish follow the French meaning. Copy only: no key, layout, journey or
  behaviour changes.
- Sentences say what the guest sees: they "appear in the bar" or no longer do, a like is
  "sent", and when it is mutual "a conversation opens". "Counted", "checked in",
  "discovery" and "in the room" are gone from these screens.
- "Match" no longer appears in sentences. It stays only on the small counter badge
  (`room.matchesCount`). The reveal keeps the title "C'est réciproque." and its kicker
  becomes "Conversation ouverte".
- The end of the night uses the approved sentence: likes and messages are gone, the
  profile stays saved for next time. Never "everything is erased".
- The reveal and the conversation's empty state say to write first: "Écris un mot ici
  d'abord. Si l'autre répond, vous voyez quand vous retrouver dans le bar." A guest can
  get two mutual likes at the same moment, and nobody should walk up uninvited. It is
  wording only: nothing in the product forces a message before meeting. The suggestions
  stay questions, without "first move".

**Kept as they were.**

- The heart button label ("J'aime", "Like", "Me gusta") and the French heading
  "Conversations", both approved under #43. `docs/voice.md` uses "un like" in sentences
  and allows "une conversation s'ouvre", so sentences and labels do not contradict each
  other. The profile editor previews the same heart label, which is another reason not
  to change it here.
- The copy and behaviour of `docs/decisions/2026-11-30-email-and-feedback-asks.md`
  (Instagram card, "Donner mon avis", feedback before leaving).
- The entry screen and the profile, which belong to the arrival work of #616.

**Supersedes.** The #43 wording tables in `docs/design.md` for these screens (updated in
the same pull request) and the rule that "match" is the participant-facing term for
mutual interest. The #43 decisions on the heart label and on the reveal title stand.

**Open.** Whether the heart button should read "Like" in French, as the verb "liker" in
`docs/voice.md` suggests. It needs the same change in the profile preview, so it is left
to the founder.
