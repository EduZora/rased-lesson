enum LessonLanguage {
  ar,
  en,
  mixed;

  String get code => name;

  String get labelAr {
    switch (this) {
      case LessonLanguage.ar:
        return 'عربي';
      case LessonLanguage.en:
        return 'إنجليزي (مترجم)';
      case LessonLanguage.mixed:
        return 'ثنائي اللغة';
    }
  }

  static LessonLanguage fromCode(String? code) {
    final normalized = (code ?? '').trim().toLowerCase();
    switch (normalized) {
      case 'ar':
      case 'arabic':
      case 'عربي':
        return LessonLanguage.ar;
      case 'en':
      case 'english':
      case 'إنجليزي':
      case 'انجليزي':
        return LessonLanguage.en;
      case 'mixed':
      case 'bilingual':
      case 'ar-en':
      case 'en-ar':
      default:
        return LessonLanguage.mixed;
    }
  }
}

enum TranscriptionMode {
  smart,
  verbatim;

  String get apiValue => name;

  String get labelAr {
    switch (this) {
      case TranscriptionMode.smart:
        return 'تفريغ ذكي ومنظّم';
      case TranscriptionMode.verbatim:
        return 'تفريغ حرفي كامل';
    }
  }

  static TranscriptionMode fromValue(String? value) {
    final normalized = (value ?? '').trim().toLowerCase();
    switch (normalized) {
      case 'verbatim':
      case 'literal':
      case 'full':
        return TranscriptionMode.verbatim;
      case 'smart':
      case 'clean':
      case 'organized':
      default:
        return TranscriptionMode.smart;
    }
  }
}

enum AudioSourceType {
  recording,
  audioFile,
  videoFile,
  sample;

  String get code => name;

  String get labelAr {
    switch (this) {
      case AudioSourceType.recording:
        return 'تسجيل مباشر';
      case AudioSourceType.audioFile:
        return 'ملف صوتي';
      case AudioSourceType.videoFile:
        return 'ملف فيديو';
      case AudioSourceType.sample:
        return 'درس نموذجي';
    }
  }

  static AudioSourceType fromCode(String? code) {
    final normalized = (code ?? '').trim().toLowerCase();
    switch (normalized) {
      case 'recording':
      case 'mic':
      case 'live':
        return AudioSourceType.recording;
      case 'videofile':
      case 'video_file':
      case 'video':
        return AudioSourceType.videoFile;
      case 'sample':
      case 'demo':
        return AudioSourceType.sample;
      case 'audiofile':
      case 'audio_file':
      case 'audio':
      default:
        return AudioSourceType.audioFile;
    }
  }
}

enum StrategyConfidence {
  high,
  medium,
  low;

  String get code => name;

  String get labelAr {
    switch (this) {
      case StrategyConfidence.high:
        return 'مرتفع';
      case StrategyConfidence.medium:
        return 'متوسط';
      case StrategyConfidence.low:
        return 'منخفض';
    }
  }

  double get score {
    switch (this) {
      case StrategyConfidence.high:
        return 0.9;
      case StrategyConfidence.medium:
        return 0.65;
      case StrategyConfidence.low:
        return 0.4;
    }
  }

  static StrategyConfidence fromCode(String? code) {
    final normalized = (code ?? '').trim().toLowerCase();
    switch (normalized) {
      case 'high':
      case 'مرتفع':
        return StrategyConfidence.high;
      case 'low':
      case 'منخفض':
        return StrategyConfidence.low;
      case 'medium':
      case 'med':
      case 'متوسط':
      default:
        return StrategyConfidence.medium;
    }
  }
}
