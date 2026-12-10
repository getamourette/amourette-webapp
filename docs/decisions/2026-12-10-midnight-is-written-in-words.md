# A night that ends at 00:00 ends at "midnight", in words

Decided 2026-12-10, the day of the first night, by the founder, who chose the
three French renderings himself and approves the change by merging the pull
request that carries this file.

**Context.** The first night now ends at midnight, Paris time
(`2026-12-10-first-night-closes-at-midnight.md`). The room header and the chat
opener then read "jusqu’à 00:00" and the landing ticket "20 h à 0 h": correct, and
flat. The founder wants the night sold as lasting until midnight.

**Decision.** When a night ends at exactly 00:00 on the venue's wall clock, guests
read the word, not the digits:

| Screen | French | English | Spanish |
| --- | --- | --- | --- |
| Room header | · jusqu’à minuit | · until midnight | · hasta medianoche |
| Chat opener | Cette conversation reste ouverte jusqu’à minuit. | This conversation stays open until midnight. | Esta conversación sigue abierta hasta medianoche. |
| Landing ticket | 20 h à minuit | 8 pm–midnight | 20:00 a medianoche |

**Rules.**

- Midnight is judged in the venue's time zone, never the phone's
  (`endsAtVenueMidnight` in `lib/night-end-time.ts`).
- Only 00:00 becomes a word. 00:30 stays "00:30", 23:00 stays "23:00".
- Each language has its own sentence rather than the word dropped into the timed
  template: Spanish "hasta las medianoche" would be wrong.
- Only the end of a night is concerned. A start time keeps its digits.

**Not changed.** The booking page and the reservation page keep "20:00 – 00:00":
a range between two times reads better with two times, and the founder asked to
leave it unless he chooses otherwise. Mails print no end time. The admin keeps
digits and "(+1 day)", which a founder needs to check a schedule.

**Why.** "Until midnight" is how people say it at a bar, and it is the promise of
the night; "00:00" reads like a system clock. The word is also unambiguous where
"0 h" or "12 am" make some readers hesitate between the start and the end of a day.
