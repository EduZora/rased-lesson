import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  LESSON_LANGUAGES,
  TRANSCRIPTION_MODES,
  SOURCE_TYPES,
  CONFIDENCE_LEVELS,
  normalizeLesson,
  normalizeSettings,
  createEmptyLesson,
  matchesLessonQuery,
  formatDuration,
  parseTimestampToSeconds,
  formatSecondsToTimestamp,
  formatArabicCount,
  computeLanguageBreakdown,
  createBackupEnvelope,
  validateBackupEnvelope,
} from '../../src/models/schema.js';
import {
  buildSampleLessons,
  SAMPLE_LESSON_IDS,
} from '../../src/data/sampleLessons.js';
import {
  initStorage,
  saveLesson,
  loadLessons,
  deleteLesson,
  deleteAllLessons,
  saveMediaBlob,
  getMediaBlob,
  cleanupOrphanedMedia,
  getStorageEstimate,
  loadSettings,
  saveSettings,
  clearApiKey,
  restoreSampleLessons,
  exportBackupData,
  importBackupData,
} from '../../src/services/storage.js';

describe('Settings security defaults', () => {
  it('defaults API key persistence to session-only', () => {
    const settings = normalizeSettings({});
    assert.equal(settings.rememberApiKey, false);
  });

  it('preserves the Bousla identifier while normalizing a strategy', () => {
    const lesson = normalizeLesson({
      strategies: [{
        compassId: 1,
        name: 'فكّر، زاوج، شارك',
        english: 'Think–Pair–Share',
        categoryKey: 'thinking',
        category: 'التفكير والتحليل',
        description: 'تفكير فردي ثم حوار ثم مشاركة.',
        evidenceQuote: 'Think independently, pair with a classmate, then share.',
        timestamp: '',
        confidence: 'high',
      }],
    });
    assert.equal(lesson.strategies[0].compassId, 1);
    assert.equal(lesson.strategies[0].timestamp, '');
    assert.equal(lesson.strategies[0].categoryKey, 'thinking');
  });
});

describe('Schema enums & constants', () => {
  it('exposes exact canonical enum arrays', () => {
    assert.deepEqual(LESSON_LANGUAGES, ['ar', 'en', 'mixed']);
    assert.deepEqual(TRANSCRIPTION_MODES, ['smart', 'verbatim']);
    assert.deepEqual(SOURCE_TYPES, [
      'recording',
      'audioFile',
      'videoFile',
      'youtubeVideo',
      'pastedText',
      'sample',
    ]);
    assert.deepEqual(CONFIDENCE_LEVELS, ['high', 'medium', 'low']);
  });
});

describe('normalizeLesson & legacy mapping', () => {
  it('preserves YouTube source links and explicit unscored ratings', () => {
    const lesson = normalizeLesson({
      sourceType: 'youtubeVideo',
      sourceUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
      classification: { overallRating: null },
      segments: [{ startTime: '', endTime: '', originalText: 'نص أصلي' }],
    });
    assert.equal(lesson.sourceType, 'youtubeVideo');
    assert.equal(lesson.sourceUrl, 'https://www.youtube.com/watch?v=abcdefghijk');
    assert.equal(lesson.classification.overallRating, null);
    assert.equal(lesson.segments[0].startTime, '');
    assert.equal(lesson.segments[0].endTime, '');
  });

  it('normalizes empty or malformed input into a complete Lesson object', () => {
    const lesson = normalizeLesson(null);
    assert.ok(lesson.id.startsWith('lesson-'));
    assert.equal(lesson.title, 'حصة دراسية بدون عنوان');
    assert.equal(lesson.durationSeconds, 0);
    assert.equal(lesson.classification.overallRating, 0);
    assert.deepEqual(lesson.segments, []);
    assert.deepEqual(lesson.strategies, []);
    assert.deepEqual(lesson.checkedHomework, []);
    assert.deepEqual(lesson.checkedObjectives, []);
  });

  it('maps legacy preview & Flutter fields accurately', () => {
    const legacy = {
      id: 'fl-1',
      title: 'تجربة التبخر',
      durationSeconds: 325.7,
      sourceType: 'video_file',
      originalFileName: 'evap.mp4',
      language: 'bilingual',
      rating: 7.4, // should clamp to 5
      subject: 'العلوم',
      grade: 'الصف الخامس',
      topic: 'دورة الماء',
      objectives: ['تفسير التبخر'],
      strengths: ['تشويق'],
      improvements: ['تقويم'],
      executiveSummary: 'ملخص موجز',
      keyPoints: ['نقطة ١'],
      questionsAsked: ['ما التبخر؟'],
      homework: ['حل سؤال ٣'],
      vocabulary: [
        { word: 'Evaporation', meaning: 'التبخر', desc: 'تحول السائل إلى غاز' },
      ],
      transcript: [
        {
          start: '00:10',
          end: '01:00',
          section: 'التمهيد',
          ar: 'اليوم ندرس التبخر.',
          en: 'Today we study evaporation.',
          lang: 'mixed',
          speaker: 'المعلمة',
        },
      ],
      strategies: [
        {
          title: 'العصف الذهني',
          quote: 'ما الذي يجعل الماء يختفي؟',
          time: '00:15',
          confidence: 'HIGH',
        },
      ],
      checkedHomework: [2, 0, -1, 0, 'bad', 1.5],
    };

    const norm = normalizeLesson(legacy);
    assert.equal(norm.durationSeconds, 326);
    assert.equal(norm.sourceType, 'videoFile');
    assert.equal(norm.mediaFileName, 'evap.mp4');
    assert.equal(norm.detectedLanguage, 'mixed');
    assert.equal(norm.classification.overallRating, 5);
    assert.equal(norm.summary.keyTerms[0].term, 'Evaporation');
    assert.equal(norm.summary.keyTerms[0].arabicMeaning, 'التبخر');
    assert.equal(norm.summary.keyTerms[0].definition, 'تحول السائل إلى غاز');
    assert.equal(norm.segments[0].startTime, '00:10');
    assert.equal(norm.segments[0].endTime, '01:00');
    assert.equal(norm.segments[0].sectionTitle, 'التمهيد');
    assert.equal(norm.segments[0].hasOriginalDifference, true);
    assert.equal(norm.strategies[0].name, 'العصف الذهني');
    assert.equal(norm.strategies[0].confidence, 'high');
    assert.deepEqual(norm.checkedHomework, [0, 2]);
  });

  it('clamps negative ratings to 0 and respects createEmptyLesson overrides', () => {
    const lesson = createEmptyLesson({
      title: 'درس الرياضيات',
      classification: { overallRating: -3, subject: 'رياضيات' },
    });
    assert.equal(lesson.classification.overallRating, 0);
    assert.equal(lesson.classification.subject, 'رياضيات');
    assert.equal(lesson.sourceType, 'pastedText');
  });
});

describe('matchesLessonQuery', () => {
  const sample = buildSampleLessons()[0];

  it('returns true for empty query and matches across every field', () => {
    assert.equal(matchesLessonQuery(sample, ''), true);
    assert.equal(matchesLessonQuery(sample, '   '), true);
    // Title
    assert.equal(matchesLessonQuery(sample, 'التمثيل الضوئي'), true);
    // Subject / grade / topic
    assert.equal(matchesLessonQuery(sample, 'الثامن'), true);
    // Objectives
    assert.equal(matchesLessonQuery(sample, 'الثغور'), true);
    // Key term (case-insensitive English)
    assert.equal(matchesLessonQuery(sample, 'chloroplast'), true);
    // Segment original text
    assert.equal(matchesLessonQuery(sample, 'olive tree'), true);
    // Segment speaker
    assert.equal(matchesLessonQuery(sample, 'المعلمة'), true);
    // Segment sectionTitle
    assert.equal(matchesLessonQuery(sample, 'تذكرة الخروج'), true);
    // Strategy evidence quote
    assert.equal(matchesLessonQuery(sample, 'بدور جزيئات ATP'), true);
    // Supervisor notes
    assert.equal(matchesLessonQuery(sample, 'اجتماع القسم'), true);
    // Non-matching query
    assert.equal(matchesLessonQuery(sample, 'كلمة_غير_موجودة_إطلاقا'), false);
  });
});

describe('Timestamps & duration formatting', () => {
  it('formats durations under and over one hour', () => {
    assert.equal(formatDuration(0), '00:00');
    assert.equal(formatDuration(65), '01:05');
    assert.equal(formatDuration(3661), '01:01:01');
    assert.equal(formatSecondsToTimestamp(125), '02:05');
  });

  it('parses MM:SS, HH:MM:SS, fractional, and invalid timestamps safely', () => {
    assert.equal(parseTimestampToSeconds('00:00'), 0);
    assert.equal(parseTimestampToSeconds('07:40'), 460);
    assert.equal(parseTimestampToSeconds('01:02:03'), 3723);
    assert.equal(parseTimestampToSeconds('01:02:03,500'), 3723);
    assert.equal(parseTimestampToSeconds(42.9), 42);
    assert.equal(parseTimestampToSeconds('bad'), 0);
    assert.equal(parseTimestampToSeconds(''), 0);
  });
});

describe('formatArabicCount', () => {
  const forms = {
    zero: 'لا حصص',
    one: 'حصة واحدة',
    two: 'حصتان',
    few: 'حصص',
    many: 'حصة',
  };

  it('applies exact Arabic grammar rules for 0, 1, 2, 3..10, 11..99, 100, 103', () => {
    assert.equal(formatArabicCount(0, forms), 'لا حصص');
    assert.equal(formatArabicCount(1, forms), 'حصة واحدة');
    assert.equal(formatArabicCount(2, forms), 'حصتان');
    assert.equal(formatArabicCount(3, forms), '3 حصص');
    assert.equal(formatArabicCount(5, forms), '5 حصص');
    assert.equal(formatArabicCount(10, forms), '10 حصص');
    assert.equal(formatArabicCount(11, forms), '11 حصة');
    assert.equal(formatArabicCount(25, forms), '25 حصة');
    assert.equal(formatArabicCount(100, forms), '100 حصة');
    assert.equal(formatArabicCount(103, forms), '103 حصص');
  });
});

describe('computeLanguageBreakdown', () => {
  it('computes script-based percentages summing to 100', () => {
    const arOnly = computeLanguageBreakdown([{ originalText: 'مرحبا بكم في الحصة' }]);
    assert.deepEqual(arOnly, { ar: 100, en: 0 });

    const enOnly = computeLanguageBreakdown([{ originalText: 'Welcome to class' }]);
    assert.deepEqual(enOnly, { ar: 0, en: 100 });

    const mixed = computeLanguageBreakdown([
      { originalText: 'مرحبا بكم في درس science today' },
    ]);
    assert.equal(mixed.ar + mixed.en, 100);
    assert.ok(mixed.ar > 0 && mixed.en > 0);
  });
});

describe('Backup envelope & security', () => {
  it('createBackupEnvelope ALWAYS strips apiKey', () => {
    const samples = buildSampleLessons();
    const secretMarker = 'dummy-secret-value-not-for-export';
    const settings = normalizeSettings({
      apiKey: secretMarker,
      rememberApiKey: true,
      theme: 'dark',
      customVocabulary: ['ATP'],
    });
    const envelope = createBackupEnvelope(samples, settings);
    assert.equal(envelope.lessonCount, samples.length);
    assert.equal('apiKey' in envelope.settings, false);
    assert.equal(JSON.stringify(envelope).includes(secretMarker), false);
    assert.equal(envelope.settings.theme, 'dark');
  });

  it('validateBackupEnvelope accepts envelope, single Flutter lesson, and rejects corrupt data', () => {
    const sample = buildSampleLessons()[0];
    const env = createBackupEnvelope([sample], { theme: 'light', apiKey: 'should-strip' });
    const envResult = validateBackupEnvelope(env);
    assert.equal(envResult.ok, true);
    assert.equal(envResult.kind, 'envelope');
    assert.equal(envResult.lessons.length, 1);
    assert.equal('apiKey' in envResult.settings, false);

    // Single Flutter lesson JSON
    const singleResult = validateBackupEnvelope({
      id: 'flutter-99',
      title: 'حصة مفردة',
      segments: [{ startTime: '00:00', endTime: '01:00', arabicText: 'مرحباً' }],
    });
    assert.equal(singleResult.ok, true);
    assert.equal(singleResult.kind, 'single-lesson');
    assert.equal(singleResult.lessons[0].id, 'flutter-99');

    // Corrupt / invalid inputs
    assert.equal(validateBackupEnvelope(null).ok, false);
    assert.equal(validateBackupEnvelope([]).ok, false);
    assert.equal(validateBackupEnvelope({ lessons: ['bad'] }).ok, false);
    assert.equal(validateBackupEnvelope({ foo: 'bar' }).ok, false);
  });
});

describe('buildSampleLessons isolation', () => {
  it('returns deep-cloned sample lessons safe for mutation', () => {
    const first = buildSampleLessons();
    const second = buildSampleLessons();
    assert.equal(first.length, SAMPLE_LESSON_IDS.length);
    first[0].title = 'تم تعديل العنوان';
    first[0].classification.objectives.push('هدف إضافي');
    first[0].checkedHomework.push(0);
    assert.notEqual(second[0].title, 'تم تعديل العنوان');
    assert.notEqual(
      second[0].classification.objectives.length,
      first[0].classification.objectives.length
    );
    assert.deepEqual(second[0].checkedHomework, []);
  });
});

describe('storage service (memory fallback in Node)', () => {
  beforeEach(async () => {
    await initStorage();
    await deleteAllLessons();
    clearApiKey();
  });

  it('persists, updates, deletes lessons and tracks media blobs & orphan cleanup', async () => {
    const l1 = await saveLesson({ id: 'u1', title: 'درس 1', mediaId: 'm-keep' });
    assert.equal(l1.id, 'u1');

    const loaded = await loadLessons();
    assert.equal(loaded.length, 1);

    await saveMediaBlob('m-keep', new Blob(['hello'], { type: 'audio/webm' }), {
      fileName: 'keep.webm',
      size: 5,
    });
    await saveMediaBlob('m-orphan', new Blob(['0123456789'], { type: 'audio/webm' }), {
      fileName: 'orphan.webm',
      size: 10,
    });

    assert.ok(await getMediaBlob('m-keep'));
    const estBefore = await getStorageEstimate();
    assert.equal(estBefore.lessonCount, 1);
    assert.equal(estBefore.mediaCount, 2);
    assert.equal(estBefore.mediaBytes, 15);

    const cleaned = await cleanupOrphanedMedia(['m-keep']);
    assert.equal(cleaned.removedCount, 1);
    assert.equal(cleaned.freedBytes, 10);
    assert.equal(await getMediaBlob('m-orphan'), null);
    assert.ok(await getMediaBlob('m-keep'));

    await deleteLesson('u1');
    assert.equal((await loadLessons()).length, 0);
  });

  it('restoreSampleLessons is NON-DESTRUCTIVE by default and overwrites only when requested', async () => {
    const originalSample = buildSampleLessons()[0];
    const edited = { ...originalSample, title: 'عنوان معدّل من المستخدم', supervisorNotes: 'ملاحظتي' };
    await saveLesson(edited);

    // Non-destructive restore adds only missing second sample without overwriting edited sample
    const res = await restoreSampleLessons([edited]);
    assert.equal(res.addedCount, 1);
    assert.equal(res.skippedCount, 1);
    const kept = res.lessons.find((l) => l.id === originalSample.id);
    assert.equal(kept.title, 'عنوان معدّل من المستخدم');
    assert.equal(kept.supervisorNotes, 'ملاحظتي');

    // Explicit overwrite=true resets sample lessons
    const resOverwrite = await restoreSampleLessons(res.lessons, { overwrite: true });
    assert.equal(resOverwrite.addedCount, 2);
    const reset = resOverwrite.lessons.find((l) => l.id === originalSample.id);
    assert.equal(reset.title, originalSample.title);
  });

  it('enforces rememberApiKey storage policy and strips apiKey on backup export/import', async () => {
    const tempKey = 'fake-unit-test-key-value';
    saveSettings({ apiKey: tempKey, rememberApiKey: false, theme: 'dark' });
    const loadedSession = loadSettings();
    assert.equal(loadedSession.rememberApiKey, false);
    assert.equal(loadedSession.apiKey, tempKey);

    clearApiKey();
    assert.equal(loadSettings().apiKey, '');

    const { jsonString } = exportBackupData(buildSampleLessons(), {
      apiKey: tempKey,
      theme: 'light',
    });
    assert.equal(jsonString.includes(tempKey), false);

    const imported = await importBackupData(jsonString, [], { mode: 'merge' });
    assert.equal(imported.importedCount, SAMPLE_LESSON_IDS.length);
    assert.equal(imported.updatedCount, 0);
  });
});
