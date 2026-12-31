/**
 * «راصد الحصة» — Local-First Storage Service
 * IndexedDB (`rased_lesson_db`) for lessons & media Blobs + localStorage/sessionStorage
 * for settings & BYOK API key + non-destructive sample restore + backup import/export.
 */

import {
  createBackupEnvelope,
  normalizeLesson,
  normalizeSettings,
  validateBackupEnvelope,
} from '../models/schema.js';
import { buildSampleLessons } from '../data/sampleLessons.js';

export const DB_NAME = 'rased_lesson_db';
export const DB_VERSION = 1;
export const LESSONS_STORE = 'lessons';
export const MEDIA_STORE = 'media';
export const SETTINGS_KEY = 'rased_settings_v1';
export const SESSION_API_KEY = 'rased_api_key_session';
export const API_KEY_STORAGE_VERSION_KEY = 'rased_api_key_storage_version';
const API_KEY_STORAGE_VERSION = '2';
export const THEME_KEY = 'rased_theme';

// In-memory fallbacks for restricted private mode, quota denial, or Node.js tests.
const memoryLessons = new Map();
const memoryMedia = new Map();
const memoryLocalStorage = new Map();
const memorySessionStorage = new Map();

let _dbPromise = null;
let _useMemoryDb = false;
let _warnedMemoryDb = false;

function warnMemoryFallback(reason) {
  if (_warnedMemoryDb) return;
  _warnedMemoryDb = true;
  if (typeof console !== 'undefined' && typeof console.warn === 'function') {
    console.warn(`[rased storage] تعذّر استخدام IndexedDB؛ سيتم استخدام الذاكرة المؤقتة: ${reason}`);
  }
}

function getWebStorage(kind) {
  try {
    const candidate = kind === 'session' ? globalThis.sessionStorage : globalThis.localStorage;
    if (!candidate) return null;
    const probeKey = '__rased_storage_probe__';
    candidate.setItem(probeKey, '1');
    candidate.removeItem(probeKey);
    return candidate;
  } catch (_err) {
    return null;
  }
}

function readStorageItem(kind, key) {
  const store = getWebStorage(kind);
  if (store) {
    try {
      return store.getItem(key);
    } catch (_err) {
      // Fallback below
    }
  }
  const map = kind === 'session' ? memorySessionStorage : memoryLocalStorage;
  return map.has(key) ? map.get(key) : null;
}

function writeStorageItem(kind, key, value) {
  const store = getWebStorage(kind);
  if (store) {
    try {
      store.setItem(key, String(value));
      return;
    } catch (_err) {
      // Fallback below
    }
  }
  const map = kind === 'session' ? memorySessionStorage : memoryLocalStorage;
  map.set(key, String(value));
}

function removeStorageItem(kind, key) {
  const store = getWebStorage(kind);
  if (store) {
    try {
      store.removeItem(key);
    } catch (_err) {
      // Ignore removal error
    }
  }
  const map = kind === 'session' ? memorySessionStorage : memoryLocalStorage;
  map.delete(key);
}

function sortLessonsNewestFirst(lessons) {
  return [...lessons].sort((a, b) => {
    const ta = Date.parse(a?.createdAt || '') || 0;
    const tb = Date.parse(b?.createdAt || '') || 0;
    return tb - ta;
  });
}

function openDatabase() {
  if (_useMemoryDb) {
    return Promise.resolve(null);
  }
  if (_dbPromise) {
    return _dbPromise;
  }
  let idb = null;
  try {
    idb = globalThis.indexedDB;
  } catch (_err) {
    idb = null;
  }
  if (!idb) {
    _useMemoryDb = true;
    warnMemoryFallback('indexedDB غير متوفر في هذه البيئة');
    return Promise.resolve(null);
  }

  _dbPromise = new Promise((resolve) => {
    let settled = false;
    const fallback = (reason) => {
      if (settled) return;
      settled = true;
      _useMemoryDb = true;
      _dbPromise = null;
      warnMemoryFallback(reason);
      resolve(null);
    };

    try {
      const request = idb.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(LESSONS_STORE)) {
          db.createObjectStore(LESSONS_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(MEDIA_STORE)) {
          db.createObjectStore(MEDIA_STORE, { keyPath: 'id' });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          try {
            db.close();
          } catch (_err) {
            // Ignore close errors
          }
          _dbPromise = null;
        };
        if (!settled) {
          settled = true;
          resolve(db);
        }
      };

      request.onerror = () => {
        fallback(request.error?.message || 'رفض فتح قاعدة البيانات');
      };

      request.onblocked = () => {
        fallback('قاعدة البيانات محجوزة من تبويب آخر');
      };
    } catch (err) {
      fallback(err?.message || 'استثناء غير متوقع');
    }
  });

  return _dbPromise;
}

function runTx(db, storeNames, mode, executor) {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(storeNames, mode);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error('فشلت عملية قاعدة البيانات المحلية.'));
      tx.onabort = () => reject(tx.error || new Error('أُلغيت عملية قاعدة البيانات المحلية.'));
      const maybePromise = executor(tx);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise
          .then((val) => {
            result = val;
          })
          .catch((err) => {
            try {
              tx.abort();
            } catch (_ignore) {
              // Ignore
            }
            reject(err);
          });
      } else {
        result = maybePromise;
      }
    } catch (err) {
      reject(err);
    }
  });
}

function requestToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('فشل طلب IndexedDB.'));
  });
}

/**
 * Initializes local storage backend (IndexedDB or safe in-memory fallback).
 */
export async function initStorage() {
  const db = await openDatabase();
  return {
    ok: true,
    backend: db ? 'indexeddb' : 'memory',
  };
}

/**
 * Loads all stored lessons, normalized and sorted newest-first.
 */
export async function loadLessons() {
  const db = await openDatabase();
  if (!db) {
    return sortLessonsNewestFirst(
      Array.from(memoryLessons.values()).map((raw) => normalizeLesson(raw))
    );
  }

  const rows = await runTx(db, [LESSONS_STORE], 'readonly', (tx) =>
    requestToPromise(tx.objectStore(LESSONS_STORE).getAll())
  );
  const safeRows = Array.isArray(rows) ? rows : [];
  return sortLessonsNewestFirst(safeRows.map((raw) => normalizeLesson(raw)));
}

/**
 * Normalizes and persists a single lesson.
 */
export async function saveLesson(lesson) {
  const normalized = normalizeLesson(lesson);
  const db = await openDatabase();
  if (!db) {
    memoryLessons.set(normalized.id, normalized);
    return normalized;
  }

  await runTx(db, [LESSONS_STORE], 'readwrite', (tx) => {
    tx.objectStore(LESSONS_STORE).put(normalized);
  });
  return normalized;
}

/**
 * Normalizes and persists multiple lessons in a single transaction.
 */
export async function saveLessonsBatch(lessons) {
  if (!Array.isArray(lessons) || lessons.length === 0) return [];
  const normalizedList = lessons.map((lesson) => normalizeLesson(lesson));
  const db = await openDatabase();
  if (!db) {
    for (const item of normalizedList) {
      memoryLessons.set(item.id, item);
    }
    return normalizedList;
  }

  await runTx(db, [LESSONS_STORE], 'readwrite', (tx) => {
    const store = tx.objectStore(LESSONS_STORE);
    for (const item of normalizedList) {
      store.put(item);
    }
  });
  return normalizedList;
}

/**
 * Deletes a lesson by ID.
 */
export async function deleteLesson(id) {
  const cleanId = typeof id === 'string' ? id.trim() : '';
  if (!cleanId) return false;
  const db = await openDatabase();
  if (!db) {
    return memoryLessons.delete(cleanId);
  }

  await runTx(db, [LESSONS_STORE], 'readwrite', (tx) => {
    tx.objectStore(LESSONS_STORE).delete(cleanId);
  });
  return true;
}

/**
 * Deletes all stored lessons and associated media Blobs.
 */
export async function deleteAllLessons() {
  const db = await openDatabase();
  if (!db) {
    memoryLessons.clear();
    memoryMedia.clear();
    return true;
  }

  await runTx(db, [LESSONS_STORE, MEDIA_STORE], 'readwrite', (tx) => {
    tx.objectStore(LESSONS_STORE).clear();
    tx.objectStore(MEDIA_STORE).clear();
  });
  return true;
}

/**
 * Saves an audio/video Blob with metadata into the `media` store.
 */
export async function saveMediaBlob(id, blob, meta = {}) {
  const cleanId = typeof id === 'string' ? id.trim() : '';
  if (!cleanId || !blob) {
    throw new Error('معرّف الوسائط أو محتوى الملف غير صالح.');
  }

  const record = {
    id: cleanId,
    blob,
    mimeType: String(meta.mimeType || blob.type || 'application/octet-stream').trim(),
    fileName: String(meta.fileName || cleanId).trim(),
    size: Number.isFinite(Number(meta.size)) ? Number(meta.size) : Number(blob.size) || 0,
    createdAt: meta.createdAt || new Date().toISOString(),
  };

  const db = await openDatabase();
  if (!db) {
    memoryMedia.set(cleanId, record);
    return record;
  }

  await runTx(db, [MEDIA_STORE], 'readwrite', (tx) => {
    tx.objectStore(MEDIA_STORE).put(record);
  });
  return record;
}

/**
 * Retrieves a stored media record `{ id, blob, mimeType, fileName, size, createdAt }` or `null`.
 */
export async function getMediaBlob(id) {
  const cleanId = typeof id === 'string' ? id.trim() : '';
  if (!cleanId) return null;
  const db = await openDatabase();
  if (!db) {
    return memoryMedia.get(cleanId) || null;
  }

  const record = await runTx(db, [MEDIA_STORE], 'readonly', (tx) =>
    requestToPromise(tx.objectStore(MEDIA_STORE).get(cleanId))
  );
  return record || null;
}

/**
 * Deletes a stored media record by ID.
 */
export async function deleteMediaBlob(id) {
  const cleanId = typeof id === 'string' ? id.trim() : '';
  if (!cleanId) return false;
  const db = await openDatabase();
  if (!db) {
    return memoryMedia.delete(cleanId);
  }

  await runTx(db, [MEDIA_STORE], 'readwrite', (tx) => {
    tx.objectStore(MEDIA_STORE).delete(cleanId);
  });
  return true;
}

/**
 * Removes media records not referenced by any lesson ID in `validMediaIds`.
 * If `validMediaIds` is omitted, derives valid IDs from stored lessons automatically.
 */
export async function cleanupOrphanedMedia(validMediaIds) {
  let validSet;
  if (validMediaIds instanceof Set) {
    validSet = validMediaIds;
  } else if (Array.isArray(validMediaIds)) {
    validSet = new Set(validMediaIds.filter((x) => typeof x === 'string' && x.trim()));
  } else {
    const lessons = await loadLessons();
    validSet = new Set(lessons.map((l) => l.mediaId).filter(Boolean));
  }

  const db = await openDatabase();
  if (!db) {
    let removedCount = 0;
    let freedBytes = 0;
    for (const [id, rec] of Array.from(memoryMedia.entries())) {
      if (!validSet.has(id)) {
        freedBytes += Number(rec?.size || rec?.blob?.size || 0);
        memoryMedia.delete(id);
        removedCount += 1;
      }
    }
    return {
      removedCount,
      freedBytes,
      remainingCount: memoryMedia.size,
    };
  }

  const allMedia = await runTx(db, [MEDIA_STORE], 'readonly', (tx) =>
    requestToPromise(tx.objectStore(MEDIA_STORE).getAll())
  );
  const items = Array.isArray(allMedia) ? allMedia : [];
  const orphaned = items.filter((rec) => rec && !validSet.has(rec.id));
  if (orphaned.length === 0) {
    return { removedCount: 0, freedBytes: 0, remainingCount: items.length };
  }

  let freedBytes = 0;
  await runTx(db, [MEDIA_STORE], 'readwrite', (tx) => {
    const store = tx.objectStore(MEDIA_STORE);
    for (const rec of orphaned) {
      freedBytes += Number(rec?.size || rec?.blob?.size || 0);
      store.delete(rec.id);
    }
  });

  return {
    removedCount: orphaned.length,
    freedBytes,
    remainingCount: items.length - orphaned.length,
  };
}

/**
 * Returns browser storage quota usage combined with exact lesson & media store metrics.
 */
export async function getStorageEstimate() {
  let usedBytes = 0;
  let quotaBytes = 0;

  if (
    typeof navigator !== 'undefined' &&
    navigator.storage &&
    typeof navigator.storage.estimate === 'function'
  ) {
    try {
      const est = await navigator.storage.estimate();
      usedBytes = Number(est?.usage) || 0;
      quotaBytes = Number(est?.quota) || 0;
    } catch (_err) {
      // Non-fatal; fallback to exact store calculations
    }
  }

  const db = await openDatabase();
  let lessonCount = 0;
  let mediaCount = 0;
  let mediaBytes = 0;

  if (!db) {
    lessonCount = memoryLessons.size;
    mediaCount = memoryMedia.size;
    for (const rec of memoryMedia.values()) {
      mediaBytes += Number(rec?.size || rec?.blob?.size || 0);
    }
  } else {
    const stats = await runTx(db, [LESSONS_STORE, MEDIA_STORE], 'readonly', async (tx) => {
      const [lessonsRows, mediaRows] = await Promise.all([
        requestToPromise(tx.objectStore(LESSONS_STORE).count()),
        requestToPromise(tx.objectStore(MEDIA_STORE).getAll()),
      ]);
      return { lessonsRows, mediaRows };
    });
    lessonCount = Number(stats.lessonsRows) || 0;
    const mediaList = Array.isArray(stats.mediaRows) ? stats.mediaRows : [];
    mediaCount = mediaList.length;
    for (const rec of mediaList) {
      mediaBytes += Number(rec?.size || rec?.blob?.size || 0);
    }
  }

  if (usedBytes === 0 && mediaBytes > 0) {
    usedBytes = mediaBytes;
  }

  return {
    usedBytes,
    quotaBytes,
    lessonCount,
    mediaCount,
    mediaBytes,
  };
}

/**
 * Loads normalized application settings.
 * Respects `rememberApiKey`:
 *  - true  -> reads apiKey from localStorage settings
 *  - false -> reads apiKey strictly from sessionStorage
 */
export function loadSettings() {
  let rawObj = {};
  const rawStr = readStorageItem('local', SETTINGS_KEY);
  if (rawStr) {
    try {
      const parsed = JSON.parse(rawStr);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        rawObj = parsed;
      }
    } catch (_err) {
      rawObj = {};
    }
  }

  // Migrate legacy installations: the former default stored keys in localStorage
  // without explicit consent. Move a legacy key to this session only, remove it
  // from persistent settings, and require users to opt in again to device memory.
  const storageVersion = readStorageItem('local', API_KEY_STORAGE_VERSION_KEY);
  if (storageVersion !== API_KEY_STORAGE_VERSION) {
    const legacyKey = String(rawObj.apiKey || '').trim();
    rawObj = { ...rawObj, apiKey: '', rememberApiKey: false };
    writeStorageItem('local', SETTINGS_KEY, JSON.stringify(rawObj));
    if (legacyKey && !readStorageItem('session', SESSION_API_KEY)) {
      writeStorageItem('session', SESSION_API_KEY, legacyKey);
    }
    writeStorageItem('local', API_KEY_STORAGE_VERSION_KEY, API_KEY_STORAGE_VERSION);
  }

  const normalized = normalizeSettings(rawObj);
  if (!normalized.rememberApiKey) {
    const sessionKey = readStorageItem('session', SESSION_API_KEY) || '';
    normalized.apiKey = String(sessionKey).trim();
  }

  return normalized;
}

/**
 * Saves application settings, enforcing API key storage location and syncing anti-FOUC theme.
 */
export function saveSettings(settings) {
  const normalized = normalizeSettings(settings);

  // Sync standalone theme key for anti-FOUC bootstrap script.
  writeStorageItem('local', THEME_KEY, normalized.theme);
  writeStorageItem('local', API_KEY_STORAGE_VERSION_KEY, API_KEY_STORAGE_VERSION);

  if (normalized.rememberApiKey) {
    writeStorageItem('local', SETTINGS_KEY, JSON.stringify(normalized));
    removeStorageItem('session', SESSION_API_KEY);
  } else {
    const persisted = { ...normalized, apiKey: '' };
    writeStorageItem('local', SETTINGS_KEY, JSON.stringify(persisted));
    if (normalized.apiKey) {
      writeStorageItem('session', SESSION_API_KEY, normalized.apiKey);
    } else {
      removeStorageItem('session', SESSION_API_KEY);
    }
  }

  return normalized;
}

/**
 * Clears the stored Gemini API key from both localStorage and sessionStorage.
 */
export function clearApiKey() {
  removeStorageItem('session', SESSION_API_KEY);
  const current = loadSettings();
  return saveSettings({ ...current, apiKey: '' });
}

/**
 * Restores built-in sample lessons.
 * NON-DESTRUCTIVE by default (`overwrite = false`): inserts only missing sample IDs
 * so user edits, renames, notes, ratings, and checked items are never silently overwritten.
 */
export async function restoreSampleLessons(currentLessons, { overwrite = false } = {}) {
  const existingList = Array.isArray(currentLessons)
    ? currentLessons.map((item) => normalizeLesson(item))
    : await loadLessons();

  const existingById = new Map(existingList.map((lesson) => [lesson.id, lesson]));
  const samples = buildSampleLessons();

  const toPersist = [];
  let addedCount = 0;
  let skippedCount = 0;

  for (const sample of samples) {
    const exists = existingById.has(sample.id);
    if (exists && !overwrite) {
      skippedCount += 1;
      continue;
    }
    existingById.set(sample.id, sample);
    toPersist.push(sample);
    addedCount += 1;
  }

  if (toPersist.length > 0) {
    await saveLessonsBatch(toPersist);
  }

  const mergedLessons = sortLessonsNewestFirst(Array.from(existingById.values()));
  return {
    lessons: mergedLessons,
    addedCount,
    skippedCount,
  };
}

/**
 * Builds a portable JSON backup envelope (STRICTLY excludes `apiKey`).
 */
export function exportBackupData(lessons, settings) {
  const envelope = createBackupEnvelope(lessons, settings);
  // Defense-in-depth: guarantee no apiKey appears in settings envelope
  if (envelope.settings && 'apiKey' in envelope.settings) {
    delete envelope.settings.apiKey;
  }
  const dateStamp = new Date().toISOString().substring(0, 10);
  return {
    envelope,
    jsonString: JSON.stringify(envelope, null, 2),
    fileName: `rased-backup-${dateStamp}.json`,
  };
}

/**
 * Validates and imports a backup envelope JSON or single Flutter/Web Lesson JSON.
 * `mode`: `'merge'` (default) or `'replace'`.
 */
export async function importBackupData(
  rawJsonOrObj,
  currentLessons,
  { mode = 'merge' } = {}
) {
  let parsed = rawJsonOrObj;
  if (typeof rawJsonOrObj === 'string') {
    try {
      parsed = JSON.parse(rawJsonOrObj);
    } catch (_err) {
      throw new Error('تعذّر قراءة ملف JSON. تأكد من سلامة تنسيق الملف.');
    }
  }

  const validation = validateBackupEnvelope(parsed);
  if (!validation.ok) {
    throw new Error(validation.error || 'ملف النسخة الاحتياطية غير صالح.');
  }

  const existingList = Array.isArray(currentLessons)
    ? currentLessons.map((item) => normalizeLesson(item))
    : await loadLessons();

  if (mode === 'replace') {
    await deleteAllLessons();
    await saveLessonsBatch(validation.lessons);
    return {
      lessons: sortLessonsNewestFirst(validation.lessons),
      importedCount: validation.lessons.length,
      updatedCount: 0,
      settings: validation.settings,
      kind: validation.kind,
    };
  }

  const byId = new Map(existingList.map((lesson) => [lesson.id, lesson]));
  let importedCount = 0;
  let updatedCount = 0;

  for (const incoming of validation.lessons) {
    if (byId.has(incoming.id)) {
      updatedCount += 1;
    } else {
      importedCount += 1;
    }
    byId.set(incoming.id, incoming);
  }

  await saveLessonsBatch(validation.lessons);
  return {
    lessons: sortLessonsNewestFirst(Array.from(byId.values())),
    importedCount,
    updatedCount,
    settings: validation.settings,
    kind: validation.kind,
  };
}
