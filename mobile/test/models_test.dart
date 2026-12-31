import 'package:flutter_test/flutter_test.dart';
import 'package:rased_lesson/data/sample_lessons.dart';
import 'package:rased_lesson/models/app_settings.dart';
import 'package:rased_lesson/models/enums.dart';
import 'package:rased_lesson/models/lesson.dart';
import 'package:rased_lesson/models/lesson_analysis.dart';
import 'package:rased_lesson/models/transcript_segment.dart';

void main() {
  group('AppSettings secure-key serialization', () {
    test('does not export or restore the Gemini API key through JSON', () {
      const settings = AppSettings(apiKey: 'do-not-export-this-key');
      final json = settings.toJson();
      expect(json.containsKey('apiKey'), isFalse);
      expect(
        AppSettings.fromJson({'apiKey': 'legacy-plain-text-key'}).apiKey,
        isEmpty,
      );
    });
  });

  group('Enums', () {
    test('LessonLanguage.fromCode parses codes, aliases, and fallback', () {
      expect(LessonLanguage.fromCode('ar'), LessonLanguage.ar);
      expect(LessonLanguage.fromCode('Arabic'), LessonLanguage.ar);
      expect(LessonLanguage.fromCode('عربي'), LessonLanguage.ar);
      expect(LessonLanguage.fromCode('en'), LessonLanguage.en);
      expect(LessonLanguage.fromCode('english'), LessonLanguage.en);
      expect(LessonLanguage.fromCode('إنجليزي'), LessonLanguage.en);
      expect(LessonLanguage.fromCode('انجليزي'), LessonLanguage.en);
      expect(LessonLanguage.fromCode('mixed'), LessonLanguage.mixed);
      expect(LessonLanguage.fromCode('bilingual'), LessonLanguage.mixed);
      expect(LessonLanguage.fromCode('ar-en'), LessonLanguage.mixed);
      expect(LessonLanguage.fromCode('unknown'), LessonLanguage.mixed);
      expect(LessonLanguage.fromCode(null), LessonLanguage.mixed);

      expect(LessonLanguage.ar.code, 'ar');
      expect(LessonLanguage.ar.labelAr, 'عربي');
      expect(LessonLanguage.en.labelAr, 'إنجليزي (مترجم)');
      expect(LessonLanguage.mixed.labelAr, 'ثنائي اللغة');
    });

    test('TranscriptionMode.fromValue parses values and fallback', () {
      expect(TranscriptionMode.fromValue('smart'), TranscriptionMode.smart);
      expect(TranscriptionMode.fromValue('clean'), TranscriptionMode.smart);
      expect(
        TranscriptionMode.fromValue('verbatim'),
        TranscriptionMode.verbatim,
      );
      expect(TranscriptionMode.fromValue('literal'), TranscriptionMode.verbatim);
      expect(TranscriptionMode.fromValue('full'), TranscriptionMode.verbatim);
      expect(TranscriptionMode.fromValue(null), TranscriptionMode.smart);
      expect(TranscriptionMode.fromValue('other'), TranscriptionMode.smart);

      expect(TranscriptionMode.smart.apiValue, 'smart');
      expect(TranscriptionMode.verbatim.apiValue, 'verbatim');
      expect(TranscriptionMode.smart.labelAr, isNotEmpty);
      expect(TranscriptionMode.verbatim.labelAr, isNotEmpty);
    });

    test('AudioSourceType.fromCode parses codes and aliases', () {
      expect(AudioSourceType.fromCode('recording'), AudioSourceType.recording);
      expect(AudioSourceType.fromCode('mic'), AudioSourceType.recording);
      expect(AudioSourceType.fromCode('video_file'), AudioSourceType.videoFile);
      expect(AudioSourceType.fromCode('videoFile'), AudioSourceType.videoFile);
      expect(AudioSourceType.fromCode('video'), AudioSourceType.videoFile);
      expect(AudioSourceType.fromCode('sample'), AudioSourceType.sample);
      expect(AudioSourceType.fromCode('demo'), AudioSourceType.sample);
      expect(AudioSourceType.fromCode('audio_file'), AudioSourceType.audioFile);
      expect(AudioSourceType.fromCode(null), AudioSourceType.audioFile);

      expect(AudioSourceType.recording.labelAr, 'تسجيل مباشر');
      expect(AudioSourceType.audioFile.labelAr, 'ملف صوتي');
      expect(AudioSourceType.videoFile.labelAr, 'ملف فيديو');
      expect(AudioSourceType.sample.labelAr, 'درس نموذجي');
    });

    test('StrategyConfidence.fromCode parses values and exposes scores', () {
      expect(StrategyConfidence.fromCode('high'), StrategyConfidence.high);
      expect(StrategyConfidence.fromCode('مرتفع'), StrategyConfidence.high);
      expect(StrategyConfidence.fromCode('medium'), StrategyConfidence.medium);
      expect(StrategyConfidence.fromCode('med'), StrategyConfidence.medium);
      expect(StrategyConfidence.fromCode('low'), StrategyConfidence.low);
      expect(StrategyConfidence.fromCode('منخفض'), StrategyConfidence.low);
      expect(StrategyConfidence.fromCode(null), StrategyConfidence.medium);

      expect(StrategyConfidence.high.score, 0.9);
      expect(StrategyConfidence.medium.score, 0.65);
      expect(StrategyConfidence.low.score, 0.4);
    });
  });

  group('TranscriptSegment', () {
    test('hasOriginalDifference detects differing vs identical text', () {
      const bilingual = TranscriptSegment(
        id: 'seg-1',
        startTime: '00:00',
        endTime: '01:00',
        arabicText: 'مرحباً بكم في درس العلوم',
        originalText: 'Welcome to the science lesson',
      );
      const arabicOnly = TranscriptSegment(
        id: 'seg-2',
        startTime: '01:00',
        endTime: '02:00',
        arabicText: 'مرحباً بكم',
        originalText: '  مرحباً بكم  ',
      );
      const emptyOriginal = TranscriptSegment(
        id: 'seg-3',
        startTime: '02:00',
        endTime: '03:00',
        arabicText: 'نص عربي',
        originalText: '   ',
      );

      expect(bilingual.hasOriginalDifference, isTrue);
      expect(arabicOnly.hasOriginalDifference, isFalse);
      expect(emptyOriginal.hasOriginalDifference, isFalse);
    });

    test('toJson / fromJson round-trip preserves all fields', () {
      const segment = TranscriptSegment(
        id: 'seg-42',
        startTime: '03:15',
        endTime: '05:40',
        speaker: 'المعلمة',
        sectionTitle: 'التهيئة',
        detectedLanguage: LessonLanguage.mixed,
        arabicText: 'عملية التمثيل الضوئي',
        originalText: 'Photosynthesis process',
      );

      final restored = TranscriptSegment.fromJson(segment.toJson());
      expect(restored.id, segment.id);
      expect(restored.startTime, segment.startTime);
      expect(restored.endTime, segment.endTime);
      expect(restored.speaker, segment.speaker);
      expect(restored.sectionTitle, segment.sectionTitle);
      expect(restored.detectedLanguage, LessonLanguage.mixed);
      expect(restored.arabicText, segment.arabicText);
      expect(restored.originalText, segment.originalText);

      final cleared = restored.copyWith(
        clearSpeaker: true,
        clearSectionTitle: true,
      );
      expect(cleared.speaker, isNull);
      expect(cleared.sectionTitle, isNull);
    });

    test('fromJson supports legacy text fallback', () {
      final segment = TranscriptSegment.fromJson({'id': 'x', 'text': 'مرحباً'});
      expect(segment.arabicText, 'مرحباً');
      expect(segment.originalText, 'مرحباً');
      expect(segment.startTime, '00:00');
    });
  });

  group('Lesson analysis models', () {
    test('KeyTerm toJson / fromJson round-trip', () {
      const term = KeyTerm(
        term: 'Chloroplast',
        arabicMeaning: 'البلاستيدة الخضراء',
        definition: 'عضيّة خلوية مسؤولة عن التمثيل الضوئي.',
      );
      final restored = KeyTerm.fromJson(term.toJson());
      expect(restored.term, term.term);
      expect(restored.arabicMeaning, term.arabicMeaning);
      expect(restored.definition, term.definition);
    });

    test('TeachingStrategy toJson / fromJson round-trip', () {
      const strategy = TeachingStrategy(
        name: 'فكّر-زاوج-شارك',
        category: 'التعلّم التعاوني',
        description: 'مناقشة ثنائية قبل المشاركة الجماعية.',
        evidenceQuote: 'ناقشوا مع زميلكم المجاور',
        timestamp: '02:30',
        confidence: StrategyConfidence.high,
      );
      final restored = TeachingStrategy.fromJson(strategy.toJson());
      expect(restored.name, strategy.name);
      expect(restored.category, strategy.category);
      expect(restored.description, strategy.description);
      expect(restored.evidenceQuote, strategy.evidenceQuote);
      expect(restored.timestamp, '02:30');
      expect(restored.confidence, StrategyConfidence.high);
    });

    test('LessonClassification clamps overallRating to 0.0..5.0', () {
      final high = LessonClassification.fromJson({
        'subject': 'العلوم',
        'grade': 'الثامن',
        'topic': 'الطاقة',
        'overallRating': 8.5,
        'evaluationSummary': 'ممتاز',
      });
      final low = LessonClassification.fromJson({
        'subject': 'العلوم',
        'grade': 'الثامن',
        'topic': 'الطاقة',
        'overallRating': -2.0,
        'evaluationSummary': 'يحتاج تحسين',
      });
      final parsedString = LessonClassification.fromJson({
        'overallRating': '4.2',
      });

      expect(high.overallRating, 5.0);
      expect(low.overallRating, 0.0);
      expect(parsedString.overallRating, closeTo(4.2, 0.0001));

      expect(high.copyWith(overallRating: 99).overallRating, 5.0);
      expect(low.copyWith(overallRating: -5).overallRating, 0.0);

      const unclamped = LessonClassification(
        subject: 'رياضيات',
        grade: 'السابع',
        topic: 'المعادلات',
        overallRating: 6.5,
        evaluationSummary: 'جيد',
      );
      expect(unclamped.toJson()['overallRating'], 5.0);
    });

    test('LessonSummary toJson / fromJson round-trip filters empty items', () {
      final summary = LessonSummary.fromJson({
        'executiveSummary': 'ملخص تنفيذي',
        'keyPoints': ['نقطة أولى', '   ', 'نقطة ثانية'],
        'keyTerms': [
          {
            'term': 'ATP',
            'arabicMeaning': 'أدينوسين ثلاثي الفوسفات',
            'definition': 'ناقل طاقة',
          },
        ],
        'questionsAsked': ['لماذا؟'],
        'homeworkAndActions': ['حل التمرين'],
      });

      expect(summary.keyPoints, ['نقطة أولى', 'نقطة ثانية']);
      expect(summary.keyTerms, hasLength(1));

      final restored = LessonSummary.fromJson(summary.toJson());
      expect(restored.executiveSummary, 'ملخص تنفيذي');
      expect(restored.keyPoints, ['نقطة أولى', 'نقطة ثانية']);
      expect(restored.keyTerms.first.term, 'ATP');
      expect(restored.questionsAsked, ['لماذا؟']);
      expect(restored.homeworkAndActions, ['حل التمرين']);
    });
  });

  group('Lesson', () {
    Lesson makeLesson({int durationSeconds = 125}) {
      return Lesson(
        id: 'lesson-1',
        title: 'حصة الكسور العشرية',
        createdAt: DateTime(2026, 12, 15, 10, 30),
        durationSeconds: durationSeconds,
        sourceType: AudioSourceType.recording,
        audioFilePath: '/tmp/lesson.m4a',
        originalFileName: 'lesson.m4a',
        isSample: false,
        classification: const LessonClassification(
          subject: 'الرياضيات',
          grade: 'الصف السادس',
          topic: 'جمع وطرح الكسور العشرية',
          detectedLanguage: LessonLanguage.ar,
          objectives: ['تمثيل الكسور على خط الأعداد'],
          overallRating: 4.5,
          evaluationSummary: 'درس واضح ومنظم',
          strengths: ['تفاعل ممتاز'],
          improvements: ['زيادة التمارين'],
        ),
        summary: const LessonSummary(
          executiveSummary: 'شرح خطوات جمع الكسور العشرية.',
          keyPoints: ['محاذاة الفاصلة العشرية'],
          keyTerms: [
            KeyTerm(
              term: 'Decimal Point',
              arabicMeaning: 'الفاصلة العشرية',
              definition: 'تفصل الجزء الصحيح عن الجزء العشري.',
            ),
          ],
          questionsAsked: ['أين نضع الفاصلة؟'],
          homeworkAndActions: ['حل صفحة ٣٢'],
        ),
        segments: const [
          TranscriptSegment(
            id: 's1',
            startTime: '00:00',
            endTime: '02:05',
            speaker: 'المعلم',
            sectionTitle: 'المقدمة',
            detectedLanguage: LessonLanguage.ar,
            arabicText: 'اليوم سنتعلم جمع الكسور العشرية.',
            originalText: 'Today we will learn adding decimals.',
          ),
        ],
        strategies: const [
          TeachingStrategy(
            name: 'التعلّم التعاوني',
            category: 'تفاعل',
            description: 'العمل في أزواج',
            evidenceQuote: 'ناقش الحل مع زميلك',
            timestamp: '00:00',
            confidence: StrategyConfidence.high,
          ),
        ],
        rawTranscript: 'اليوم سنتعلم جمع الكسور العشرية.',
      );
    }

    test('formattedDuration handles negative, zero, mm:ss, and hh:mm:ss', () {
      expect(makeLesson(durationSeconds: -10).formattedDuration, '00:00');
      expect(makeLesson(durationSeconds: 0).formattedDuration, '00:00');
      expect(makeLesson(durationSeconds: 65).formattedDuration, '01:05');
      expect(makeLesson(durationSeconds: 1440).formattedDuration, '24:00');
      expect(makeLesson(durationSeconds: 3661).formattedDuration, '01:01:01');
    });

    test('matchesQuery searches across metadata, terms, strategies, and text', () {
      final lesson = makeLesson();
      expect(lesson.matchesQuery(''), isTrue);
      expect(lesson.matchesQuery('   '), isTrue);
      expect(lesson.matchesQuery('الكسور'), isTrue);
      expect(lesson.matchesQuery('الرياضيات'), isTrue);
      expect(lesson.matchesQuery('decimal point'), isTrue);
      expect(lesson.matchesQuery('الفاصلة العشرية'), isTrue);
      expect(lesson.matchesQuery('التعاوني'), isTrue);
      expect(lesson.matchesQuery('adding decimals'), isTrue);
      expect(lesson.matchesQuery('المعلم'), isTrue);
      expect(lesson.matchesQuery('كلمة غير موجودة إطلاقاً'), isFalse);
    });

    test('toJson / fromJson round-trip preserves nested structures', () {
      final lesson = makeLesson(durationSeconds: 3665);
      final restored = Lesson.fromJson(lesson.toJson());

      expect(restored.id, lesson.id);
      expect(restored.title, lesson.title);
      expect(restored.createdAt, lesson.createdAt);
      expect(restored.durationSeconds, 3665);
      expect(restored.sourceType, AudioSourceType.recording);
      expect(restored.audioFilePath, '/tmp/lesson.m4a');
      expect(restored.originalFileName, 'lesson.m4a');
      expect(restored.isSample, isFalse);
      expect(restored.strategyCount, 1);
      expect(restored.classification.overallRating, 4.5);
      expect(restored.summary.keyTerms.single.term, 'Decimal Point');
      expect(restored.segments.single.hasOriginalDifference, isTrue);
      expect(restored.strategies.single.confidence, StrategyConfidence.high);
      expect(restored.rawTranscript, lesson.rawTranscript);
    });
  });

  group('AppSettings', () {
    test('defaults and JSON round-trip exclude the secure API key', () {
      const defaults = AppSettings();
      expect(defaults.hasApiKey, isFalse);
      expect(defaults.transcriptionMode, TranscriptionMode.smart);
      expect(defaults.showOriginalByDefault, isTrue);
      expect(defaults.darkMode, isFalse);
      expect(defaults.translateToArabic, isTrue);
      expect(defaults.customVocabulary, isEmpty);

      final custom = defaults.copyWith(
        apiKey: 'AIzaTestKey123',
        transcriptionMode: TranscriptionMode.verbatim,
        showOriginalByDefault: false,
        darkMode: true,
        translateToArabic: false,
        customVocabulary: ['التمثيل الضوئي', 'ATP'],
      );
      expect(custom.hasApiKey, isTrue);

      final serialized = custom.toJson();
      expect(serialized.containsKey('apiKey'), isFalse);
      final restored = AppSettings.fromJson(serialized);
      expect(restored.apiKey, isEmpty);
      expect(restored.transcriptionMode, TranscriptionMode.verbatim);
      expect(restored.showOriginalByDefault, isFalse);
      expect(restored.darkMode, isTrue);
      expect(restored.translateToArabic, isFalse);
      expect(restored.customVocabulary, ['التمثيل الضوئي', 'ATP']);
    });
  });

  group('buildSampleLessons', () {
    test('returns 2 complete sample lessons (mixed science & Arabic poetry)', () {
      final samples = buildSampleLessons();
      expect(samples, hasLength(2));

      for (final lesson in samples) {
        expect(lesson.isSample, isTrue);
        expect(lesson.sourceType, AudioSourceType.sample);
        expect(lesson.segments, isNotEmpty);
        expect(lesson.strategies, isNotEmpty);
        expect(lesson.summary.keyTerms, isNotEmpty);
        expect(lesson.classification.overallRating, inInclusiveRange(0.0, 5.0));
        expect(lesson.rawTranscript, isNotEmpty);
        // Round-trip safety check
        final roundTrip = Lesson.fromJson(lesson.toJson());
        expect(roundTrip.id, lesson.id);
        expect(roundTrip.strategies.length, lesson.strategies.length);
      }

      final science = samples.first;
      expect(science.classification.detectedLanguage, LessonLanguage.mixed);
      expect(
        science.segments.any((s) => s.hasOriginalDifference),
        isTrue,
      );

      final arabic = samples.last;
      expect(arabic.classification.detectedLanguage, LessonLanguage.ar);
      expect(
        arabic.segments.every((s) => !s.hasOriginalDifference),
        isTrue,
      );
    });
  });
}
