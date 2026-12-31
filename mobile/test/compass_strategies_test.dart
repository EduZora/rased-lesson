import 'package:flutter_test/flutter_test.dart';
import 'package:rased_lesson/data/compass_strategies.dart';
import 'package:rased_lesson/models/lesson_analysis.dart';
import 'package:rased_lesson/services/compass_strategy_matcher.dart';

void main() {
  group('Bousla compass catalogue', () {
    test('contains exactly 122 stable, sequential IDs and canonical names', () {
      expect(compassStrategies, hasLength(122));
      expect(compassStrategies.map((item) => item.id).toList(),
          List<int>.generate(122, (index) => index + 1));
      expect(compassStrategyForId(1)?.name, 'فكّر، زاوج، شارك');
      expect(compassStrategyForId(122)?.name, 'نص التغيير المفاهيمي التفنيدي');
      expect(compassStrategyForId(0), isNull);
      expect(compassStrategyForId(123), isNull);
    });

    test('builds a numbered catalogue prompt with fixed IDs', () {
      final prompt = compassStrategyCatalogPrompt();
      expect(prompt, contains('#001 | فكّر، زاوج، شارك'));
      expect(prompt, contains('#122 | نص التغيير المفاهيمي التفنيدي'));
    });
  });

  group('Strategy evidence validation', () {
    const transcript =
        'Think independently, pair with a classmate, then share your ideas with everyone.';

    test('canonicalizes a valid match and uses a word-info-backed timestamp', () {
      final results = validateCompassStrategies(
        rawStrategies: [
          {
            'compassId': 1,
            'name': 'اسم غير موثوق',
            'category': 'تصنيف غير موثوق',
            'description': 'وصف موجز',
            'evidenceQuote': transcript,
            'timestamp': '00:00',
            'confidence': 'high',
          },
        ],
        transcript: transcript,
        timestampSource:
            '[00:12 - 00:25] Think independently, pair with a classmate, then share your ideas with everyone.',
        durationSeconds: 90,
      );

      expect(results, hasLength(1));
      expect(results.single.compassId, 1);
      expect(results.single.name, 'فكّر، زاوج، شارك');
      expect(results.single.category, 'التفكير والتحليل');
      expect(results.single.timestamp, '00:12');
      expect(results.single.english, 'Think–Pair–Share');
    });

    test('drops unknown IDs and quotations not present in transcript', () {
      final results = validateCompassStrategies(
        rawStrategies: [
          {'compassId': 999, 'evidenceQuote': transcript},
          {'compassId': 1, 'evidenceQuote': 'We used this strategy here.'},
          {'compassId': 1, 'evidenceQuote': 'yes'},
        ],
        transcript: transcript,
        timestampSource: '',
      );
      expect(results, isEmpty);
    });

    test('ignores model-generated timestamps when no word-info source exists', () {
      final results = validateCompassStrategies(
        rawStrategies: [
          {
            'compassId': 1,
            'evidenceQuote': transcript,
            'timestamp': '00:12',
          },
        ],
        transcript: transcript,
        timestampSource: '',
      );
      expect(results, hasLength(1));
      expect(results.single.timestamp, isEmpty);
    });
  });

  test('TeachingStrategy persists the Bousla ID and its labels', () {
    const strategy = TeachingStrategy(
      compassId: 1,
      name: 'فكّر، زاوج، شارك',
      english: 'Think–Pair–Share',
      categoryKey: 'thinking',
      category: 'التفكير والتحليل',
      description: 'تسلسل تفكير ثم حوار ثم مشاركة.',
      evidenceQuote: 'Think independently, pair with a classmate, then share.',
      timestamp: '00:12',
    );
    final restored = TeachingStrategy.fromJson(strategy.toJson());
    expect(restored.compassId, 1);
    expect(restored.english, 'Think–Pair–Share');
    expect(restored.categoryKey, 'thinking');
  });
}
