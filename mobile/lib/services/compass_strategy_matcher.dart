import '../data/compass_strategies.dart';
import '../models/enums.dart';
import '../models/lesson_analysis.dart';

String normalizeCompassEvidence(String value) {
  return value
      .toLowerCase()
      .replaceAll(RegExp(r'[\u064B-\u065F\u0670\u0640]'), '')
      .replaceAll(RegExp(r'[،؛؟]'), ' ')
      .replaceAll(RegExp(r'[^\u0600-\u06FFa-z0-9]+'), ' ')
      .trim()
      .replaceAll(RegExp(r'\s+'), ' ');
}

int? parseCompassTimestamp(String value) {
  final match = RegExp(r'^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$')
      .firstMatch(value.trim());
  if (match == null) return null;
  final hours = int.tryParse(match.group(1) ?? '0') ?? 0;
  final minutes = int.tryParse(match.group(2) ?? '') ?? 99;
  final seconds = int.tryParse(match.group(3) ?? '') ?? 99;
  if (minutes > 59 || seconds > 59) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

String _validatedTimestamp(String value, int? durationSeconds) {
  final seconds = parseCompassTimestamp(value);
  if (seconds == null) return '';
  if (durationSeconds != null &&
      durationSeconds > 0 &&
      seconds > durationSeconds) {
    return '';
  }
  return value.trim();
}

String _findVerifiedTimestamp(
  String timestampSource,
  String normalizedQuote,
  int? durationSeconds,
) {
  final headerPattern = RegExp(
    r'^\[((?:\d{1,2}:)?\d{1,2}:\d{2})\s*-\s*(?:\d{1,2}:)?\d{1,2}:\d{2}(?:\s*\|[^\]]*)?\]\s*(.*)$',
  );
  for (final line in timestampSource.split(RegExp(r'\r?\n'))) {
    final match = headerPattern.firstMatch(line.trim());
    if (match == null) continue;
    if (!normalizeCompassEvidence(match.group(2) ?? '')
        .contains(normalizedQuote)) {
      continue;
    }
    final verified = _validatedTimestamp(
      match.group(1) ?? '',
      durationSeconds,
    );
    if (verified.isNotEmpty) return verified;
  }
  return '';
}

/// Drops detections without a canonical Bousla ID or verbatim transcript evidence.
/// Strategy timestamps are retained only when linked to original word_info offsets.
List<TeachingStrategy> validateCompassStrategies({
  required Object? rawStrategies,
  required String transcript,
  String timestampSource = '',
  int? durationSeconds,
}) {
  if (rawStrategies is! List) return const [];
  final wholeTranscript = normalizeCompassEvidence(transcript);
  final seen = <String>{};
  final accepted = <TeachingStrategy>[];

  for (final item in rawStrategies) {
    if (item is! Map) continue;
    final raw = Map<String, dynamic>.from(item);
    final idValue = raw['compassId'];
    final id = idValue is num ? idValue.toInt() : int.tryParse('$idValue');
    if (id == null) continue;
    final compass = compassStrategyForId(id);
    if (compass == null) continue;

    final quote = (raw['evidenceQuote'] ?? '').toString().trim();
    final normalizedQuote = normalizeCompassEvidence(quote);
    if (normalizedQuote.length < 8 ||
        !wholeTranscript.contains(normalizedQuote)) {
      continue;
    }

    final timestamp = _findVerifiedTimestamp(
      timestampSource,
      normalizedQuote,
      durationSeconds,
    );
    final dedupeKey = '$id|$normalizedQuote|$timestamp';
    if (!seen.add(dedupeKey)) continue;

    final confidenceCode = (raw['confidence'] ?? '').toString();
    accepted.add(
      TeachingStrategy(
        compassId: id,
        name: compass.name,
        english: compass.english,
        categoryKey: compass.category,
        category: compass.categoryLabel,
        description: (raw['description'] ?? compass.summary).toString(),
        evidenceQuote: quote,
        timestamp: timestamp,
        confidence: StrategyConfidence.fromCode(
          const {'high', 'medium', 'low'}.contains(confidenceCode)
              ? confidenceCode
              : 'low',
        ),
      ),
    );
  }

  accepted.sort((a, b) {
    final aTime = parseCompassTimestamp(a.timestamp) ?? 0x7fffffff;
    final bTime = parseCompassTimestamp(b.timestamp) ?? 0x7fffffff;
    return aTime != bTime
        ? aTime.compareTo(bTime)
        : a.compassId!.compareTo(b.compassId!);
  });
  return accepted;
}
