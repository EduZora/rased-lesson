import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:rased_lesson/data/sample_lessons.dart';
import 'package:rased_lesson/models/lesson.dart';
import 'package:rased_lesson/services/export_service.dart';
import 'package:rased_lesson/services/file_import_service.dart';
import 'package:rased_lesson/services/lesson_storage_service.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late Directory tempDir;
  late LessonStorageService storage;

  setUp(() async {
    tempDir = await Directory.systemTemp.createTemp('rased_storage_test_');
    storage = LessonStorageService(baseDirectoryProvider: () async => tempDir);
  });

  tearDown(() async {
    if (await tempDir.exists()) {
      await tempDir.delete(recursive: true);
    }
  });

  group('LessonStorageService', () {
    test('seedSamplesIfEmpty seeds once and does not overwrite existing lessons', () async {
      final samples = buildSampleLessons();

      final seeded = await storage.seedSamplesIfEmpty(samples);
      expect(seeded, hasLength(2));

      // Calling again with empty list must keep existing lessons intact.
      final second = await storage.seedSamplesIfEmpty(const []);
      expect(second, hasLength(2));
      expect(second.map((l) => l.id).toSet(), samples.map((l) => l.id).toSet());
    });

    test('upsertLesson inserts, updates, and keeps newest-first ordering', () async {
      final samples = buildSampleLessons();
      final older = samples.last; // 5 days ago
      final newer = samples.first; // 2 days ago

      await storage.upsertLesson(older);
      await storage.upsertLesson(newer);

      var loaded = await storage.loadLessons();
      expect(loaded, hasLength(2));
      expect(loaded.first.id, newer.id);
      expect(loaded.last.id, older.id);

      final renamed = newer.copyWith(title: 'عنوان محدّث للاختبار');
      await storage.upsertLesson(renamed);

      loaded = await storage.loadLessons();
      expect(loaded, hasLength(2));
      expect(loaded.first.title, 'عنوان محدّث للاختبار');
    });

    test('deleteLesson removes lesson and deletes owned media file only', () async {
      final sample = buildSampleLessons().first;

      // Save an owned media file inside rased_lessons/media/
      final sourceDir = await Directory.systemTemp.createTemp('rased_ext_');
      final externalFile = File('${sourceDir.path}/external.m4a');
      await externalFile.writeAsBytes([1, 2, 3, 4]);

      final ownedPath = await storage.saveMediaFile(
        externalFile.path,
        'owned-lesson',
      );
      expect(await File(ownedPath).exists(), isTrue);

      final ownedLesson = sample.copyWith(
        id: 'owned-lesson',
        audioFilePath: ownedPath,
      );
      final externalLesson = sample.copyWith(
        id: 'external-lesson',
        audioFilePath: externalFile.path,
      );

      await storage.upsertLesson(ownedLesson);
      await storage.upsertLesson(externalLesson);

      await storage.deleteLesson('owned-lesson');
      expect(await File(ownedPath).exists(), isFalse);

      await storage.deleteLesson('external-lesson');
      // External file outside rased_lessons/ must NOT be deleted.
      expect(await externalFile.exists(), isTrue);
      expect(await storage.loadLessons(), isEmpty);

      await sourceDir.delete(recursive: true);
    });
  });

  group('ExportService', () {
    const exporter = ExportService();

    test('buildTextReport respects includeOriginal flag', () {
      final bilingualLesson = buildSampleLessons().first;
      final englishSnippet = bilingualLesson.segments.first.originalText;

      final withOriginal = exporter.buildTextReport(
        bilingualLesson,
        includeOriginal: true,
      );
      final withoutOriginal = exporter.buildTextReport(
        bilingualLesson,
        includeOriginal: false,
      );

      expect(withOriginal, contains(bilingualLesson.title));
      expect(withOriginal, contains('تقرير تحليل الحصة'));
      expect(withOriginal, contains(englishSnippet));
      expect(withOriginal, contains('الأصل:'));

      expect(withoutOriginal, contains(bilingualLesson.title));
      expect(withoutOriginal, isNot(contains(englishSnippet)));
      expect(withoutOriginal, isNot(contains('الأصل:')));
    });

    test('buildJsonReport returns valid JSON that round-trips to Lesson', () {
      final lesson = buildSampleLessons().first;
      final rawJson = exporter.buildJsonReport(lesson);
      final decoded = jsonDecode(rawJson) as Map<String, dynamic>;
      final restored = Lesson.fromJson(decoded);

      expect(restored.id, lesson.id);
      expect(restored.title, lesson.title);
      expect(restored.segments.length, lesson.segments.length);
      expect(restored.strategies.length, lesson.strategies.length);
      expect(
        restored.classification.overallRating,
        lesson.classification.overallRating,
      );
    });

    test('buildPdfBytes loads bundled Tajawal fonts and outputs valid %PDF bytes', () async {
      final lesson = buildSampleLessons().first;
      final bytes = await exporter.buildPdfBytes(lesson, includeOriginal: true);

      expect(bytes, isNotEmpty);
      expect(bytes.length, greaterThan(1000));
      final header = ascii.decode(bytes.sublist(0, 4), allowInvalid: true);
      expect(header, '%PDF');
    });
  });

  group('FileImportService.parseLessonsJsonString', () {
    test('parses single Web lesson JSON (mediaFileName, sample source, synthesized rawTranscript)', () {
      final webLessonJson = jsonEncode({
        'id': 'web-lesson-1',
        'title': 'درس منقول من الويب',
        'createdAt': '2026-12-30T10:00:00.000Z',
        'durationSeconds': 240,
        'sourceType': 'sample',
        'mediaFileName': 'web_audio.m4a',
        'classification': {
          'subject': 'العلوم',
          'grade': 'الصف الثامن',
          'topic': 'الطاقة',
          'detectedLanguage': 'mixed',
          'overallRating': 4.5,
        },
        'summary': {
          'executiveSummary': 'ملخص سريع.',
        },
        'segments': [
          {
            'id': 'seg-1',
            'startTime': '00:00',
            'endTime': '01:00',
            'detectedLanguage': 'mixed',
            'arabicText': 'ترجمة عربية',
            'originalText': 'Original English text',
          },
        ],
      });

      final parsed = FileImportService.parseLessonsJsonString(webLessonJson);
      expect(parsed, hasLength(1));
      final lesson = parsed.first;
      expect(lesson.id, 'web-lesson-1');
      expect(lesson.originalFileName, 'web_audio.m4a');
      expect(lesson.isSample, isTrue);
      expect(lesson.rawTranscript, 'Original English text');
    });

    test('parses Web backup envelope and generates UUID when id is missing', () {
      final backupJson = jsonEncode({
        'version': 1,
        'lessons': [
          {
            'title': 'حصة بدون معرف',
            'classification': {'subject': 'عربي'},
            'segments': [
              {
                'id': 's1',
                'startTime': '00:00',
                'endTime': '00:30',
                'arabicText': 'نص عربي',
                'originalText': 'نص عربي',
              },
            ],
          },
        ],
      });

      final parsed = FileImportService.parseLessonsJsonString(backupJson);
      expect(parsed, hasLength(1));
      expect(parsed.first.id, isNotEmpty);
      expect(parsed.first.title, 'حصة بدون معرف');
      expect(parsed.first.rawTranscript, 'نص عربي');
    });

    test('throws FormatException on invalid or empty JSON', () {
      expect(
        () => FileImportService.parseLessonsJsonString('   '),
        throwsFormatException,
      );
      expect(
        () => FileImportService.parseLessonsJsonString('{broken'),
        throwsFormatException,
      );
      expect(
        () => FileImportService.parseLessonsJsonString('{"unrelated": true}'),
        throwsFormatException,
      );
    });
  });
}
