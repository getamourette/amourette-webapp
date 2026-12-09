# Share participant photos across screens in memory, trusted per photo generation (#640)

Participant photos now live in one in-memory cache for the session
(`lib/photo-cache.ts`) instead of inside each mounted `ProfilePhoto`. Every new
screen (match reveal, chat header, profile sheet, return to the room) used to
download the same images again; on a slow 4G phone the return to the room waited
about 2.5 s more for its first photo, the chat header 1.3 s and the reveal 4 s.

Rules, and why they keep the existing safety property:

- A photo projection (`profile_photo_presentation`) is trusted only within the
  photo generation in which it was read. That is the window in which a mounted
  photo already stayed on screen (2026-09-18, #256). Any participant revision
  (refusal, replacement, block, departure, night end) starts a new generation, so
  the projection is read again before a remembered image is reused.
- That trust also needs a participant revision confirmed less than 45 s ago (one
  and a half polls). A participant signal or a recovery (focus, network back)
  withdraws it at once, until the revision is read again. While the revision
  cannot be read, every new screen asks the projection itself and shows no photo
  if the server does not answer, as before this cache. Found in review
  (2026-12-09): with the API down, a photo refused meanwhile was shown from
  memory on a newly opened screen.
- Bytes are kept per immutable Storage path. A projection that no longer names a
  path, or names none, evicts that profile's bytes at once, including a download
  that finishes after the refusal. A refused Storage download forgets the profile.
- Failures and refusals are never cached. Memory is bounded (64 images) and emptied
  on every account change and when the guest leaves or the night ends or is
  cancelled. Nothing is written to browser storage.
- The Storage transport keeps its fresh `cacheNonce` and `no-store` (2026-09-08,
  #243): they stop the CDN from serving a response authorized before a refusal.
  The memory cache, not the browser HTTP cache, removes the repeated downloads.

Loading order: the image of a portrait starts downloading in parallel with its
projection read, and is shown only if the projection names the same path. The
photo on screen loads at once; the next ones in the same scroller (two screens
ahead) load one at a time while nothing else downloads, nearest first. A like
readies both round portraits of the possible reveal. Nothing else loads in the
background: an idle prefetch of the guest's own portrait was tried and removed,
because it added Storage requests the photo refresh checks count as unexpected.

A download belongs to the photo generation that started it. A later generation
stops it and asks Storage again instead of joining it (the behaviour of a mounted
photo before this cache: no second transfer beside the first, and a stalled
transfer is replaced), and a download that finishes after its profile was
forgotten (refused, denied) is not kept. Shared reads and downloads have no time
limit of their own, as before: a limit short enough to matter would also cut an
honest transfer on the weakest network measured.

A card that comes on screen starts its photo at once, even while another photo
downloads; only cards still off screen wait their turn. On arrival the photo
started early is the first card shown, never a match (a match is not a card).

After a guest sends a new photo, the editor keeps the accepted local preview on
screen until the stored photo is decoded, instead of an empty avatar.

Not changed: no thumbnails, no server photo processing change, no migration, no
visibility, match or RLS rule.
