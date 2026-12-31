import 'enums.dart';

class TranscriptSegment {
  const TranscriptSegment({
    required this.id,
    required this.startTime,
    required this.endTime,
    this.speaker,
    this.sectionTitle,
    this.detectedLanguage = LessonLanguage.ar,
    required this.arabicText,
    required this.originalText,
  });

  final String id;
  final String startTime;
  final String endTime;
  final String? speaker;
  final String? sectionTitle;
  final LessonLanguage detectedLanguage;
  final String arabicText;
  final String originalText;

  bool get hasOriginalDifference =>
      originalText.trim().isNotEmpty &&
      originalText.trim() != arabicText.trim();

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'startTime': startTime,
      'endTime': endTime,
      'speaker': speaker,
      'sectionTitle': sectionTitle,
      'detectedLanguage': detectedLanguage.code,
      'arabicText': arabicText,
      'originalText': originalText,
    };
  }

  factory TranscriptSegment.fromJson(Map<String, dynamic> json) {
    final arabic = (json['arabicText'] ?? json['text'] ?? '').toString();
    final original = (json['originalText'] ?? arabic).toString();
    return TranscriptSegment(
      id: (json['id'] ?? '').toString(),
      startTime: (json['startTime'] ?? '00:00').toString(),
      endTime: (json['endTime'] ?? '').toString(),
      speaker: _nullableString(json['speaker']),
      sectionTitle: _nullableString(json['sectionTitle']),
      detectedLanguage: LessonLanguage.fromCode(
        json['detectedLanguage']?.toString(),
      ),
      arabicText: arabic,
      originalText: original,
    );
  }

  TranscriptSegment copyWith({
    String? id,
    String? startTime,
    String? endTime,
    String? speaker,
    bool clearSpeaker = false,
    String? sectionTitle,
    bool clearSectionTitle = false,
    LessonLanguage? detectedLanguage,
    String? arabicText,
    String? originalText,
  }) {
    return TranscriptSegment(
      id: id ?? this.id,
      startTime: startTime ?? this.startTime,
      endTime: endTime ?? this.endTime,
      speaker: clearSpeaker ? null : (speaker ?? this.speaker),
      sectionTitle: clearSectionTitle
          ? null
          : (sectionTitle ?? this.sectionTitle),
      detectedLanguage: detectedLanguage ?? this.detectedLanguage,
      arabicText: arabicText ?? this.arabicText,
      originalText: originalText ?? this.originalText,
    );
  }

  static String? _nullableString(Object? value) {
    if (value == null) return null;
    final text = value.toString().trim();
    return text.isEmpty ? null : text;
  }
}
