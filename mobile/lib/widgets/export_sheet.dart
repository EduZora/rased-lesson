import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../models/lesson.dart';
import '../services/export_service.dart';
import '../theme/app_theme.dart';

/// Opens a modal bottom sheet allowing the user to export or copy [lesson] as
/// PDF, formatted TXT, structured JSON, or clipboard text.
Future<void> showExportSheet(
  BuildContext context,
  Lesson lesson, {
  bool initialIncludeOriginal = true,
}) {
  final messenger = ScaffoldMessenger.maybeOf(context);
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (sheetContext) => Directionality(
      textDirection: TextDirection.rtl,
      child: _ExportSheetContent(
        lesson: lesson,
        initialIncludeOriginal: initialIncludeOriginal,
        messenger: messenger,
      ),
    ),
  );
}

enum _ExportAction { pdf, text, json, copy }

class _ExportSheetContent extends StatefulWidget {
  const _ExportSheetContent({
    required this.lesson,
    required this.initialIncludeOriginal,
    required this.messenger,
  });

  final Lesson lesson;
  final bool initialIncludeOriginal;
  final ScaffoldMessengerState? messenger;

  @override
  State<_ExportSheetContent> createState() => _ExportSheetContentState();
}

class _ExportSheetContentState extends State<_ExportSheetContent> {
  static const ExportService _exportService = ExportService();

  late bool _includeOriginal;
  _ExportAction? _activeAction;

  @override
  void initState() {
    super.initState();
    _includeOriginal = widget.initialIncludeOriginal;
  }

  bool get _hasOriginalText =>
      widget.lesson.segments.any((s) => s.hasOriginalDifference);

  Future<void> _runAction(_ExportAction action) async {
    if (_activeAction != null) return;
    setState(() => _activeAction = action);

    String successMessage;
    try {
      switch (action) {
        case _ExportAction.pdf:
          await _exportService.sharePdf(
            widget.lesson,
            includeOriginal: _includeOriginal,
          );
          successMessage = 'تم تجهيز ملف PDF للمشاركة';
          break;
        case _ExportAction.text:
          await _exportService.shareText(
            widget.lesson,
            includeOriginal: _includeOriginal,
          );
          successMessage = 'تم تجهيز التقرير النصي (TXT) للمشاركة';
          break;
        case _ExportAction.json:
          await _exportService.shareJson(widget.lesson);
          successMessage = 'تم تجهيز ملف البيانات (JSON) للمشاركة';
          break;
        case _ExportAction.copy:
          final report = _exportService.buildTextReport(
            widget.lesson,
            includeOriginal: _includeOriginal,
          );
          await Clipboard.setData(ClipboardData(text: report));
          successMessage = 'تم نسخ الملخص والنص إلى الحافظة';
          break;
      }

      if (!mounted) return;
      Navigator.of(context).pop();
      _showSnackBar(successMessage, isError: false);
    } catch (error) {
      if (!mounted) return;
      setState(() => _activeAction = null);
      _showSnackBar(
        'تعذّر تصدير التقرير. حاول مرة أخرى.',
        isError: true,
      );
    }
  }

  void _showSnackBar(String message, {required bool isError}) {
    final targetMessenger = widget.messenger ?? ScaffoldMessenger.maybeOf(context);
    if (targetMessenger == null) return;
    final colorScheme = Theme.of(context).colorScheme;
    targetMessenger.hideCurrentSnackBar();
    targetMessenger.showSnackBar(
      SnackBar(
        content: Row(
          children: [
            Icon(
              isError
                  ? Icons.error_outline_rounded
                  : Icons.check_circle_outline_rounded,
              color: isError ? colorScheme.onError : Colors.white,
              size: 18,
            ),
            const SizedBox(width: 8),
            Expanded(child: Text(message)),
          ],
        ),
        backgroundColor: isError ? colorScheme.error : AppTheme.primaryTeal,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final isBusy = _activeAction != null;

    return SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(
        20,
        0,
        20,
        20 + MediaQuery.of(context).viewInsets.bottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  color: colorScheme.primaryContainer,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Icon(
                  Icons.ios_share_rounded,
                  color: colorScheme.onPrimaryContainer,
                  size: 20,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'تصدير ومشاركة التقرير',
                      style: theme.textTheme.titleLarge,
                    ),
                    Text(
                      widget.lesson.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Container(
            decoration: BoxDecoration(
              color: colorScheme.surfaceContainer,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: colorScheme.outlineVariant),
            ),
            child: SwitchListTile(
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 14,
                vertical: 2,
              ),
              value: _includeOriginal,
              onChanged: isBusy
                  ? null
                  : (value) => setState(() => _includeOriginal = value),
              title: Text(
                'تضمين النص الإنجليزي الأصلي',
                style: theme.textTheme.titleSmall,
              ),
              subtitle: Text(
                _hasOriginalText
                    ? 'إظهار المقاطع الأصلية أسفل الترجمة العربية'
                    : 'لا توجد مقاطع أصلية مختلفة عن النص العربي في هذه الحصة',
                style: theme.textTheme.bodySmall,
              ),
            ),
          ),
          const SizedBox(height: 16),
          _ExportOptionTile(
            icon: Icons.picture_as_pdf_rounded,
            iconColor: const Color(0xFFDC2626),
            title: 'PDF (مناسب للطباعة والمشاركة)',
            subtitle: 'تقرير عربي RTL منسّق بخط Tajawal يعمل دون إنترنت',
            isLoading: _activeAction == _ExportAction.pdf,
            enabled: !isBusy,
            onTap: () => _runAction(_ExportAction.pdf),
          ),
          const SizedBox(height: 10),
          _ExportOptionTile(
            icon: Icons.description_rounded,
            iconColor: AppTheme.primaryTeal,
            title: 'نص منسّق (TXT)',
            subtitle: 'ملف نصي شامل للملخص والاستراتيجيات والنص المفرّغ',
            isLoading: _activeAction == _ExportAction.text,
            enabled: !isBusy,
            onTap: () => _runAction(_ExportAction.text),
          ),
          const SizedBox(height: 10),
          _ExportOptionTile(
            icon: Icons.data_object_rounded,
            iconColor: AppTheme.secondaryIndigo,
            title: 'بيانات (JSON)',
            subtitle: 'نسخة مهيكلة كاملة مناسبة للأرشفة أو التحليل البرمجي',
            isLoading: _activeAction == _ExportAction.json,
            enabled: !isBusy,
            onTap: () => _runAction(_ExportAction.json),
          ),
          const SizedBox(height: 10),
          _ExportOptionTile(
            icon: Icons.content_copy_rounded,
            iconColor: AppTheme.accentAmber,
            title: 'نسخ الملخص والنص',
            subtitle: 'نسخ التقرير النصي الكامل مباشرة إلى الحافظة',
            isLoading: _activeAction == _ExportAction.copy,
            enabled: !isBusy,
            onTap: () => _runAction(_ExportAction.copy),
          ),
        ],
      ),
    );
  }
}

class _ExportOptionTile extends StatelessWidget {
  const _ExportOptionTile({
    required this.icon,
    required this.iconColor,
    required this.title,
    required this.subtitle,
    required this.isLoading,
    required this.enabled,
    required this.onTap,
  });

  final IconData icon;
  final Color iconColor;
  final String title;
  final String subtitle;
  final bool isLoading;
  final bool enabled;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final isDark = theme.brightness == Brightness.dark;
    final effectiveFg = isDark
        ? Color.lerp(iconColor, Colors.white, 0.28)!
        : iconColor;

    return Material(
      color: colorScheme.surfaceContainerLow,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        onTap: enabled ? onTap : null,
        borderRadius: BorderRadius.circular(14),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: colorScheme.outlineVariant),
          ),
          child: Row(
            children: [
              Container(
                width: 42,
                height: 42,
                decoration: BoxDecoration(
                  color: iconColor.withValues(alpha: isDark ? 0.20 : 0.10),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: isLoading
                    ? Center(
                        child: SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(
                            strokeWidth: 2.3,
                            color: effectiveFg,
                          ),
                        ),
                      )
                    : Icon(icon, color: effectiveFg, size: 22),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: theme.textTheme.titleSmall?.copyWith(
                        color: enabled || isLoading
                            ? colorScheme.onSurface
                            : colorScheme.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(subtitle, style: theme.textTheme.bodySmall),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Icon(
                Icons.chevron_left_rounded,
                color: colorScheme.onSurfaceVariant,
                size: 20,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
