/**
 * «راصد الحصة» — Data Schema, Normalization, Search, Arabic Grammar & Backup Helpers
 * 100% JSON-interoperable with /home/antigravity/rased_lesson/lib/models/
 */

export const SCHEMA_VERSION = 1;

export const LESSON_LANGUAGES = Object.freeze(['ar', 'en', 'mixed']);
export const TRANSCRIPTION_MODES = Object.freeze(['smart', 'verbatim']);
export const SOURCE_TYPES = Object.freeze([
  'recording',
  'audioFile',
  'videoFile',
  'youtubeVideo',
  'pastedText',
  'sample',
]);
export const CONFIDENCE_LEVELS = Object.freeze(['high', 'medium', 'low']);

export const LANGUAGE_LABELS = Object.freeze({
  ar: 'عربي',
  en: 'إنجليزي (مترجم)',
  mixed: 'ثنائي اللغة',
});

export const SOURCE_TYPE_LABELS = Object.freeze({
  recording: 'تسجيل مباشر',
  audioFile: 'ملف صوتي',
  videoFile: 'ملف فيديو',
  youtubeVideo: 'رابط YouTube',
  pastedText: 'نص ملصق',
  sample: 'درس نموذجي',
});

export const CONFIDENCE_LABELS = Object.freeze({
  high: 'مرتفع',
  medium: 'متوسط',
  low: 'منخفض',
});

export const CONFIDENCE_SCORES = Object.freeze({
  high: 0.9,
  medium: 0.65,
  low: 0.4,
});

function asString(value, fallback = '') {
  if (typeof value === 'string') return value;
  if (value == null) return fallback;
  return String(value);
}

function asNullableString(value) {
  if (value == null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asNonNegativeInt(value, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.round(num));
}

function asStringArray(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => asString(item).trim())
    .filter((item) => item.length > 0);
}

function asIndexArray(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  for (const item of value) {
    const n = Number(item);
    if (Number.isInteger(n) && n >= 0) seen.add(n);
  }
  return Array.from(seen).sort((a, b) => a - b);
}

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function generateId(prefix = 'lesson') {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function normalizeLanguage(code, fallback = 'mixed') {
  const norm = asString(code).trim().toLowerCase();
  if (norm === 'ar' || norm === 'arabic' || norm === 'عربي') return 'ar';
  if (
    norm === 'en' ||
    norm === 'english' ||
    norm === 'إنجليزي' ||
    norm === 'انجليزي' ||
    norm === 'en-translated'
  ) {
    return 'en';
  }
  if (
    norm === 'mixed' ||
    norm === 'bilingual' ||
    norm === 'ar-en' ||
    norm === 'en-ar' ||
    norm === 'ثنائي اللغة'
  ) {
    return 'mixed';
  }
  return LESSON_LANGUAGES.includes(fallback) ? fallback : 'mixed';
}

function normalizeSourceType(code, isSample = false) {
  const norm = asString(code).trim().toLowerCase();
  if (norm === 'recording' || norm === 'mic' || norm === 'live') return 'recording';
  if (norm === 'videofile' || norm === 'video_file' || norm === 'video') return 'videoFile';
  if (norm === 'youtubevideo' || norm === 'youtube' || norm === 'youtube_video') return 'youtubeVideo';
  if (
    norm === 'pastedtext' ||
    norm === 'pasted_text' ||
    norm === 'text' ||
    norm === 'transcript'
  ) {
    return 'pastedText';
  }
  if (norm === 'sample' || norm === 'demo' || isSample) return 'sample';
  if (norm === 'audiofile' || norm === 'audio_file' || norm === 'audio') return 'audioFile';
  return 'audioFile';
}

function normalizeConfidence(code) {
  const norm = asString(code).trim().toLowerCase();
  if (norm === 'high' || norm === 'مرتفع') return 'high';
  if (norm === 'low' || norm === 'منخفض') return 'low';
  return 'medium';
}

function normalizeTranscriptionMode(value) {
  const norm = asString(value).trim().toLowerCase();
  if (norm === 'verbatim' || norm === 'literal' || norm === 'full') return 'verbatim';
  return 'smart';
}

function clampRating(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(5, Math.round(num * 10) / 10));
}

function normalizeIsoDate(value, fallbackIso) {
  const str = asString(value).trim();
  if (!str) return fallbackIso;
  const parsed = Date.parse(str);
  if (Number.isNaN(parsed)) return fallbackIso;
  return new Date(parsed).toISOString();
}

/**
 * Computes Arabic vs English percentage breakdown summing to 100.
 * Uses character script counts across segments when available.
 */
export function computeLanguageBreakdown(segments) {
  if (!Array.isArray(segments) || segments.length === 0) {
    return { ar: 100, en: 0 };
  }

  let arChars = 0;
  let enChars = 0;

  for (const seg of segments) {
    const obj = asObject(seg);
    // Prefer originalText to reflect what was actually spoken in class; fallback to arabicText.
    const spoken = asString(obj.originalText || obj.arabicText || obj.text || obj.en || obj.ar);
    const arMatches = spoken.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g);
    const enMatches = spoken.match(/[A-Za-z]/g);
    arChars += arMatches ? arMatches.length : 0;
    enChars += enMatches ? enMatches.length : 0;
  }

  const total = arChars + enChars;
  if (total === 0) {
    // Fallback to segment detectedLanguage labels
    let arWeight = 0;
    let enWeight = 0;
    for (const seg of segments) {
      const lang = normalizeLanguage(asObject(seg).detectedLanguage, 'ar');
      if (lang === 'ar') arWeight += 1;
      else if (lang === 'en') enWeight += 1;
      else {
        arWeight += 0.5;
        enWeight += 0.5;
      }
    }
    const weightTotal = arWeight + enWeight;
    if (weightTotal === 0) return { ar: 100, en: 0 };
    const arPct = Math.round((arWeight / weightTotal) * 100);
    return { ar: arPct, en: 100 - arPct };
  }

  const arPct = Math.round((arChars / total) * 100);
  return { ar: arPct, en: 100 - arPct };
}

function normalizeLanguageBreakdown(rawBreakdown, segments, fallbackLang) {
  const b = asObject(rawBreakdown);
  const rawAr = Number(b.ar);
  const rawEn = Number(b.en);
  if (Number.isFinite(rawAr) && Number.isFinite(rawEn) && rawAr >= 0 && rawEn >= 0) {
    const sum = rawAr + rawEn;
    if (sum > 0) {
      const ar = Math.round((rawAr / sum) * 100);
      return { ar, en: 100 - ar };
    }
  }
  if (Array.isArray(segments) && segments.length > 0) {
    return computeLanguageBreakdown(segments);
  }
  if (fallbackLang === 'en') return { ar: 0, en: 100 };
  if (fallbackLang === 'mixed') return { ar: 50, en: 50 };
  return { ar: 100, en: 0 };
}

function normalizeSegment(rawSeg, index) {
  const seg = asObject(rawSeg);
  // Support both canonical schema and legacy preview fields (start/end/ar/en/section)
  const startCandidate = seg.startTime ?? seg.start;
  const endCandidate = seg.endTime ?? seg.end;
  const startTime = startCandidate === '' ? '' : asString(startCandidate || '00:00').trim() || '00:00';
  const endTime = endCandidate === '' ? '' : asString(endCandidate || startTime || '00:00').trim() || startTime || '00:00';
  const arabicText = asString(seg.arabicText ?? seg.ar ?? seg.text ?? '').trim();
  const originalText = asString(seg.originalText ?? seg.en ?? arabicText).trim();
  const hasDiff =
    typeof seg.hasOriginalDifference === 'boolean'
      ? seg.hasOriginalDifference
      : originalText.length > 0 && originalText !== arabicText;

  return {
    id: asString(seg.id).trim() || `seg-${index + 1}`,
    startTime,
    endTime,
    speaker: asString(seg.speaker).trim(),
    sectionTitle: asString(seg.sectionTitle || seg.section).trim(),
    detectedLanguage: normalizeLanguage(seg.detectedLanguage || seg.lang, 'mixed'),
    arabicText: arabicText || originalText,
    originalText: originalText || arabicText,
    hasOriginalDifference: hasDiff,
  };
}

function normalizeKeyTerm(rawTerm) {
  const t = asObject(rawTerm);
  return {
    term: asString(t.term || t.word).trim(),
    arabicMeaning: asString(t.arabicMeaning || t.meaning || t.ar).trim(),
    definition: asString(t.definition || t.desc || t.example).trim(),
  };
}

function normalizeStrategy(rawStrategy) {
  const s = asObject(rawStrategy);
  return {
    name: asString(s.name || s.title).trim(),
    category: asString(s.category || 'استراتيجيات التعلّم النشط').trim(),
    description: asString(s.description || s.desc).trim(),
    compassId: Number.isInteger(Number(s.compassId)) && Number(s.compassId) >= 1 && Number(s.compassId) <= 122
      ? Number(s.compassId)
      : null,
    english: asString(s.english).trim(),
    categoryKey: asString(s.categoryKey).trim(),
    evidenceQuote: asString(s.evidenceQuote || s.quote || s.evidence).trim(),
    // Empty means no reliable timestamp is available; never invent 00:00.
    timestamp: asString(s.timestamp || s.time).trim(),
    confidence: normalizeConfidence(s.confidence),
  };
}

/**
 * Normalizes any raw lesson JSON (Web schema, Flutter Lesson JSON, or partial/legacy preview)
 * into the canonical Lesson contract.
 */
export function normalizeLesson(raw) {
  const src = asObject(raw);
  const nowIso = new Date().toISOString();

  const rawClass = asObject(src.classification);
  const rawSummary = asObject(src.summary);

  const rawSegments = Array.isArray(src.segments)
    ? src.segments
    : Array.isArray(src.transcript)
      ? src.transcript
      : [];
  const segments = rawSegments
    .filter((item) => item && typeof item === 'object')
    .map((item, idx) => normalizeSegment(item, idx));

  const rawStrategies = Array.isArray(src.strategies) ? src.strategies : [];
  const strategies = rawStrategies
    .filter((item) => item && typeof item === 'object')
    .map(normalizeStrategy)
    .filter((s) => s.name.length > 0);

  const rawTerms = Array.isArray(rawSummary.keyTerms)
    ? rawSummary.keyTerms
    : Array.isArray(src.vocabulary)
      ? src.vocabulary
      : [];
  const keyTerms = rawTerms
    .filter((item) => item && typeof item === 'object')
    .map(normalizeKeyTerm)
    .filter((t) => t.term.length > 0 || t.arabicMeaning.length > 0);

  const detectedLanguage = normalizeLanguage(
    src.detectedLanguage || rawClass.detectedLanguage || src.language,
    'mixed'
  );

  const createdAt = normalizeIsoDate(src.createdAt, nowIso);
  const updatedAt = normalizeIsoDate(src.updatedAt, createdAt);
  const sourceType = normalizeSourceType(src.sourceType, src.isSample === true);

  const rawTranscript =
    asString(src.rawTranscript).trim() ||
    segments
      .map((s) => s.originalText || s.arabicText)
      .filter(Boolean)
      .join('\n\n');

  return {
    id: asString(src.id).trim() || generateId('lesson'),
    title: asString(src.title).trim() || 'حصة دراسية بدون عنوان',
    createdAt,
    updatedAt,
    durationSeconds: asNonNegativeInt(src.durationSeconds, 0),
    sourceType,
    sourceUrl: asNullableString(src.sourceUrl),
    mediaId: asNullableString(src.mediaId),
    mediaMimeType: asNullableString(src.mediaMimeType),
    mediaFileName: asNullableString(src.mediaFileName ?? src.originalFileName),
    mediaFileSize:
      src.mediaFileSize == null || src.mediaFileSize === ''
        ? null
        : asNonNegativeInt(src.mediaFileSize, 0),
    transcriptionMode: normalizeTranscriptionMode(src.transcriptionMode),
    detectedLanguage,
    languageBreakdown: normalizeLanguageBreakdown(
      src.languageBreakdown,
      segments,
      detectedLanguage
    ),
    tags: Array.from(new Set(asStringArray(src.tags))),
    supervisorNotes: asString(src.supervisorNotes).trim(),
    checkedHomework: asIndexArray(src.checkedHomework),
    checkedObjectives: asIndexArray(src.checkedObjectives),
    classification: {
      subject: asString(rawClass.subject || src.subject || 'عام').trim(),
      grade: asString(rawClass.grade || src.grade || '').trim(),
      topic: asString(rawClass.topic || src.topic || '').trim(),
      detectedLanguage,
      objectives: asStringArray(rawClass.objectives ?? src.objectives),
      overallRating: rawClass.overallRating === null ? null : clampRating(rawClass.overallRating ?? src.rating ?? 0),
      evaluationSummary: asString(
        rawClass.evaluationSummary || src.evaluationSummary || ''
      ).trim(),
      strengths: asStringArray(rawClass.strengths ?? src.strengths),
      improvements: asStringArray(rawClass.improvements ?? src.improvements),
    },
    summary: {
      executiveSummary: asString(
        rawSummary.executiveSummary || src.executiveSummary || ''
      ).trim(),
      keyPoints: asStringArray(rawSummary.keyPoints ?? src.keyPoints),
      keyTerms,
      questionsAsked: asStringArray(rawSummary.questionsAsked ?? src.questionsAsked),
      homeworkAndActions: asStringArray(
        rawSummary.homeworkAndActions ?? src.homeworkAndActions ?? src.homework
      ),
    },
    segments,
    strategies,
    rawTranscript,
  };
}

/**
 * Normalizes application settings with safe, empty-API-key defaults.
 */
export function normalizeSettings(raw) {
  const src = asObject(raw);
  const themeRaw = asString(src.theme).trim().toLowerCase();
  const theme =
    themeRaw === 'light' || themeRaw === 'dark' || themeRaw === 'system'
      ? themeRaw
      : src.darkMode === true
        ? 'dark'
        : 'system';

  return {
    apiKey: asString(src.apiKey).trim(),
    rememberApiKey: typeof src.rememberApiKey === 'boolean' ? src.rememberApiKey : false,
    transcriptionMode: normalizeTranscriptionMode(src.transcriptionMode),
    translateToArabic:
      typeof src.translateToArabic === 'boolean' ? src.translateToArabic : true,
    showOriginalByDefault:
      typeof src.showOriginalByDefault === 'boolean' ? src.showOriginalByDefault : false,
    theme,
    customVocabulary: Array.from(new Set(asStringArray(src.customVocabulary))),
  };
}

/**
 * Creates a clean empty lesson scaffold merged with optional overrides.
 */
export function createEmptyLesson(overrides = {}) {
  const nowIso = new Date().toISOString();
  const base = {
    id: generateId('lesson'),
    title: 'حصة دراسية جديدة',
    createdAt: nowIso,
    updatedAt: nowIso,
    durationSeconds: 0,
    sourceType: 'pastedText',
    sourceUrl: null,
    mediaId: null,
    mediaMimeType: null,
    mediaFileName: null,
    mediaFileSize: null,
    transcriptionMode: 'smart',
    detectedLanguage: 'ar',
    languageBreakdown: { ar: 100, en: 0 },
    tags: [],
    supervisorNotes: '',
    checkedHomework: [],
    checkedObjectives: [],
    classification: {
      subject: '',
      grade: '',
      topic: '',
      detectedLanguage: 'ar',
      objectives: [],
      overallRating: 0,
      evaluationSummary: '',
      strengths: [],
      improvements: [],
    },
    summary: {
      executiveSummary: '',
      keyPoints: [],
      keyTerms: [],
      questionsAsked: [],
      homeworkAndActions: [],
    },
    segments: [],
    strategies: [],
  };

  return normalizeLesson({
    ...base,
    ...overrides,
    classification: {
      ...base.classification,
      ...asObject(overrides.classification),
    },
    summary: {
      ...base.summary,
      ...asObject(overrides.summary),
    },
  });
}

/**
 * Full-text case-insensitive search across all lesson metadata, summary,
 * classification, strategies, quotes, and transcript segments.
 */
export function matchesLessonQuery(lesson, query) {
  const q = asString(query).trim().toLowerCase();
  if (!q) return true;
  if (!lesson || typeof lesson !== 'object') return false;

  const has = (val) => asString(val).toLowerCase().includes(q);
  const anyHas = (arr) => Array.isArray(arr) && arr.some(has);

  const cls = asObject(lesson.classification);
  const sum = asObject(lesson.summary);

  if (
    has(lesson.title) ||
    has(lesson.supervisorNotes) ||
    anyHas(lesson.tags) ||
    has(cls.subject) ||
    has(cls.grade) ||
    has(cls.topic) ||
    has(cls.evaluationSummary) ||
    anyHas(cls.objectives) ||
    anyHas(cls.strengths) ||
    anyHas(cls.improvements) ||
    has(sum.executiveSummary) ||
    anyHas(sum.keyPoints) ||
    anyHas(sum.questionsAsked) ||
    anyHas(sum.homeworkAndActions)
  ) {
    return true;
  }

  if (
    Array.isArray(sum.keyTerms) &&
    sum.keyTerms.some(
      (t) => has(t?.term) || has(t?.arabicMeaning) || has(t?.definition)
    )
  ) {
    return true;
  }

  if (
    Array.isArray(lesson.strategies) &&
    lesson.strategies.some(
      (s) =>
        has(s?.name) ||
        has(s?.category) ||
        has(s?.description) ||
        has(s?.evidenceQuote)
    )
  ) {
    return true;
  }

  if (
    Array.isArray(lesson.segments) &&
    lesson.segments.some(
      (seg) =>
        has(seg?.arabicText) ||
        has(seg?.originalText) ||
        has(seg?.speaker) ||
        has(seg?.sectionTitle)
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Formats seconds as MM:SS or HH:MM:SS (always LTR tabular ASCII digits).
 */
export function formatDuration(seconds) {
  const safe = asNonNegativeInt(seconds, 0);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export const formatSecondsToTimestamp = formatDuration;

/**
 * Parses "MM:SS" or "HH:MM:SS" (with optional fractional seconds) to integer seconds.
 */
export function parseTimestampToSeconds(ts) {
  if (typeof ts === 'number' && Number.isFinite(ts)) {
    return Math.max(0, Math.floor(ts));
  }
  const clean = asString(ts).trim();
  if (!clean) return 0;

  const parts = clean.split(':').map((p) => Number(p.replace(',', '.')));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;

  if (parts.length === 3) {
    return Math.floor(parts[0] * 3600 + parts[1] * 60 + parts[2]);
  }
  if (parts.length === 2) {
    return Math.floor(parts[0] * 60 + parts[1]);
  }
  if (parts.length === 1) {
    return Math.floor(parts[0]);
  }
  return 0;
}

/**
 * Grammatically accurate Arabic count formatter supporting:
 * 0 (zero), 1 (singular), 2 (dual), 3..10 (few/plural), 11+ (many/singular accusative).
 *
 * @param {number} n
 * @param {{ zero?: string, one: string, two: string, few: string, many: string }} forms
 */
export function formatArabicCount(n, forms) {
  const count = Math.max(0, Math.floor(Number(n) || 0));
  const f = forms || {};
  const one = asString(f.one, 'عنصر');
  const two = asString(f.two, 'عنصران');
  const few = asString(f.few, 'عناصر');
  const many = asString(f.many, one);

  if (count === 0) {
    return asString(f.zero, `لا ${many}`);
  }
  if (count === 1) return one;
  if (count === 2) return two;

  const mod100 = count % 100;
  if (mod100 >= 3 && mod100 <= 10) {
    return `${count} ${few}`;
  }
  return `${count} ${many}`;
}

/**
 * Builds a portable JSON backup envelope.
 * SECURITY: Always strips apiKey so secrets are NEVER exported or leaked in backups.
 */
export function createBackupEnvelope(lessons, settings) {
  const safeLessons = Array.isArray(lessons)
    ? lessons.map((lesson) => normalizeLesson(lesson))
    : [];

  let safeSettings;
  if (settings && typeof settings === 'object') {
    const normalized = normalizeSettings(settings);
    const { apiKey: _stripped, ...rest } = normalized;
    safeSettings = rest;
  }

  return {
    app: 'rased-lesson-web',
    version: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    lessonCount: safeLessons.length,
    lessons: safeLessons,
    ...(safeSettings ? { settings: safeSettings } : {}),
  };
}

/**
 * Validates and normalizes either:
 *  - A backup envelope: `{ version, lessons: [...], settings? }`
 *  - A single Lesson JSON export (including Flutter `rased_lesson` exports!)
 * Returns `{ ok: true, lessons, settings, kind }` or `{ ok: false, error }`.
 */
export function validateBackupEnvelope(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return {
      ok: false,
      error: 'ملف النسخة الاحتياطية غير صالح: يجب أن يكون بصيغة JSON.',
    };
  }

  // Case 1: Full backup envelope
  if (Array.isArray(obj.lessons)) {
    const validRaw = obj.lessons.filter(
      (item) => item && typeof item === 'object' && !Array.isArray(item)
    );
    if (obj.lessons.length > 0 && validRaw.length === 0) {
      return {
        ok: false,
        error: 'قائمة الحصص داخل النسخة الاحتياطية تالفة أو غير صالحة.',
      };
    }

    const lessons = validRaw.map((item) => normalizeLesson(item));
    let settings = null;
    if (obj.settings && typeof obj.settings === 'object' && !Array.isArray(obj.settings)) {
      const normalized = normalizeSettings(obj.settings);
      // Never overwrite user's live API key from an imported backup file
      const { apiKey: _ignored, ...safeRest } = normalized;
      settings = safeRest;
    }

    return {
      ok: true,
      kind: 'envelope',
      lessons,
      settings,
    };
  }

  // Case 2: Single Lesson JSON (e.g., exported from Flutter rased_lesson or Web)
  const looksLikeSingleLesson =
    typeof obj.title === 'string' &&
    obj.title.trim().length > 0 &&
    (typeof obj.id === 'string' ||
      Array.isArray(obj.segments) ||
      Array.isArray(obj.transcript) ||
      (obj.classification && typeof obj.classification === 'object') ||
      (obj.summary && typeof obj.summary === 'object'));

  if (looksLikeSingleLesson) {
    return {
      ok: true,
      kind: 'single-lesson',
      lessons: [normalizeLesson(obj)],
      settings: null,
    };
  }

  return {
    ok: false,
    error:
      'تعذّر التعرّف على بنية الملف. يُرجى اختيار ملف نسخة احتياطية أو ملف حصة JSON صادر من «راصد الحصة».',
  };
}
