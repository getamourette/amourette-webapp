# The onboarding preview says what it is, and its photo link is readable

Decided 2026-12-09 after the guest journey audit, before the first night on
2026-12-10. The founder approves it by merging the pull request that carries this
file.

**Context.** The last onboarding screen shows the guest's room card above the two
confirmations (decision of 2026-10-21, #321 and #322). The audit found two gaps on
a phone: nothing said that the card is the guest's own profile as others will see
it, and "Change photo" was a 10 px underlined label laid over the top of the photo,
unreadable on a bright picture.

**Decision.**

- The top row carries the title "Your profile for tonight" (`profile.onb.previewKicker`,
  already in the dictionary and unused) next to the back arrow.
- "Change photo" moves under the card, on the page background, at 12 px.

**Kept as it was.** The discreet top-left back arrow with its 44 px target, the whole
card as the way back to the photo step, the two separate confirmations, and a screen
that fits without scrolling down to 320 by 568.
