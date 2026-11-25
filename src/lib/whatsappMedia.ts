import { doc, getDoc, setDoc, deleteDoc, collection, getDocs } from 'firebase/firestore';
import { auth, db } from './firebase';

export type MediaCategory = 'image' | 'video' | 'audio' | 'doc';

export interface UploadedMediaResult {
  mediaId: string;
  url: string; // "media://<mediaId>"
  name: string;
  type: MediaCategory;
  mimeType: string;
  size: number;
  dataUrl?: string; // Lightweight thumbnail for images
}

export interface LoadedMedia {
  blobUrl: string;
  mimeType: string;
  name: string;
  size: number;
}

// 450 KB binary chunk -> ~600 KB base64 string (comfortably under Firestore 1MB doc limit)
const CHUNK_BYTES = 450 * 1024;
// Up to 50 MB via Firestore chunks (~114 chunks max; well under rule limit of 250 chunks)
export const MAX_FIRESTORE_MEDIA_SIZE = 50 * 1024 * 1024;

// In-memory session cache so media never has to be re-fetched while browsing
const mediaBlobCache = new Map<string, LoadedMedia>();
const inFlightLoads = new Map<string, Promise<LoadedMedia>>();

export function getMediaIdFromAttachment(att: { mediaId?: string; url?: string }): string | null {
  if (att.mediaId && typeof att.mediaId === 'string') return att.mediaId;
  if (att.url && att.url.startsWith('media://')) {
    return att.url.slice('media://'.length);
  }
  return null;
}

export function getCachedMediaUrl(mediaId: string | null | undefined): string | null {
  if (!mediaId) return null;
  return mediaBlobCache.get(mediaId)?.blobUrl || null;
}

export function detectMediaCategory(fileName: string, mimeType?: string): MediaCategory {
  const mime = (mimeType || '').toLowerCase();
  if (mime.startsWith('video/') || /\.(mp4|mov|m4v|webm|avi|mkv|3gp|wmv|flv|ts|ogv)$/i.test(fileName)) {
    return 'video';
  }
  if (mime.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|svg|bmp|heic|heif|avif)$/i.test(fileName)) {
    return 'image';
  }
  if (mime.startsWith('audio/') || /\.(mp3|ogg|wav|m4a|aac|wma|opus)$/i.test(fileName)) {
    return 'audio';
  }
  return 'doc';
}

export function inferMimeType(fileName: string, rawType?: string, category?: MediaCategory): string {
  if (rawType && rawType !== 'application/octet-stream') return rawType;
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.3gp')) return 'video/3gpp';
  if (lower.endsWith('.avi')) return 'video/x-msvideo';
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.ogg') || lower.endsWith('.opus')) return 'audio/ogg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (category === 'video') return 'video/mp4';
  if (category === 'image') return 'image/jpeg';
  if (category === 'audio') return 'audio/mpeg';
  return 'application/octet-stream';
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000; // 32KB slices avoid call stack overflow
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const sub = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
    parts.push(String.fromCharCode.apply(null, sub as unknown as number[]));
  }
  return btoa(parts.join(''));
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Compresses large photos into crisp HD JPEGs (max 1600px) and creates a fast ~12KB thumbnail.
 * Safely falls back to the original file if Canvas decoding isn't supported (e.g., HEIC, SVG).
 */
async function prepareImageForUpload(
  file: File
): Promise<{ blob: Blob; mimeType: string; thumbnailDataUrl?: string }> {
  const mime = (file.type || '').toLowerCase();
  const isAnimatedOrVector =
    mime === 'image/gif' ||
    mime === 'image/svg+xml' ||
    /\.(gif|svg)$/i.test(file.name);

  if (isAnimatedOrVector) {
    return { blob: file, mimeType: inferMimeType(file.name, file.type, 'image') };
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    let settled = false;

    const finish = (res: { blob: Blob; mimeType: string; thumbnailDataUrl?: string }) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(objectUrl);
      resolve(res);
    };

    const timer = setTimeout(() => {
      finish({ blob: file, mimeType: inferMimeType(file.name, file.type, 'image') });
    }, 8000);

    img.onload = () => {
      clearTimeout(timer);
      try {
        const origW = img.naturalWidth || img.width;
        const origH = img.naturalHeight || img.height;
        if (!origW || !origH) {
          finish({ blob: file, mimeType: inferMimeType(file.name, file.type, 'image') });
          return;
        }

        // Generate fast tiny thumbnail (~10-20KB) for instant form/card previews
        let thumbnailDataUrl: string | undefined;
        try {
          const thumbMax = 280;
          const thumbScale = Math.min(1, thumbMax / Math.max(origW, origH));
          const thumbCanvas = document.createElement('canvas');
          thumbCanvas.width = Math.max(1, Math.round(origW * thumbScale));
          thumbCanvas.height = Math.max(1, Math.round(origH * thumbScale));
          const tCtx = thumbCanvas.getContext('2d');
          if (tCtx) {
            tCtx.drawImage(img, 0, 0, thumbCanvas.width, thumbCanvas.height);
            const candidate = thumbCanvas.toDataURL('image/jpeg', 0.72);
            if (candidate.length <= 60_000) {
              thumbnailDataUrl = candidate;
            }
          }
        } catch {
          // Thumbnail is optional
        }

        // If original image is already small (<= 380KB) and reasonable dimensions, keep original quality
        const MAX_DIM = 1600;
        if (file.size <= 380 * 1024 && origW <= MAX_DIM && origH <= MAX_DIM) {
          finish({
            blob: file,
            mimeType: inferMimeType(file.name, file.type, 'image'),
            thumbnailDataUrl,
          });
          return;
        }

        // Resize / compress to crisp HD JPEG
        const scale = Math.min(1, MAX_DIM / Math.max(origW, origH));
        const targetW = Math.max(1, Math.round(origW * scale));
        const targetH = Math.max(1, Math.round(origH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish({
            blob: file,
            mimeType: inferMimeType(file.name, file.type, 'image'),
            thumbnailDataUrl,
          });
          return;
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        canvas.toBlob(
          (compressed) => {
            if (compressed && compressed.size > 0 && compressed.size < file.size) {
              finish({ blob: compressed, mimeType: 'image/jpeg', thumbnailDataUrl });
            } else {
              finish({
                blob: file,
                mimeType: inferMimeType(file.name, file.type, 'image'),
                thumbnailDataUrl,
              });
            }
          },
          'image/jpeg',
          0.84
        );
      } catch {
        finish({ blob: file, mimeType: inferMimeType(file.name, file.type, 'image') });
      }
    };

    img.onerror = () => {
      clearTimeout(timer);
      finish({ blob: file, mimeType: inferMimeType(file.name, file.type, 'image') });
    };

    img.src = objectUrl;
  });
}

function padChunkId(index: number): string {
  return `chunk_${String(index).padStart(4, '0')}`;
}

/**
 * Uploads ANY photo, video, audio, or document directly to Firestore chunked storage.
 * Works 100% universally across AI Studio, Cloud Run, Vercel, Firebase Hosting, Netlify, mobile & desktop.
 */
export async function uploadMediaToFirestore(
  file: File,
  onProgress?: (pct: number) => void
): Promise<UploadedMediaResult> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Sessão expirada. Faça login novamente para enviar arquivos.');
  }

  const category = detectMediaCategory(file.name, file.type);
  if (onProgress) onProgress(5);

  let uploadBlob: Blob = file;
  let mimeType = inferMimeType(file.name, file.type, category);
  let thumbnailDataUrl: string | undefined;

  if (category === 'image') {
    const prepared = await prepareImageForUpload(file);
    uploadBlob = prepared.blob;
    mimeType = prepared.mimeType;
    thumbnailDataUrl = prepared.thumbnailDataUrl;
  }

  if (uploadBlob.size === 0) {
    throw new Error('O arquivo selecionado está vazio (0 bytes).');
  }

  if (uploadBlob.size > MAX_FIRESTORE_MEDIA_SIZE) {
    throw new Error(
      `O arquivo (${(uploadBlob.size / 1024 / 1024).toFixed(1)}MB) ultrapassa o limite de 50MB para envio direto na nuvem.`
    );
  }

  const totalChunks = Math.max(1, Math.ceil(uploadBlob.size / CHUNK_BYTES));
  const mediaId = `media_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const safeName = file.name.slice(0, 300) || 'arquivo';
  const safeMime = mimeType.slice(0, 120) || 'application/octet-stream';

  // 1. Create parent metadata document FIRST so chunk security rules pass immediately
  await setDoc(doc(db, 'whatsapp_media', mediaId), {
    name: safeName,
    mimeType: safeMime,
    category,
    size: uploadBlob.size,
    totalChunks,
    createdBy: uid,
    createdAt: Date.now(),
  });

  if (onProgress) onProgress(10);

  // 2. Upload chunks in parallel batches with automatic retry
  const CONCURRENCY = 4;
  let completedChunks = 0;

  const uploadSingleChunk = async (index: number) => {
    const start = index * CHUNK_BYTES;
    const end = Math.min(start + CHUNK_BYTES, uploadBlob.size);
    const slice = uploadBlob.slice(start, end);
    const buffer = await slice.arrayBuffer();
    const base64 = uint8ArrayToBase64(new Uint8Array(buffer));

    let lastErr: any = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await setDoc(doc(db, 'whatsapp_media', mediaId, 'chunks', padChunkId(index)), {
          index,
          data: base64,
          createdBy: uid,
        });
        completedChunks++;
        if (onProgress) {
          const pct = Math.min(99, 10 + Math.round((completedChunks / totalChunks) * 89));
          onProgress(pct);
        }
        return;
      } catch (err: any) {
        lastErr = err;
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, 400 * attempt));
        }
      }
    }
    throw lastErr || new Error(`Falha ao gravar parte ${index + 1}/${totalChunks}`);
  };

  try {
    for (let i = 0; i < totalChunks; i += CONCURRENCY) {
      const batch: Promise<void>[] = [];
      for (let j = i; j < Math.min(i + CONCURRENCY, totalChunks); j++) {
        batch.push(uploadSingleChunk(j));
      }
      await Promise.all(batch);
    }
  } catch (err) {
    // Best-effort cleanup if upload was interrupted
    deleteMediaFromFirestore(mediaId).catch(() => {});
    throw err;
  }

  // 3. Cache local blob URL immediately for zero-latency preview/playback
  const localBlobUrl = URL.createObjectURL(uploadBlob);
  mediaBlobCache.set(mediaId, {
    blobUrl: localBlobUrl,
    mimeType: safeMime,
    name: safeName,
    size: uploadBlob.size,
  });

  if (onProgress) onProgress(100);

  return {
    mediaId,
    url: `media://${mediaId}`,
    name: safeName,
    type: category,
    mimeType: safeMime,
    size: uploadBlob.size,
    ...(thumbnailDataUrl ? { dataUrl: thumbnailDataUrl } : {}),
  };
}

/**
 * Loads a cloud-stored photo, video, audio, or document from Firestore and returns a playable/downloadable Blob URL.
 */
export async function loadMediaFromFirestore(
  mediaId: string,
  onProgress?: (pct: number) => void
): Promise<LoadedMedia> {
  const cached = mediaBlobCache.get(mediaId);
  if (cached) {
    if (onProgress) onProgress(100);
    return cached;
  }

  const existingPromise = inFlightLoads.get(mediaId);
  if (existingPromise) {
    return existingPromise;
  }

  const loadPromise = (async (): Promise<LoadedMedia> => {
    try {
      if (onProgress) onProgress(5);
      const metaSnap = await getDoc(doc(db, 'whatsapp_media', mediaId));
      if (!metaSnap.exists()) {
        throw new Error('Arquivo não encontrado na nuvem.');
      }

      const meta = metaSnap.data() as {
        name: string;
        mimeType: string;
        size: number;
        totalChunks: number;
      };

      const totalChunks = Math.max(1, Number(meta.totalChunks) || 1);
      const byteParts: Uint8Array[] = new Array(totalChunks);
      let loadedCount = 0;

      const FETCH_BATCH = 5;
      for (let i = 0; i < totalChunks; i += FETCH_BATCH) {
        const batchPromises: Promise<void>[] = [];
        for (let j = i; j < Math.min(i + FETCH_BATCH, totalChunks); j++) {
          batchPromises.push(
            (async (idx: number) => {
              let lastErr: any;
              for (let attempt = 1; attempt <= 2; attempt++) {
                try {
                  const snap = await getDoc(
                    doc(db, 'whatsapp_media', mediaId, 'chunks', padChunkId(idx))
                  );
                  if (!snap.exists()) {
                    throw new Error(`Parte ${idx + 1}/${totalChunks} ausente.`);
                  }
                  const chunkData = snap.data() as { data: string };
                  byteParts[idx] = base64ToUint8Array(chunkData.data);
                  loadedCount++;
                  if (onProgress) {
                    const pct = Math.min(99, 10 + Math.round((loadedCount / totalChunks) * 89));
                    onProgress(pct);
                  }
                  return;
                } catch (e) {
                  lastErr = e;
                  if (attempt < 2) await new Promise((r) => setTimeout(r, 300));
                }
              }
              throw lastErr;
            })(j)
          );
        }
        await Promise.all(batchPromises);
      }

      const blob = new Blob(byteParts as BlobPart[], {
        type: meta.mimeType || 'application/octet-stream',
      });
      const blobUrl = URL.createObjectURL(blob);
      const loaded: LoadedMedia = {
        blobUrl,
        mimeType: meta.mimeType || 'application/octet-stream',
        name: meta.name || 'arquivo',
        size: meta.size || blob.size,
      };
      mediaBlobCache.set(mediaId, loaded);
      if (onProgress) onProgress(100);
      return loaded;
    } finally {
      inFlightLoads.delete(mediaId);
    }
  })();

  inFlightLoads.set(mediaId, loadPromise);
  return loadPromise;
}

export async function deleteMediaFromFirestore(mediaId: string): Promise<void> {
  try {
    const chunksSnap = await getDocs(collection(db, 'whatsapp_media', mediaId, 'chunks'));
    await Promise.all(chunksSnap.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
    await deleteDoc(doc(db, 'whatsapp_media', mediaId)).catch(() => {});
  } catch {
    // Best-effort cleanup
  }
}
