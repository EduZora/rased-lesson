import 'package:material_ui/material_ui.dart';

import '../models/enums.dart';
import '../theme/app_theme.dart';

/// Pill badge indicating the detected language of a lesson or segment.
class LanguageBadge extends StatelessWidget {
  const LanguageBadge({
    super.key,
    required this.language,
    this.compact = false,
  });

  final LessonLanguage language;
  final bool compact;

  String get _label {
    if (!compact) return language.labelAr;
    switch (language) {
      case LessonLanguage.ar:
        return 'عربي';
      case LessonLanguage.en:
        return 'إنجليزي';
      case LessonLanguage.mixed:
        return 'ثنائي';
    }
  }

  IconData get _icon {
    switch (language) {
      case LessonLanguage.ar:
        return Icons.menu_book_rounded;
      case LessonLanguage.en:
        return Icons.g_translate_rounded;
      case LessonLanguage.mixed:
        return Icons.translate_rounded;
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final baseColor = AppTheme.languageColor(language);
    final foregroundColor = isDark
        ? Color.lerp(baseColor, Colors.white, 0.35)!
        : baseColor;
    final bgColor = baseColor.withValues(alpha: isDark ? 0.22 : 0.11);
    final borderColor = baseColor.withValues(alpha: isDark ? 0.45 : 0.28);

    return Container(
      padding: EdgeInsets.symmetric(
        horizontal: compact ? 8 : 10,
        vertical: compact ? 3 : 5,
      ),
      decoration: BoxDecoration(
        color: bgColor,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: borderColor, width: 1),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(_icon, size: compact ? 12.5 : 14, color: foregroundColor),
          SizedBox(width: compact ? 4 : 5),
          Text(
            _label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontFamily: AppTheme.fontFamily,
              fontSize: compact ? 11 : 12,
              fontWeight: FontWeight.w700,
              color: foregroundColor,
              height: 1.2,
            ),
          ),
        ],
      ),
    );
  }
}

/// Pill badge displaying strategy detection confidence level.
class ConfidenceBadge extends StatelessWidget {
  const ConfidenceBadge({super.key, required this.confidence});

  final StrategyConfidence confidence;

  IconData get _icon {
    switch (confidence) {
      case StrategyConfidence.high:
        return Icons.verified_rounded;
      case StrategyConfidence.medium:
        return Icons.adjust_rounded;
      case StrategyConfidence.low:
        return Icons.info_outline_rounded;
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final baseColor = AppTheme.confidenceColor(confidence);
    final foregroundColor = isDark
        ? Color.lerp(baseColor, Colors.white, 0.38)!
        : baseColor;
    final bgColor = baseColor.withValues(alpha: isDark ? 0.22 : 0.11);
    final borderColor = baseColor.withValues(alpha: isDark ? 0.45 : 0.28);

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(
        color: bgColor,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: borderColor, width: 1),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(_icon, size: 13.5, color: foregroundColor),
          const SizedBox(width: 4),
          Text(
            'ثقة ${confidence.labelAr}',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontFamily: AppTheme.fontFamily,
              fontSize: 11.5,
              fontWeight: FontWeight.w700,
              color: foregroundColor,
              height: 1.2,
            ),
          ),
        ],
      ),
    );
  }
}
