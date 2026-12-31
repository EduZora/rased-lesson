import 'enums.dart';

class KeyTerm {
  const KeyTerm({
    required this.term,
    required this.arabicMeaning,
    required this.definition,
  });

  final String term;
  final String arabicMeaning;
  final String definition;

  Map<String, dynamic> toJson() {
    return {
      'term': term,
      'arabicMeaning': arabicMeaning,
      'definition': definition,
    };
  }

  factory KeyTerm.fromJson(Map<String, dynamic> json) {
    return KeyTerm(
      term: (json['term'] ?? '').toString(),
      arabicMeaning: (json['arabicMeaning'] ?? '').toString(),
      definition: (json['definition'] ?? '').toString(),
    );
  }

  KeyTerm copyWith({
    String? term,
    String? arabicMeaning,
    String? definition,
  }) {
    return KeyTerm(
      term: term ?? this.term,
      arabicMeaning: arabicMeaning ?? this.arabicMeaning,
      definition: definition ?? this.definition,
    );
  }
}

class TeachingStrategy {
  const TeachingStrategy({
    this.compassId,
    required this.name,
    this.english = '',
    this.categoryKey = '',
    required this.category,
    required this.description,
    required this.evidenceQuote,
    required this.timestamp,
    this.confidence = StrategyConfidence.medium,
  });

  final int? compassId;
  final String name;
  final String english;
  final String categoryKey;
  final String category;
  final String description;
  final String evidenceQuote;
  final String timestamp;
  final StrategyConfidence confidence;

  Map<String, dynamic> toJson() {
    return {
      'compassId': compassId,
      'name': name,
      'english': english,
      'categoryKey': categoryKey,
      'category': category,
      'description': description,
      'evidenceQuote': evidenceQuote,
      'timestamp': timestamp,
      'confidence': confidence.code,
    };
  }

  factory TeachingStrategy.fromJson(Map<String, dynamic> json) {
    final rawCompassId = json['compassId'];
    final compassId = rawCompassId is num
        ? rawCompassId.toInt()
        : int.tryParse((rawCompassId ?? '').toString());
    return TeachingStrategy(
      compassId: compassId != null && compassId >= 1 && compassId <= 122
          ? compassId
          : null,
      name: (json['name'] ?? '').toString(),
      english: (json['english'] ?? '').toString(),
      categoryKey: (json['categoryKey'] ?? '').toString(),
      category: (json['category'] ?? '').toString(),
      description: (json['description'] ?? '').toString(),
      evidenceQuote: (json['evidenceQuote'] ?? '').toString(),
      timestamp: (json['timestamp'] ?? '').toString(),
      confidence: StrategyConfidence.fromCode(json['confidence']?.toString()),
    );
  }

  TeachingStrategy copyWith({
    int? compassId,
    String? name,
    String? english,
    String? categoryKey,
    String? category,
    String? description,
    String? evidenceQuote,
    String? timestamp,
    StrategyConfidence? confidence,
  }) {
    return TeachingStrategy(
      compassId: compassId ?? this.compassId,
      name: name ?? this.name,
      english: english ?? this.english,
      categoryKey: categoryKey ?? this.categoryKey,
      category: category ?? this.category,
      description: description ?? this.description,
      evidenceQuote: evidenceQuote ?? this.evidenceQuote,
      timestamp: timestamp ?? this.timestamp,
      confidence: confidence ?? this.confidence,
    );
  }
}

class LessonClassification {
  const LessonClassification({
    required this.subject,
    required this.grade,
    required this.topic,
    this.detectedLanguage = LessonLanguage.mixed,
    this.objectives = const [],
    required this.overallRating,
    required this.evaluationSummary,
    this.strengths = const [],
    this.improvements = const [],
  });

  final String subject;
  final String grade;
  final String topic;
  final LessonLanguage detectedLanguage;
  final List<String> objectives;
  final double overallRating;
  final String evaluationSummary;
  final List<String> strengths;
  final List<String> improvements;

  Map<String, dynamic> toJson() {
    return {
      'subject': subject,
      'grade': grade,
      'topic': topic,
      'detectedLanguage': detectedLanguage.code,
      'objectives': objectives,
      'overallRating': overallRating.clamp(0.0, 5.0),
      'evaluationSummary': evaluationSummary,
      'strengths': strengths,
      'improvements': improvements,
    };
  }

  factory LessonClassification.fromJson(Map<String, dynamic> json) {
    final rawRating = json['overallRating'];
    double parsedRating = 0.0;
    if (rawRating is num) {
      parsedRating = rawRating.toDouble();
    } else if (rawRating != null) {
      parsedRating = double.tryParse(rawRating.toString()) ?? 0.0;
    }

    return LessonClassification(
      subject: (json['subject'] ?? '').toString(),
      grade: (json['grade'] ?? '').toString(),
      topic: (json['topic'] ?? '').toString(),
      detectedLanguage: LessonLanguage.fromCode(
        json['detectedLanguage']?.toString(),
      ),
      objectives: _stringList(json['objectives']),
      overallRating: parsedRating.clamp(0.0, 5.0).toDouble(),
      evaluationSummary: (json['evaluationSummary'] ?? '').toString(),
      strengths: _stringList(json['strengths']),
      improvements: _stringList(json['improvements']),
    );
  }

  LessonClassification copyWith({
    String? subject,
    String? grade,
    String? topic,
    LessonLanguage? detectedLanguage,
    List<String>? objectives,
    double? overallRating,
    String? evaluationSummary,
    List<String>? strengths,
    List<String>? improvements,
  }) {
    return LessonClassification(
      subject: subject ?? this.subject,
      grade: grade ?? this.grade,
      topic: topic ?? this.topic,
      detectedLanguage: detectedLanguage ?? this.detectedLanguage,
      objectives: objectives ?? this.objectives,
      overallRating: (overallRating ?? this.overallRating)
          .clamp(0.0, 5.0)
          .toDouble(),
      evaluationSummary: evaluationSummary ?? this.evaluationSummary,
      strengths: strengths ?? this.strengths,
      improvements: improvements ?? this.improvements,
    );
  }
}

class LessonSummary {
  const LessonSummary({
    required this.executiveSummary,
    this.keyPoints = const [],
    this.keyTerms = const [],
    this.questionsAsked = const [],
    this.homeworkAndActions = const [],
  });

  final String executiveSummary;
  final List<String> keyPoints;
  final List<KeyTerm> keyTerms;
  final List<String> questionsAsked;
  final List<String> homeworkAndActions;

  Map<String, dynamic> toJson() {
    return {
      'executiveSummary': executiveSummary,
      'keyPoints': keyPoints,
      'keyTerms': keyTerms.map((item) => item.toJson()).toList(),
      'questionsAsked': questionsAsked,
      'homeworkAndActions': homeworkAndActions,
    };
  }

  factory LessonSummary.fromJson(Map<String, dynamic> json) {
    final rawTerms = json['keyTerms'];
    final terms = <KeyTerm>[];
    if (rawTerms is List) {
      for (final item in rawTerms) {
        if (item is Map<String, dynamic>) {
          terms.add(KeyTerm.fromJson(item));
        } else if (item is Map) {
          terms.add(KeyTerm.fromJson(Map<String, dynamic>.from(item)));
        }
      }
    }

    return LessonSummary(
      executiveSummary: (json['executiveSummary'] ?? '').toString(),
      keyPoints: _stringList(json['keyPoints']),
      keyTerms: terms,
      questionsAsked: _stringList(json['questionsAsked']),
      homeworkAndActions: _stringList(json['homeworkAndActions']),
    );
  }

  LessonSummary copyWith({
    String? executiveSummary,
    List<String>? keyPoints,
    List<KeyTerm>? keyTerms,
    List<String>? questionsAsked,
    List<String>? homeworkAndActions,
  }) {
    return LessonSummary(
      executiveSummary: executiveSummary ?? this.executiveSummary,
      keyPoints: keyPoints ?? this.keyPoints,
      keyTerms: keyTerms ?? this.keyTerms,
      questionsAsked: questionsAsked ?? this.questionsAsked,
      homeworkAndActions: homeworkAndActions ?? this.homeworkAndActions,
    );
  }
}

List<String> _stringList(Object? value) {
  if (value is! List) return const [];
  return value
      .map((item) => item?.toString().trim() ?? '')
      .where((item) => item.isNotEmpty)
      .toList();
}
