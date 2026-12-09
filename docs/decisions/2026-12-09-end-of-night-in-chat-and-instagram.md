# The end of the night reads the same in a conversation, with the Instagram link

Decided 2026-12-09 after the guest journey audit, before the first night on
2026-12-10. The founder approves it by merging the pull request that carries this
file.

**Context.** At closing time every phone in the bar shows one of two screens. In the
room: "The night has ended", its sentence and "Back to home". In an open
conversation: "This conversation is no longer available" in the error colour, with a
button "Back to tonight" to a night that was over. Neither said where the next
dates are announced, although the screen after leaving does (#617).

**Decision.**

- A conversation that closes because the night reached its end shows the room's own
  title and sentence (`room.endedTitle`, `room.endedBody`) and "Back to home", in the
  neutral colour. The chat compares the match's end time with the phone's clock, with
  two minutes of slack for a clock that runs behind.
- After the end the access rules no longer return the match, so a reloaded
  conversation has no row to read. The tab therefore remembers, in `sessionStorage`,
  the end time of each conversation it opened, and uses it only to choose that
  sentence. Access to matches and messages is not changed.
- Any other closure (a block, a removed match), and a conversation this tab never
  opened, keep the neutral messages, which never say why.
- The Instagram card of #617 is added under "Back to home" on the room's end-of-night
  screen and on the conversation's. No new copy.

**Why.** The end of the night is the one moment every guest sees, and it is not an
error. Instagram is the follow-up channel chosen on 2026-11-30; the end of the night
is where a guest is most likely to use it.

**Not done here.** The evening feedback form is not offered on these screens:
`submit_venue_feedback` refuses a night that has ended, so it needs a migration and
its own decision. A cancelled night keeps its screen without the card.
