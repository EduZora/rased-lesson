/**
 * «راصد الحصة» — Media Validation, Clean MIME Detection & Duration Extraction
 * Correctly distinguishes audio-only vs video `.webm` files and strips `;codecs=...`
 * for Gemini Files API & `gemini-transcribe-1` compatibility.
 */

export const SUPPORTED_AUDIO_EXTENSIONS = Object.freeze([
  'mp3',
  'm4a',
  'wav',
  'aac',
  'ogg',
  'flac',
  'opus',
  'webm',
]);

export const SUPPORTED_VIDEO_EXTENSIONS = Object.freeze([
  'mp4',
  'mov',
  'm4v',
  'avi',
  '3gp',
  'webm',
]);

export const SUPPORTED_EXTENSIONS = Object.freeze(
  Array.from(new Set([...SUPPORTED_AUDIO_EXTENSIONS, ...SUPPORTED_VIDEO_EXTENSIONS]))
);

export const MAX_GEMINI_FILE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

const EXTENSION_MIME_MAP = Object.freeze({
  mp3: 'audio/mp3',
  m4a: 'audio/m4a',
  wav: 'audio/wav',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  opus: 'audio/opus',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
  avi: 'video/x-msvideo',
  '3gp': 'video/3gpp',
});

const MIME_ALIAS_MAP = Object.freeze({
  'audio/x-m4a': 'audio/m4a',
  'audio/mp4': 'audio/m4a',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/x-flac': 'audio/flac',
  'audio/x-mp3': 'audio/mp3',
  'audio/x-ogg': 'audio/ogg',
  'audio/x-aac': 'audio/aac',
  'video/x-m4v': 'video/mp4',
  'video/mov': 'video/quicktime',
});

/**
 * Strips codec parameters (e.g. `audio/webm;codecs=opus` -> `audio/webm`)
 * and normalizes common browser/OS MIME aliases.
 */
export function stripMimeCodecs(mime) {
  if (typeof mime !== 'string') return '';
  const base = mime.replace(/[\r\n][\s\S]*$/, '').split(';')[0].trim().toLowerCase();
  if (!base) return '';
  return MIME_ALIAS_MAP[base] || base;
}

/**
 * Extracts lowercase extension without leading dot.
 */
export function getFileExtension(fileName) {
  if (typeof fileName !== 'string') return '';
  const clean = fileName.trim().split('?')[0].split('#')[0];
  const lastDot = clean.lastIndexOf('.');
  if (lastDot < 0 || lastDot === clean.length - 1) return '';
  return clean.substring(lastDot + 1).toLowerCase();
}

/**
 * Returns true if the MIME type (after codec stripping) represents video.
 */
export function isVideoMime(mime) {
  return stripMimeCodecs(mime).startsWith('video/');
}

/**
 * Formats byte count into readable Arabic units.
 */
export function formatFileSize(bytes) {
  const safe = Number(bytes);
  if (!Number.isFinite(safe) || safe <= 0) return '0 بايت';
  if (safe < 1024) return `${Math.round(safe)} بايت`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} ك.ب`;
  if (safe < 1024 * 1024 * 1024) return `${(safe / (1024 * 1024)).toFixed(1)} م.ب`;
  return `${(safe / (1024 * 1024 * 1024)).toFixed(2)} غ.ب`;
}

/**
 * Synchronously detects a clean Gemini-compatible MIME type for a File/Blob.
 * Properly distinguishes audio-only `audio/webm` vs video `video/webm` from explicit MIME.
 */
export function detectCleanMimeType(file, blob) {
  const fileMime = stripMimeCodecs(file?.type || '');
  const blobMime = stripMimeCodecs(blob?.type || '');
  const ext = getFileExtension(file?.name || '');

  // Explicit MIME on file or blob takes precedence for `.webm` and media files
  if (ext === 'webm') {
    if (fileMime === 'video/webm' || blobMime === 'video/webm') return 'video/webm';
    if (fileMime === 'audio/webm' || blobMime === 'audio/webm') return 'audio/webm';
    // Fallback when MIME is missing/generic: check obvious audio filename hints
    const lowerName = String(file?.name || '').toLowerCase();
    if (
      lowerName.includes('audio') ||
      lowerName.includes('voice') ||
      lowerName.includes('record') ||
      lowerName.includes('mic')
    ) {
      return 'audio/webm';
    }
    return 'audio/webm';
  }

  if (fileMime && (fileMime.startsWith('audio/') || fileMime.startsWith('video/'))) {
    // Prefer audio/m4a when extension explicitly marks audio container
    if (ext === 'm4a') return 'audio/m4a';
    return fileMime;
  }

  if (blobMime && (blobMime.startsWith('audio/') || blobMime.startsWith('video/'))) {
    if (ext === 'm4a') return 'audio/m4a';
    return blobMime;
  }

  if (ext && EXTENSION_MIME_MAP[ext]) {
    return EXTENSION_MIME_MAP[ext];
  }

  return 'audio/webm';
}

/**
 * Validates a user-selected media File/Blob before upload or analysis.
 * Returns `{ ok, error, ext, mimeType, isVideo }`.
 */
export function validateMediaFile(file) {
  if (!file || typeof file !== 'object') {
    return {
      ok: false,
      error: 'يرجى اختيار ملف صوتي أو مرئي.',
      ext: '',
      mimeType: '',
      isVideo: false,
    };
  }

  const size = Number(file.size);
  if (!Number.isFinite(size) || size <= 0) {
    return {
      ok: false,
      error: 'الملف المحدد فارغ (0 بايت). يرجى اختيار ملف صالح.',
      ext: getFileExtension(file.name),
      mimeType: stripMimeCodecs(file.type),
      isVideo: false,
    };
  }

  if (size > MAX_GEMINI_FILE_BYTES) {
    return {
      ok: false,
      error: 'حجم الملف يتجاوز الحد الأقصى المسموح به في Gemini Files API (2 غيغابايت).',
      ext: getFileExtension(file.name),
      mimeType: stripMimeCodecs(file.type),
      isVideo: false,
    };
  }

  const ext = getFileExtension(file.name);
  const rawCleanMime = stripMimeCodecs(file.type);
  const hasSupportedExt = ext && SUPPORTED_EXTENSIONS.includes(ext);
  const hasSupportedMime =
    rawCleanMime.startsWith('audio/') || rawCleanMime.startsWith('video/');

  if (ext && !hasSupportedExt) {
    return {
      ok: false,
      error: `صيغة الملف (.${ext}) غير مدعومة. الصيغ المدعومة: MP3, M4A, WAV, AAC, OGG, FLAC, OPUS, WebM, MP4, MOV, M4V, AVI, 3GP.`,
      ext,
      mimeType: rawCleanMime,
      isVideo: false,
    };
  }

  if (!hasSupportedExt && !hasSupportedMime) {
    return {
      ok: false,
      error:
        'تعذّر التحقق من صيغة الملف. يُرجى اختيار ملف صوت أو فيديو مدعوم (مثل MP3 أو M4A أو WAV أو MP4 أو WebM).',
      ext,
      mimeType: rawCleanMime,
      isVideo: false,
    };
  }

  const mimeType = detectCleanMimeType(file, null);
  return {
    ok: true,
    error: '',
    ext,
    mimeType,
    isVideo: isVideoMime(mimeType),
  };
}

/**
 * Inspects a browser media File/Blob via a temporary `<video>`/`<audio>` element.
 * Returns `{ durationSeconds, mimeType, isVideo }` — safely resolves defaults outside browser DOM.
 */
export async function inspectMediaMetadata(fileOrBlob, { fallbackMime = '', timeoutMs = 4500 } = {}) {
  const initialMime = stripMimeCodecs(fallbackMime || fileOrBlob?.type || '') || detectCleanMimeType(fileOrBlob, fileOrBlob);
  const ext = getFileExtension(fileOrBlob?.name || '');

  if (
    !fileOrBlob ||
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return {
      durationSeconds: 0,
      mimeType: initialMime,
      isVideo: isVideoMime(initialMime),
    };
  }

  const shouldProbeVideo = isVideoMime(initialMime) || ext === 'webm';
  const el = document.createElement(shouldProbeVideo ? 'video' : 'audio');
  el.preload = 'metadata';
  el.muted = true;

  let objectUrl = '';
  try {
    objectUrl = URL.createObjectURL(fileOrBlob);
  } catch (_err) {
    return {
      durationSeconds: 0,
      mimeType: initialMime,
      isVideo: isVideoMime(initialMime),
    };
  }

  return new Promise((resolve) => {
    let done = false;
    let timer = null;

    const finish = (result) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      el.onloadedmetadata = null;
      el.onerror = null;
      try {
        el.removeAttribute('src');
        el.load();
      } catch (_ignore) {
        // Ignore cleanup errors
      }
      try {
        URL.revokeObjectURL(objectUrl);
      } catch (_ignore) {
        // Ignore revoke errors
      }
      resolve(result);
    };

    timer = setTimeout(() => {
      finish({
        durationSeconds: 0,
        mimeType: initialMime,
        isVideo: isVideoMime(initialMime),
      });
    }, timeoutMs);

    el.onloadedmetadata = () => {
      const dur = Number(el.duration);
      const durationSeconds = Number.isFinite(dur) && dur > 0 ? Math.round(dur) : 0;
      let resolvedMime = initialMime;

      if (ext === 'webm' || initialMime === 'video/webm' || initialMime === 'audio/webm') {
        // Distinguish audio-only WebM vs true video WebM by decoded frame dimensions
        const width = Number(el.videoWidth) || 0;
        const height = Number(el.videoHeight) || 0;
        resolvedMime = width > 0 || height > 0 ? 'video/webm' : 'audio/webm';
      }

      finish({
        durationSeconds,
        mimeType: resolvedMime,
        isVideo: isVideoMime(resolvedMime),
      });
    };

    el.onerror = () => {
      finish({
        durationSeconds: 0,
        mimeType: initialMime,
        isVideo: isVideoMime(initialMime),
      });
    };

    el.src = objectUrl;
  });
}

/**
 * Extracts media duration in integer seconds (returns `0` safely if unreadable or outside browser).
 */
export async function extractMediaDuration(fileOrBlob, opts = {}) {
  const meta = await inspectMediaMetadata(fileOrBlob, opts);
  return meta.durationSeconds;
}
