# A photo is read once, at selection, and a refused one is sent again as displayed

Decided 2026-12-16, with the founder's go to fix #672.

**Context.** On the first night, a guest on an iPhone chose a photo, framed it,
filled in the rest of the onboarding, and was told at the last step that the photo
could not be loaded. Another photo worked. The server had refused no photo that
night, so the failure most likely happened on the phone, before the upload. No
error was recorded, so the exact cause of that one case is not proven. Two families
of failure give that experience:

- The form kept the picker's own file and read it again at the last step. iOS can
  drop its temporary copy in between, while the preview still shows. Every new try
  then failed the same way.
- Phones display a mislabelled or slightly damaged file without a word. The server
  refuses it, and the message asked the guest to send the same file again.

**Decision.**

- The file is read completely at selection, and its type comes from its bytes.
  Everything after works on that copy. A file that cannot be read is refused
  there, where choosing another photo is one tap away.
- When the server refuses a photo as invalid, the browser sends once a new JPEG of
  what it displays. If that is refused too, the message asks for another photo.

**Why not relax the server.** Accepting damaged files would put the tolerance in
the decoder that reads strangers' bytes. The browser has already decoded the photo
safely; a fresh encoding of it passes the strict check unchanged.

**Why only after a refusal.** Encoding every photo again would cost quality and
time for the large majority that is fine. The 500 KB JPEG reduction is unchanged.

**Accepted costs.** A photo of up to 20 MiB stays in memory during the onboarding.
A damaged photo is uploaded twice. Its missing part shows as the phone shows it,
and the guest has seen it while framing.

**Still to do.** #673 records failures of this kind, so the next one is not a guess.
