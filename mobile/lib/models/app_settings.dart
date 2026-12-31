import 'enums.dart';

class AppSettings {
  const AppSettings({
    this.apiKey = '',
    this.transcriptionMode = TranscriptionMode.smart,
    this.showOriginalByDefault = true,
    this.darkMode = false,
    this.translateToArabic = true,
    this.customVocabulary = const [],
  });

  final String apiKey;
  final TranscriptionMode transcriptionMode;
  final bool showOriginalByDefault;
  final bool darkMode;
  final bool translateToArabic;
  final List<String> customVocabulary;

  bool get hasApiKey => apiKey.trim().isNotEmpty;

  Map<String, dynamic> toJson() {
    return {
      // The Gemini key is persisted separately in platform secure storage.
      'transcriptionMode': transcriptionMode.apiValue,
      'showOriginalByDefault': showOriginalByDefault,
      'darkMode': darkMode,
      'translateToArabic': translateToArabic,
      'customVocabulary': customVocabulary,
    };
  }

  factory AppSettings.fromJson(Map<String, dynamic> json) {
    final rawVocab = json['customVocabulary'];
    final vocab = rawVocab is List
        ? rawVocab
              .map((item) => item?.toString().trim() ?? '')
              .where((item) => item.isNotEmpty)
              .toList()
        : const <String>[];

    return AppSettings(
      apiKey: '',
      transcriptionMode: TranscriptionMode.fromValue(
        json['transcriptionMode']?.toString(),
      ),
      showOriginalByDefault: json['showOriginalByDefault'] is bool
          ? json['showOriginalByDefault'] as bool
          : true,
      darkMode: json['darkMode'] is bool ? json['darkMode'] as bool : false,
      translateToArabic: json['translateToArabic'] is bool
          ? json['translateToArabic'] as bool
          : true,
      customVocabulary: vocab,
    );
  }

  AppSettings copyWith({
    String? apiKey,
    TranscriptionMode? transcriptionMode,
    bool? showOriginalByDefault,
    bool? darkMode,
    bool? translateToArabic,
    List<String>? customVocabulary,
  }) {
    return AppSettings(
      apiKey: apiKey ?? this.apiKey,
      transcriptionMode: transcriptionMode ?? this.transcriptionMode,
      showOriginalByDefault:
          showOriginalByDefault ?? this.showOriginalByDefault,
      darkMode: darkMode ?? this.darkMode,
      translateToArabic: translateToArabic ?? this.translateToArabic,
      customVocabulary: customVocabulary ?? this.customVocabulary,
    );
  }
}
