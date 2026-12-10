# French strings keep ? ! : ; on the line, and the photo crop follows the voice

Decided 2026-12-09 after the guest journey audit, before the first night on
2026-12-10. The founder approves it by merging the pull request that carries this
file.

**Context.** French puts a space before `?`, `!`, `:` and `;`. Written as a plain
space, the browser may wrap there: on a phone the leave dialog read "Quitter la
soirée" then "?" alone on the next line, and the same happened to other titles with
large text. The landing already uses a non-breaking space for its times; the night
dictionary had none. Separately, the two photo crop screens still carried the October
mockup wording, "Ta photo dans la salle" and "dans tes matchs et messages", which the
2026-11-27 lexicon (`docs/voice.md`) and the 2026-12-09 night copy decision replaced
everywhere else ("dans la salle" is on the avoid list; "match" no longer appears in
sentences).

**Decision.**

- Every French string of `lib/strings.ts` writes the space before `?`, `!`, `:` and `;`
  as ` `. `scripts/test-french-punctuation-spacing.mjs` reads the source and fails
  on a plain space, so a new string cannot bring the defect back.
- One exemption: `chat.suggestions`. A tapped suggestion becomes the body of a message,
  so it stays what a guest would type.
- Crop, first screen: "Ta photo pour ce soir" / "Your photo for tonight" / "Tu foto
  para esta noche".
- Crop, second screen: "C'est ainsi qu'on te verra dans tes conversations" / "This is
  how you'll appear in your conversations" / "Así te verán en tus conversaciones".

**Why.** A mark alone on a line reads as a mistake on the first screen a guest has to
confirm. The escape is written out (` `) instead of the invisible character so
the next editor sees it. The normal non-breaking space is used rather than the narrow
one: the display fonts are not guaranteed to carry the narrow glyph.

**Kept as they were.** Every other word of these strings, the keys, the layout, and
the other dictionaries (reservation, emails).

**Supersedes.** The two crop rows of the "approved mockup" table in `docs/design.md`
(updated in the same pull request).
