import { after } from 'next/server';
import { uploadPhotoFiles, type PhotoFile } from '@/lib/server/photo-files';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import type { Json } from '@/lib/database.types';
import { isBioLengthError, isRecord, isUuid } from '@/lib/input-validation';
import { PHOTO_STAGING_BUCKET, PHOTO_SOURCE_BUCKET, PHOTO_ROUND_BUCKET, isPhotoCrop, quantizePhotoCrop, type PhotoCrop } from '@/lib/photo-upload';
import { MAX_PHOTO_REQUEST_BYTES } from '@/lib/server/photo-validation';
import { preparePhoto, prepareRoundPhoto } from '@/lib/server/prepare-photo';
import { claimPhotoUploadTicket, photoRequestUser, photoService } from '@/lib/server/photo-service';
import { parsePhotoProfile, verifyHeicSourceTicket, verifyPhotoTicket } from '@/lib/server/photo-ticket';
import { readBoundedBody, readBoundedJson, RequestBodyError } from '@/lib/server/request-body';
import { ownerPhotoSource } from '@/lib/server/photo-source';
import { isTemporaryPhotoFailure, photoFailure } from '@/lib/server/photo-failure';
import { isPhotoReviewEnabled, reviewProfilePhoto } from '@/lib/server/photo-review';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  let measuredAt = performance.now();
  const timings: string[] = [];
  function mark(name: string) {
    const now = performance.now();
    timings.push(`${name};dur=${(now - measuredAt).toFixed(1)}`);
    measuredAt = now;
  }
  const user = await photoRequestUser(request);
  mark('auth');
  if (!user) return Response.json({}, { status: 401 });
  const service = photoService();
  let stagingPath: string | undefined;
  try {
    let file: File;
    let revision: number;
    let profileData: Json | undefined;
    let crop: PhotoCrop | undefined;
    let roundCrop: PhotoCrop | undefined;
    let roundSourceCrop: PhotoCrop | undefined;
    let fromVersion: string | undefined;
    let sourcePath: string | undefined;
    let convertedSource = false;
    if (request.headers.get('content-type')?.split(';')[0] === 'application/json') {
      const body = await readBoundedJson(request, 40 * 1024);
      if (!isRecord(body)) return Response.json({}, { status: 400 });
      if ('version' in body) {
        if (Object.keys(body).some(key => !['version', 'revision', 'crop', 'roundCrop', 'roundSourceCrop'].includes(key)) || !isUuid(body.version) ||
          typeof body.revision !== 'number' || !Number.isInteger(body.revision) || body.revision < 0 || body.revision > 2147483647 ||
          !isPhotoCrop(body.crop) || (body.roundCrop !== undefined && !isPhotoCrop(body.roundCrop)) ||
          (body.roundSourceCrop !== undefined && !isPhotoCrop(body.roundSourceCrop)) ||
          (body.roundCrop !== undefined && body.roundSourceCrop !== undefined)) return Response.json({}, { status: 400 });
        fromVersion = body.version; revision = body.revision; crop = body.crop;
        roundCrop = body.roundCrop as PhotoCrop | undefined;
        roundSourceCrop = body.roundSourceCrop as PhotoCrop | undefined;
        const source = await ownerPhotoSource(user.id, fromVersion, revision);
        file = source.file; sourcePath = source.version.source_path ?? undefined;
      } else if ('source' in body) {
        // #278: a HEIC selection the server already converted and stored.
        if (Object.keys(body).some(key => !['source', 'revision', 'profile', 'crop', 'roundCrop', 'roundSourceCrop'].includes(key)) ||
          typeof body.revision !== 'number' || !Number.isInteger(body.revision) || body.revision < 0 || body.revision > 2147483647 ||
          (body.crop !== undefined && !isPhotoCrop(body.crop)) || (body.roundCrop !== undefined && !isPhotoCrop(body.roundCrop)) ||
          (body.roundSourceCrop !== undefined && !isPhotoCrop(body.roundSourceCrop)) ||
          (body.roundCrop !== undefined && body.roundSourceCrop !== undefined)) return Response.json({}, { status: 400 });
        let ticket;
        // An expired or unusable reference only means "send the photo again".
        try { ticket = verifyHeicSourceTicket(body.source, user.id, process.env.SUPABASE_SERVICE_ROLE_KEY!); }
        catch { return Response.json({ error: 'source_missing' }, { status: 400 }); }
        revision = body.revision; crop = body.crop as PhotoCrop | undefined;
        roundCrop = body.roundCrop as PhotoCrop | undefined; roundSourceCrop = body.roundSourceCrop as PhotoCrop | undefined;
        if (body.profile !== undefined) profileData = parsePhotoProfile(body.profile);
        const stored = await service.storage.from(PHOTO_SOURCE_BUCKET).download(ticket.path);
        if (stored.error || !stored.data) return Response.json({ error: 'source_missing' }, { status: 400 });
        file = new File([stored.data], 'photo.png', { type: 'image/png' });
        sourcePath = ticket.path; convertedSource = true;
      } else {
        if (Object.keys(body).length !== 1) return Response.json({}, { status: 400 });
        const ticket = verifyPhotoTicket(body.ticket, user.id, process.env.SUPABASE_SERVICE_ROLE_KEY!);
        stagingPath = ticket.path;
        const staged = await service.storage.from(PHOTO_STAGING_BUCKET).download(ticket.path);
        if (staged.error || !staged.data) return Response.json({ error: 'upload_missing' }, { status: 400 });
        if (staged.data.size !== ticket.size || staged.data.type !== ticket.type) return Response.json({}, { status: 400 });
        file = new File([staged.data], 'photo', { type: ticket.type });
        revision = ticket.revision; profileData = ticket.profile; crop = ticket.crop; roundCrop = ticket.roundCrop; roundSourceCrop = ticket.roundSourceCrop;
      }
    } else {
      // Compatibility for already-loaded clients and API callers. New clients
      // send their source directly to private staging, not this route.
      const body = await readBoundedBody(request, MAX_PHOTO_REQUEST_BYTES);
      const form = await new Response(new Blob([new Uint8Array(body)]), {
        headers: { 'content-type': request.headers.get('content-type') ?? '' },
      }).formData();
      if (form.getAll('photo').length !== 1 || form.getAll('revision').length !== 1 || form.getAll('profile').length > 1) return Response.json({}, { status: 400 });
      const photo = form.get('photo'); const rawRevision = form.get('revision');
      if (!(photo instanceof File) || typeof rawRevision !== 'string' || !/^(0|[1-9]\d{0,9})$/.test(rawRevision) || Number(rawRevision) > 2147483647) return Response.json({}, { status: 400 });
      file = photo; revision = Number(rawRevision);
      const profile = form.get('profile');
      if (profile !== null) {
        if (typeof profile !== 'string') return Response.json({}, { status: 400 });
        profileData = parsePhotoProfile(JSON.parse(profile));
      }
    }
    mark('source');
    // Refuse stale commands before review, uploads or state changes; the RPC
    // checks again under lock to cover concurrent finalizations.
    const state = await service.from('photo_state').select('revision').eq('profile_id', user.id).maybeSingle();
    if (state.error) return Response.json({}, { status: 503 });
    if (profileData ? state.data !== null || revision !== 0 : !state.data || state.data.revision !== revision) return Response.json({}, { status: 409 });
    mark('revision');
    // The RPC recomputes the crop size from these exact values (#495).
    if (crop) crop = quantizePhotoCrop(crop);
    if (roundCrop) roundCrop = quantizePhotoCrop(roundCrop);
    if (roundSourceCrop) roundSourceCrop = quantizePhotoCrop(roundSourceCrop);
    const prepared = await preparePhoto(file, crop, roundCrop, Boolean(fromVersion) || convertedSource);
    const preparedRound = roundSourceCrop ? await prepareRoundPhoto(prepared.source, roundSourceCrop) : undefined;
    mark('prepare');
    if (isPhotoReviewEnabled()) {
      // #376: every branch (ticket, stored source, multipart) reaches the paid
      // review, and a refused photo leaves the revision unchanged: count it.
      const quota = await claimPhotoUploadTicket(user.id);
      if (quota !== 'allowed') return Response.json({ error: quota }, { status: quota === 'too_many_uploads' ? 429 : 503 });
      for (const image of [prepared, ...(preparedRound ? [preparedRound] : [])]) {
        // A bounded, transient review copy never replaces the stored photo.
        const reviewBytes = await sharp(image.bytes, { limitInputPixels: 25_000_000 }).autoOrient()
          .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
        const result = await reviewProfilePhoto(reviewBytes);
        if ('failed' in result) return Response.json({ error: 'precheck_failed' }, { status: 503 });
        if (!result.approved) return Response.json({}, { status: 422 });
      }
    }
    mark('review');
    // Each finalization gets its own immutable path. A concurrent/stale loser
    // can remove only its own file, never the winner's published version.
    const path = `${user.id}/${randomUUID()}.webp`;
    const files: PhotoFile[] = [{ bucket: 'profile-photos', path, bytes: prepared.bytes, type: prepared.type }];
    if (!sourcePath) {
      const sourceExtension = prepared.source.type === 'image/jpeg' ? 'jpg' : prepared.source.type.split('/')[1];
      sourcePath = `${user.id}/${randomUUID()}.${sourceExtension}`;
      files.push({ bucket: PHOTO_SOURCE_BUCKET, path: sourcePath, bytes: prepared.source.bytes, type: prepared.source.type });
    }
    const roundPath = preparedRound ? `${user.id}/${randomUUID()}.png` : undefined;
    if (preparedRound && roundPath) {
      files.push({ bucket: PHOTO_ROUND_BUCKET, path: roundPath, bytes: preparedRound.bytes, type: preparedRound.type });
    }
    // All bytes are validated and reviewed before concurrent uploads. Publication
    // still waits for every upload and the revision-checked database command.
    if (!await uploadPhotoFiles(service.storage, files)) return Response.json({}, { status: 502 });
    mark('store');
    const args = {
      p_owner: user.id, p_path: path, p_expected_revision: revision, p_profile: profileData,
      p_source_path: sourcePath, p_source_width: prepared.source.width, p_source_height: prepared.source.height,
      p_image_width: prepared.nativeCrop.width, p_image_height: prepared.nativeCrop.height, p_crop: crop,
      p_from_version: fromVersion,
    };
    const result = preparedRound && roundPath
      ? await service.rpc('submit_profile_photo_framing', { ...args, p_round_path: roundPath, p_round_source_crop: preparedRound.crop, p_round_side: preparedRound.side })
      : await service.rpc('submit_profile_photo_crop', { ...args, p_round_crop: roundCrop });
    if (result.error) {
      // An unknown transport outcome might have committed. The normal orphan
      // collector will remove it only if no published/pending state references it.
      if (result.error.code) await service.storage.from('profile-photos').remove([path]);
      if (result.error.code && roundPath) await service.storage.from(PHOTO_ROUND_BUCKET).remove([roundPath]);
      if (isBioLengthError(result.error)) return Response.json({ error: "bio_too_long" }, { status: 400 });
      return Response.json({}, { status: result.error.code === 'PT409' ? 409 : 400 });
    }
    mark('publish');
    return Response.json({ id: result.data }, { headers: { 'Server-Timing': timings.join(', ') } });
  } catch (error) {
    // Keep the staged source for the client's retry; the staging collector
    // removes it if the guest never comes back.
    if (isTemporaryPhotoFailure(error)) stagingPath = undefined;
    const failure = photoFailure(error);
    return Response.json({ error: failure.error }, { status: error instanceof RequestBodyError ? error.status : failure.status });
  } finally {
    // Only an authenticated, signature-verified ticket can reach this cleanup.
    // Cleanup failures leave private objects for the scheduled staging collector.
    if (stagingPath) {
      const completedPath = stagingPath;
      after(async () => {
        await service.storage.from(PHOTO_STAGING_BUCKET).remove([completedPath]).catch(() => undefined);
      });
    }
  }
}
