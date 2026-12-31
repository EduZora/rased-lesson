import 'enums.dart';
import 'lesson_analysis.dart';
import 'transcript_segment.dart';

class Lesson {
  const Lesson({
    required this.id,
    required this.title,
    required this.createdAt,
    required this.durationSeconds,
    required this.sourceType,
    this.audioFilePath,
    this.originalFileName,
    this.isSample = false,
    required this.classification,
    required this.summary,
    this.segments = const [],
    this.strategies = const [],
    required this.rawTranscript,
  });

  final String id;
  final String title;
  final DateTime createdAt;
  final int durationSeconds;
  final AudioSourceType sourceType;
  final String? audioFilePath;
  final String? originalFileName;
  final bool isSample;
  final LessonClassification classification;
  final LessonSummary summary;
  final List<TranscriptSegment> segments;
  final List<TeachingStrategy> strategies;
  final String rawTranscript;

  String get formattedDuration {
    final safeSeconds = durationSeconds < 0 ? 0 : durationSeconds;
    final hours = safeSeconds ~/ 3600;
    final minutes = (safeSeconds % 3600) ~/ 60;
    final seconds = safeSeconds % 60;

    final mm = minutes.toString().padLeft(2, '0');
    final ss = seconds.toString().padLeft(2, '0');
    if (hours > 0) {
      final hh = hours.toString().padLeft(2, '0');
      return '$hh:$mm:$ss';
    }
    return '$mm:$ss';
  }

  int get strategyCount => strategies.length;

  bool matchesQuery(String query) {
    final normalized = query.trim().toLowerCase();
    if (normalized.isEmpty) return true;

    bool contains(String? text) =>
        (text ?? '').toLowerCase().contains(normalized);

    if (contains(title) ||
        contains(classification.subject) ||
        contains(classification.grade) ||
        contains(classification.topic) ||
        contains(classification.evaluationSummary) ||
        contains(summary.executiveSummary) ||
        contains(rawTranscript)) {
      return true;
    }

    if (summary.keyPoints.any(contains) ||
        summary.questionsAsked.any(contains) ||
        summary.homeworkAndActions.any(contains) ||
        classification.objectives.any(contains)) {
      return true;
    }

    if (summary.keyTerms.any(
      (term) =>
          contains(term.term) ||
          contains(term.arabicMeaning) ||
          contains(term.definition),
    )) {
      return true;
    }

    if (strategies.any(
      (strategy) =>
          contains(strategy.name) ||
          contains(strategy.category) ||
          contains(strategy.description) ||
          contains(strategy.evidenceQuote),
    )) {
      return true;
    }

    return segments.any(
      (segment) =>
          contains(segment.arabicText) ||
          contains(segment.originalText) ||
          contains(segment.sectionTitle) ||
          contains(segment.speaker),
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'title': title,
      'createdAt': createdAt.toIso8601String(),
      'durationSeconds': durationSeconds,
      'sourceType': sourceType.code,
      'audioFilePath': audioFilePath,
      'originalFileName': originalFileName,
      'isSample': isSample,
      'classification': classification.toJson(),
      'summary': summary.toJson(),
      'segments': segments.map((segment) => segment.toJson()).toList(),
      'strategies': strategies.map((strategy) => strategy.toJson()).toList(),
      'rawTranscript': rawTranscript,
    };
  }

  factory Lesson.fromJson(Map<String, dynamic> json) {
    final createdRaw = json['createdAt']?.toString();
    final parsedDate = createdRaw != null
        ? (DateTime.tryParse(createdRaw) ?? DateTime.now())
        : DateTime.now();

    final rawDuration = json['durationSeconds'];
    final duration = rawDuration is num
        ? rawDuration.toInt()
        : (int.tryParse(rawDuration?.toString() ?? '') ?? 0);

    final classificationMap = _asMap(json['classification']);
    final summaryMap = _asMap(json['summary']);

    final rawSegments = json['segments'];
    final segments = <TranscriptSegment>[];
    if (rawSegments is List) {
      for (final item in rawSegments) {
        final map = _asMap(item);
        if (map.isNotEmpty) {
          segments.add(TranscriptSegment.fromJson(map));
        }
      }
    }

    final rawStrategies = json['strategies'];
    final strategies = <TeachingStrategy>[];
    if (rawStrategies is List) {
      for (final item in rawStrategies) {
        final map = _asMap(item);
        if (map.isNotEmpty) {
          strategies.add(TeachingStrategy.fromJson(map));
        }
      }
    }

    final rawTranscriptRaw = (json['rawTranscript'] ?? '').toString().trim();
    final synthesizedTranscript = rawTranscriptRaw.isNotEmpty
        ? rawTranscriptRaw
        : segments
              .map(
                (s) => s.originalText.trim().isNotEmpty
                    ? s.originalText.trim()
                    : s.arabicText.trim(),
              )
              .where((text) => text.isNotEmpty)
              .join('\n\n');

    final sourceType = AudioSourceType.fromCode(json['sourceType']?.toString());

    return Lesson(
      id: (json['id'] ?? '').toString(),
      title: (json['title'] ?? '').toString(),
      createdAt: parsedDate,
      durationSeconds: duration,
      sourceType: sourceType,
      audioFilePath: _nullableString(json['audioFilePath']),
      originalFileName: _nullableString(
        json['originalFileName'] ?? json['mediaFileName'],
      ),
      isSample: json['isSample'] == true || sourceType == AudioSourceType.sample,
      classification: LessonClassification.fromJson(classificationMap),
      summary: LessonSummary.fromJson(summaryMap),
      segments: segments,
      strategies: strategies,
      rawTranscript: synthesizedTranscript,
    );
  }

  Lesson copyWith({
    String? id,
    String? title,
    DateTime? createdAt,
    int? durationSeconds,
    AudioSourceType? sourceType,
    String? audioFilePath,
    bool clearAudioFilePath = false,
    String? originalFileName,
    bool clearOriginalFileName = false,
    bool? isSample,
    LessonClassification? classification,
    LessonSummary? summary,
    List<TranscriptSegment>? segments,
    List<TeachingStrategy>? strategies,
    String? rawTranscript,
  }) {
    return Lesson(
      id: id ?? this.id,
      title: title ?? this.title,
      createdAt: createdAt ?? this.createdAt,
      durationSeconds: durationSeconds ?? this.durationSeconds,
      sourceType: sourceType ?? this.sourceType,
      audioFilePath: clearAudioFilePath
          ? null
          : (audioFilePath ?? this.audioFilePath),
      originalFileName: clearOriginalFileName
          ? null
          : (originalFileName ?? this.originalFileName),
      isSample: isSample ?? this.isSample,
      classification: classification ?? this.classification,
      summary: summary ?? this.summary,
      segments: segments ?? this.segments,
      strategies: strategies ?? this.strategies,
      rawTranscript: rawTranscript ?? this.rawTranscript,
    );
  }

  static Map<String, dynamic> _asMap(Object? value) {
    if (value is Map<String, dynamic>) return value;
    if (value is Map) return Map<String, dynamic>.from(value);
    return const {};
  }

  static String? _nullableString(Object? value) {
    if (value == null) return null;
    final text = value.toString().trim();
    return text.isEmpty ? null : text;
  }
}
