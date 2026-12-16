// @ts-expect-error -- Node source entry for deterministic logic tests.
import { hasHeicBrand, isHeicType } from './heic.ts';
// @ts-expect-error -- Node source entry for deterministic logic tests.
import { photoSignatureType } from './photo-upload.ts';

// Takes the bytes once, at selection, and never reads the picker's file again.
// iOS can drop its temporary copy about a minute after the pick (WebKit 228683)
// while the preview still shows, so a later read failed at the last step (#672).
// A failed read rejects here, while choosing another photo is one tap away.
//
// The bytes also name the type: pickers and downloads mislabel files, the
// browser shows them anyway, and the server refuses a type its bytes deny.
// Unrecognized bytes keep the declared type and the existing checks.
export async function readSelectedPhoto(file: File): Promise<File> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const heic = hasHeicBrand(bytes) ? isHeicType(file.type) ? file.type : 'image/heic' : undefined;
  return new File([bytes], file.name, { type: photoSignatureType(bytes) ?? heic ?? file.type, lastModified: file.lastModified });
}
