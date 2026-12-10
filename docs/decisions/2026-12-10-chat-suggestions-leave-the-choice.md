# The chat's first-message suggestions leave the other person the choice

Decided 2026-12-10, the day of the first night. The founder chose the three French
sentences himself after a copy review, and approves the change by merging the pull
request that carries this file.

**Context.** An empty conversation shows three suggestions above the message field.
Since the night copy decision of 2026-12-09 they read "Tu es vers où dans le bar ?",
"On se retrouve près du comptoir ?" and "Je passe te dire bonsoir ?". Read from the
side of the person who receives them, often a woman who came with friends, two of the
three were too direct: one asks where she is, which can feel like being located; one
announces that someone is coming over, and saying no to it feels curt. Both went past
the rule written the day before, that nobody walks up uninvited.

**Decision.** The three suggestions are now, in this order:

1. "La soirée te plaît jusqu’ici ?" / "Enjoying the night so far?" / "¿Te está gustando la noche?"
2. "Tu me fais signe quand ça te dit ?" / "Let me know when you feel like it?" / "¿Me avisas cuando te apetezca?"
3. "On tente le bonjour en vrai ?" / "Shall we try saying hi in person?" / "¿Probamos a saludarnos en persona?"

One opens the exchange, one hands the moment to the other person, one proposes meeting
without naming a place. English and Spanish follow the French meaning and assume no
gender.

**Why.** Invariant 5 (women first): the person who receives a first message keeps
control of when and where the meeting happens. No suggestion asks for a location or
announces an approach.

**Kept as they were.** They are still three questions
(`docs/decisions/2026-12-09-night-journey-copy-follows-voice.md`), the key
`chat.suggestions`, the layout, and the behaviour: a tap fills the draft, the guest
still chooses whether to send it. The space before the French question mark stays a
plain one here, because a tapped suggestion becomes the body of a message
(`docs/decisions/2026-12-09-french-punctuation-spacing-and-crop-labels.md`).

**Supersedes.** The three suggestion rows of the conversation copy table in
`docs/design.md` (updated in the same pull request).
