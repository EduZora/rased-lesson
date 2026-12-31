import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../models/lesson.dart';
import '../models/lesson_analysis.dart';
import '../models/transcript_segment.dart';
import '../theme/app_theme.dart';
import '../widgets/export_sheet.dart';
import '../widgets/language_badge.dart';

/// Four-tab detail view displaying transcript, structured summary,
/// pedagogical classification, and detected active-learning strategies.
class LessonDetailScreen extends StatefulWidget {
  const LessonDetailScreen({
    super.key,
    required this.lesson,
    required this.defaultShowOriginal,
    required this.onLessonUpdated,
    required this.onLessonDeleted,
  });

  final Lesson lesson;
  final bool defaultShowOriginal;
  final Future<void> Function(Lesson updated) onLessonUpdated;
  final Future<void> Function(String lessonId) onLessonDeleted;

  @override
  State<LessonDetailScreen> createState() => _LessonDetailScreenState();
}

class _LessonDetailScreenState extends State<LessonDetailScreen>
    with SingleTickerProviderStateMixin {
  late Lesson _lesson;
  late TabController _tabController;
  late bool _showOriginal;
  final TextEditingController _searchController = TextEditingController();
  final ScrollController _transcriptScrollController = ScrollController();

  String _searchQuery = '';
  final Set<int> _checkedHomework = <int>{};
  final Map<String, GlobalKey> _segmentKeys = <String, GlobalKey>{};
  String? _highlightedSegmentKey;
  Timer? _highlightTimer;
  bool _isSavingRating = false;
  bool _isDeleting = false;

  @override
  void initState() {
    super.initState();
    _lesson = widget.lesson;
    _showOriginal = widget.defaultShowOriginal;
    _tabController = TabController(length: 4, vsync: this);
  }

  @override
  void didUpdateWidget(covariant LessonDetailScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.lesson.id != oldWidget.lesson.id) {
      _lesson = widget.lesson;
      _checkedHomework.clear();
      _segmentKeys.clear();
      _highlightedSegmentKey = null;
      _searchController.clear();
      _searchQuery = '';
    } else if (widget.lesson != oldWidget.lesson) {
      _lesson = widget.lesson;
    }
    if (widget.defaultShowOriginal != oldWidget.defaultShowOriginal) {
      _showOriginal = widget.defaultShowOriginal;
    }
  }

  @override
  void dispose() {
    _highlightTimer?.cancel();
    _tabController.dispose();
    _searchController.dispose();
    _transcriptScrollController.dispose();
    super.dispose();
  }

  String _segmentKeyId(TranscriptSegment segment, int index) {
    final trimmed = segment.id.trim();
    return trimmed.isNotEmpty ? trimmed : 'segment-$index-${segment.startTime}';
  }

  GlobalKey _keyForSegment(String id) {
    return _segmentKeys.putIfAbsent(id, () => GlobalKey());
  }

  int _parseTimestampSeconds(String raw) {
    final match = RegExp(r'(\d{1,2}):(\d{2})(?::(\d{2}))?').firstMatch(raw);
    if (match == null) return -1;
    final p1 = int.tryParse(match.group(1)!) ?? 0;
    final p2 = int.tryParse(match.group(2)!) ?? 0;
    final p3 = match.group(3) != null ? int.tryParse(match.group(3)!) ?? 0 : -1;
    if (p3 >= 0) {
      return p1 * 3600 + p2 * 60 + p3;
    }
    return p1 * 60 + p2;
  }

  int _findSegmentIndexForTimestamp(String timestamp) {
    final segments = _lesson.segments;
    if (segments.isEmpty) return -1;

    final normalized = timestamp.trim();
    for (var i = 0; i < segments.length; i++) {
      if (segments[i].startTime.trim() == normalized) return i;
    }

    final targetSec = _parseTimestampSeconds(normalized);
    if (targetSec < 0) return 0;

    int bestEarlierIndex = 0;
    int bestEarlierDiff = 1 << 30;
    for (var i = 0; i < segments.length; i++) {
      final startSec = _parseTimestampSeconds(segments[i].startTime);
      final endSec = _parseTimestampSeconds(segments[i].endTime);
      if (startSec >= 0 && endSec >= startSec) {
        if (targetSec >= startSec && targetSec <= endSec) {
          return i;
        }
      }
      if (startSec >= 0 && startSec <= targetSec) {
        final diff = targetSec - startSec;
        if (diff < bestEarlierDiff) {
          bestEarlierDiff = diff;
          bestEarlierIndex = i;
        }
      }
    }
    return bestEarlierIndex;
  }

  void _jumpToTimestamp(String timestamp) {
    final targetIndex = _findSegmentIndexForTimestamp(timestamp);
    if (targetIndex < 0) {
      _tabController.animateTo(0);
      return;
    }

    final targetKeyId = _segmentKeyId(_lesson.segments[targetIndex], targetIndex);

    if (_searchQuery.isNotEmpty) {
      setState(() {
        _searchController.clear();
        _searchQuery = '';
      });
    }

    _tabController.animateTo(0);

    setState(() {
      _highlightedSegmentKey = targetKeyId;
    });

    _highlightTimer?.cancel();
    _highlightTimer = Timer(const Duration(milliseconds: 2800), () {
      if (mounted && _highlightedSegmentKey == targetKeyId) {
        setState(() => _highlightedSegmentKey = null);
      }
    });

    // Wait briefly so the TabBarView transitions in and builds the item.
    Future<void>.delayed(const Duration(milliseconds: 280), () {
      if (!mounted) return;
      final itemContext = _segmentKeys[targetKeyId]?.currentContext;
      if (itemContext != null && itemContext.mounted) {
        Scrollable.ensureVisible(
          itemContext,
          duration: const Duration(milliseconds: 380),
          curve: Curves.easeOutCubic,
          alignment: 0.15,
        );
        return;
      }
      if (_transcriptScrollController.hasClients) {
        final maxExtent = _transcriptScrollController.position.maxScrollExtent;
        final ratio = _lesson.segments.length <= 1
            ? 0.0
            : targetIndex / (_lesson.segments.length - 1);
        _transcriptScrollController.animateTo(
          (maxExtent * ratio).clamp(0.0, maxExtent),
          duration: const Duration(milliseconds: 360),
          curve: Curves.easeOutCubic,
        ).then((_) {
          if (!mounted) return;
          WidgetsBinding.instance.addPostFrameCallback((_) {
            final delayedCtx = _segmentKeys[targetKeyId]?.currentContext;
            if (delayedCtx != null) {
              Scrollable.ensureVisible(
                delayedCtx,
                duration: const Duration(milliseconds: 260),
                curve: Curves.easeOutCubic,
                alignment: 0.15,
              );
            }
          });
        });
      }
    });
  }

  void _showSnackBar(String message, {bool isError = false}) {
    if (!mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    final colorScheme = Theme.of(context).colorScheme;
    messenger.hideCurrentSnackBar();
    messenger.showSnackBar(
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

  Future<void> _copyFullTranscript() async {
    final buffer = StringBuffer();
    buffer.writeln(_lesson.title);
    buffer.writeln();

    if (_lesson.segments.isEmpty) {
      buffer.write(_lesson.rawTranscript);
    } else {
      for (final segment in _lesson.segments) {
        final range = segment.endTime.trim().isNotEmpty
            ? '${segment.startTime} - ${segment.endTime}'
            : segment.startTime;
        final parts = <String>[
          '[$range]',
          if (segment.sectionTitle != null &&
              segment.sectionTitle!.trim().isNotEmpty)
            segment.sectionTitle!.trim(),
          if (segment.speaker != null && segment.speaker!.trim().isNotEmpty)
            segment.speaker!.trim(),
        ];
        buffer.writeln(parts.join(' '));
        buffer.writeln(segment.arabicText);
        if (_showOriginal && segment.hasOriginalDifference) {
          buffer.writeln('الأصل: ${segment.originalText}');
        }
        buffer.writeln();
      }
    }

    await Clipboard.setData(ClipboardData(text: buffer.toString().trim()));
    _showSnackBar('تم نسخ النص المفرّغ بالكامل');
  }

  Future<void> _updateRating(int stars) async {
    if (_isSavingRating) return;
    final previous = _lesson;
    final updated = _lesson.copyWith(
      classification: _lesson.classification.copyWith(
        overallRating: stars.toDouble(),
      ),
    );

    setState(() {
      _lesson = updated;
      _isSavingRating = true;
    });

    try {
      await widget.onLessonUpdated(updated);
      if (!mounted) return;
      _showSnackBar('تم تحديث التقييم إلى $stars من 5');
    } catch (_) {
      if (!mounted) return;
      setState(() => _lesson = previous);
      _showSnackBar('تعذّر حفظ التقييم الجديد', isError: true);
    } finally {
      if (mounted) {
        setState(() => _isSavingRating = false);
      }
    }
  }

  Future<void> _showRenameDialog() async {
    final controller = TextEditingController(text: _lesson.title);
    final newTitle = await showDialog<String>(
      context: context,
      builder: (dialogContext) => Directionality(
        textDirection: TextDirection.rtl,
        child: AlertDialog(
          title: const Text('تعديل عنوان الحصة'),
          content: TextField(
            controller: controller,
            autofocus: true,
            textInputAction: TextInputAction.done,
            maxLines: 2,
            minLines: 1,
            decoration: const InputDecoration(
              labelText: 'عنوان الحصة',
              hintText: 'أدخل عنواناً واضحاً للحصة',
            ),
            onSubmitted: (value) {
              final trimmed = value.trim();
              if (trimmed.isNotEmpty) {
                Navigator.of(dialogContext).pop(trimmed);
              }
            },
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(),
              child: const Text('إلغاء'),
            ),
            FilledButton(
              onPressed: () {
                final trimmed = controller.text.trim();
                if (trimmed.isEmpty) return;
                Navigator.of(dialogContext).pop(trimmed);
              },
              child: const Text('حفظ'),
            ),
          ],
        ),
      ),
    );
    controller.dispose();

    if (newTitle == null || newTitle == _lesson.title || !mounted) return;

    final previous = _lesson;
    final updated = _lesson.copyWith(title: newTitle);
    setState(() => _lesson = updated);

    try {
      await widget.onLessonUpdated(updated);
      _showSnackBar('تم تحديث عنوان الحصة');
    } catch (_) {
      if (!mounted) return;
      setState(() => _lesson = previous);
      _showSnackBar('تعذّر حفظ العنوان الجديد', isError: true);
    }
  }

  Future<void> _confirmDelete() async {
    if (_isDeleting) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) {
        final colorScheme = Theme.of(dialogContext).colorScheme;
        return Directionality(
          textDirection: TextDirection.rtl,
          child: AlertDialog(
            title: const Text('حذف الحصة'),
            content: Text(
              'هل أنت متأكد من حذف «${_lesson.title}»؟ لا يمكن التراجع عن هذا الإجراء.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(dialogContext).pop(false),
                child: const Text('إلغاء'),
              ),
              FilledButton(
                onPressed: () => Navigator.of(dialogContext).pop(true),
                style: FilledButton.styleFrom(
                  backgroundColor: colorScheme.error,
                  foregroundColor: colorScheme.onError,
                ),
                child: const Text('حذف'),
              ),
            ],
          ),
        );
      },
    );

    if (confirmed != true || !mounted) return;

    setState(() => _isDeleting = true);
    try {
      await widget.onLessonDeleted(_lesson.id);
      if (!mounted) return;
      Navigator.of(context).pop();
    } catch (_) {
      if (!mounted) return;
      setState(() => _isDeleting = false);
      _showSnackBar('تعذّر حذف الحصة. حاول مرة أخرى.', isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final isDark = theme.brightness == Brightness.dark;

    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(
          titleSpacing: 0,
          title: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Flexible(
                    child: Text(
                      _lesson.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  if (_lesson.isSample) ...[
                    const SizedBox(width: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 2,
                      ),
                      decoration: BoxDecoration(
                        color: colorScheme.tertiaryContainer,
                        borderRadius: BorderRadius.circular(999),
                        border: Border.all(
                          color: AppTheme.accentAmber.withValues(
                            alpha: isDark ? 0.5 : 0.35,
                          ),
                        ),
                      ),
                      child: Text(
                        'نموذجي',
                        style: TextStyle(
                          fontFamily: AppTheme.fontFamily,
                          fontSize: 10.5,
                          fontWeight: FontWeight.w700,
                          color: colorScheme.onTertiaryContainer,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
              Text(
                '${_lesson.classification.subject} • ${_lesson.classification.grade}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.labelMedium,
              ),
            ],
          ),
          actions: [
            IconButton(
              tooltip: 'تصدير التقرير',
              icon: const Icon(Icons.ios_share_rounded),
              onPressed: _isDeleting
                  ? null
                  : () => showExportSheet(
                      context,
                      _lesson,
                      initialIncludeOriginal: _showOriginal,
                    ),
            ),
            PopupMenuButton<String>(
              tooltip: 'المزيد من الخيارات',
              enabled: !_isDeleting,
              onSelected: (value) {
                if (value == 'rename') {
                  _showRenameDialog();
                } else if (value == 'delete') {
                  _confirmDelete();
                }
              },
              itemBuilder: (context) => [
                const PopupMenuItem<String>(
                  value: 'rename',
                  child: Row(
                    children: [
                      Icon(Icons.edit_rounded, size: 19),
                      SizedBox(width: 10),
                      Text('تعديل العنوان'),
                    ],
                  ),
                ),
                PopupMenuItem<String>(
                  value: 'delete',
                  child: Row(
                    children: [
                      Icon(
                        Icons.delete_outline_rounded,
                        size: 19,
                        color: colorScheme.error,
                      ),
                      const SizedBox(width: 10),
                      Text(
                        'حذف الحصة',
                        style: TextStyle(color: colorScheme.error),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ],
          bottom: TabBar(
            controller: _tabController,
            isScrollable: true,
            tabAlignment: TabAlignment.start,
            indicatorWeight: 3,
            indicatorSize: TabBarIndicatorSize.label,
            tabs: const [
              Tab(text: 'النص المفرّغ'),
              Tab(text: 'الملخص المنظم'),
              Tab(text: 'تصنيف الحصة'),
              Tab(text: 'الاستراتيجيات'),
            ],
          ),
        ),
        body: TabBarView(
          controller: _tabController,
          children: [
            _buildTranscriptTab(context),
            _buildSummaryTab(context),
            _buildClassificationTab(context),
            _buildStrategiesTab(context),
          ],
        ),
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Tab 1: النص المفرّغ
  // ---------------------------------------------------------------------------

  List<({int index, TranscriptSegment segment})> _filteredSegments() {
    final query = _searchQuery.trim().toLowerCase();
    final results = <({int index, TranscriptSegment segment})>[];
    for (var i = 0; i < _lesson.segments.length; i++) {
      final seg = _lesson.segments[i];
      if (query.isEmpty ||
          seg.arabicText.toLowerCase().contains(query) ||
          seg.originalText.toLowerCase().contains(query) ||
          (seg.sectionTitle ?? '').toLowerCase().contains(query) ||
          (seg.speaker ?? '').toLowerCase().contains(query) ||
          seg.startTime.toLowerCase().contains(query) ||
          seg.endTime.toLowerCase().contains(query)) {
        results.add((index: i, segment: seg));
      }
    }
    return results;
  }

  TextSpan _buildHighlightedSpan(
    BuildContext context,
    String text,
    String query, {
    required TextStyle baseStyle,
  }) {
    final trimmedQuery = query.trim();
    if (trimmedQuery.isEmpty || text.isEmpty) {
      return TextSpan(text: text, style: baseStyle);
    }

    final lowerText = text.toLowerCase();
    final lowerQuery = trimmedQuery.toLowerCase();
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final highlightStyle = baseStyle.copyWith(
      backgroundColor: isDark
          ? AppTheme.accentAmber.withValues(alpha: 0.42)
          : const Color(0xFFFDE68A),
      color: isDark ? Colors.white : const Color(0xFF0F172A),
      fontWeight: FontWeight.w700,
    );

    final spans = <InlineSpan>[];
    var start = 0;
    while (true) {
      final matchIndex = lowerText.indexOf(lowerQuery, start);
      if (matchIndex < 0) {
        if (start < text.length) {
          spans.add(TextSpan(text: text.substring(start), style: baseStyle));
        }
        break;
      }
      if (matchIndex > start) {
        spans.add(
          TextSpan(text: text.substring(start, matchIndex), style: baseStyle),
        );
      }
      final matchEnd = matchIndex + lowerQuery.length;
      spans.add(
        TextSpan(text: text.substring(matchIndex, matchEnd), style: highlightStyle),
      );
      start = matchEnd;
    }

    return TextSpan(children: spans);
  }

  Widget _buildTranscriptTab(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final isDark = theme.brightness == Brightness.dark;
    final filtered = _filteredSegments();
    final hasAnyOriginalDiff = _lesson.segments.any(
      (segment) => segment.hasOriginalDifference,
    );

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 10),
          child: Column(
            children: [
              TextField(
                controller: _searchController,
                onChanged: (value) => setState(() => _searchQuery = value),
                textInputAction: TextInputAction.search,
                decoration: InputDecoration(
                  hintText: 'ابحث في النص المفرّغ أو العناوين أو المتحدثين...',
                  prefixIcon: const Icon(Icons.search_rounded),
                  suffixIcon: _searchQuery.isNotEmpty
                      ? IconButton(
                          tooltip: 'مسح البحث',
                          icon: const Icon(Icons.close_rounded),
                          onPressed: () {
                            _searchController.clear();
                            setState(() => _searchQuery = '');
                          },
                        )
                      : null,
                ),
              ),
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 6,
                ),
                decoration: BoxDecoration(
                  color: colorScheme.surface,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: colorScheme.outlineVariant),
                ),
                child: Wrap(
                  alignment: WrapAlignment.spaceBetween,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  spacing: 8,
                  runSpacing: 4,
                  children: [
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Switch(
                          value: _showOriginal,
                          onChanged: hasAnyOriginalDiff
                              ? (value) => setState(() => _showOriginal = value)
                              : null,
                        ),
                        const SizedBox(width: 4),
                        Text(
                          'إظهار النص الأصلي',
                          style: theme.textTheme.titleSmall?.copyWith(
                            color: hasAnyOriginalDiff
                                ? colorScheme.onSurface
                                : colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ),
                    TextButton.icon(
                      onPressed: _copyFullTranscript,
                      icon: const Icon(Icons.copy_rounded, size: 17),
                      label: const Text('نسخ النص الكامل'),
                    ),
                  ],
                ),
              ),
              if (_searchQuery.trim().isNotEmpty) ...[
                const SizedBox(height: 8),
                Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: Text(
                    'نتائج البحث: ${filtered.length} من ${_lesson.segments.length} مقطع',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: colorScheme.primary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
        Expanded(
          child: _lesson.segments.isEmpty
              ? ListView(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
                  children: [
                    if (_lesson.rawTranscript.trim().isEmpty)
                      _buildEmptyCard(
                        context,
                        icon: Icons.subtitles_off_rounded,
                        title: 'لا يوجد نص مفرّغ متاح',
                        subtitle: 'لم يتم العثور على مقاطع مفرّغة لهذه الحصة.',
                      )
                    else
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(16),
                          child: Text.rich(
                            _buildHighlightedSpan(
                              context,
                              _lesson.rawTranscript,
                              _searchQuery,
                              baseStyle: theme.textTheme.bodyLarge!,
                            ),
                          ),
                        ),
                      ),
                  ],
                )
              : filtered.isEmpty
              ? ListView(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
                  children: [
                    _buildEmptyCard(
                      context,
                      icon: Icons.search_off_rounded,
                      title: 'لا توجد نتائج مطابقة',
                      subtitle:
                          'جرّب كلمات بحث مختلفة أو امسح مربع البحث لعرض جميع المقاطع.',
                    ),
                  ],
                )
              : ListView.separated(
                  controller: _transcriptScrollController,
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 28),
                  itemCount: filtered.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 12),
                  itemBuilder: (context, listIndex) {
                    final entry = filtered[listIndex];
                    final seg = entry.segment;
                    final segKeyId = _segmentKeyId(seg, entry.index);
                    final isHighlighted = _highlightedSegmentKey == segKeyId;
                    final rangeText = seg.endTime.trim().isNotEmpty
                        ? '${seg.startTime}–${seg.endTime}'
                        : seg.startTime;

                    return AnimatedContainer(
                      key: _keyForSegment(segKeyId),
                      duration: const Duration(milliseconds: 300),
                      decoration: BoxDecoration(
                        color: isHighlighted
                            ? colorScheme.primaryContainer.withValues(
                                alpha: isDark ? 0.30 : 0.45,
                              )
                            : colorScheme.surface,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(
                          color: isHighlighted
                              ? colorScheme.primary
                              : colorScheme.outlineVariant,
                          width: isHighlighted ? 1.8 : 1,
                        ),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(15),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Wrap(
                              spacing: 8,
                              runSpacing: 6,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                Directionality(
                                  textDirection: TextDirection.ltr,
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 9,
                                      vertical: 3,
                                    ),
                                    decoration: BoxDecoration(
                                      color: colorScheme.primaryContainer,
                                      borderRadius: BorderRadius.circular(999),
                                    ),
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Icon(
                                          Icons.schedule_rounded,
                                          size: 13,
                                          color: colorScheme.onPrimaryContainer,
                                        ),
                                        const SizedBox(width: 4),
                                        Text(
                                          rangeText,
                                          style: TextStyle(
                                            fontFamily: AppTheme.fontFamily,
                                            fontSize: 11.5,
                                            fontWeight: FontWeight.w700,
                                            color:
                                                colorScheme.onPrimaryContainer,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                                if (seg.speaker != null &&
                                    seg.speaker!.trim().isNotEmpty)
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 9,
                                      vertical: 3,
                                    ),
                                    decoration: BoxDecoration(
                                      color: colorScheme.surfaceContainer,
                                      borderRadius: BorderRadius.circular(999),
                                    ),
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Icon(
                                          Icons.person_outline_rounded,
                                          size: 13,
                                          color: colorScheme.onSurfaceVariant,
                                        ),
                                        const SizedBox(width: 4),
                                        Text(
                                          seg.speaker!.trim(),
                                          style: TextStyle(
                                            fontFamily: AppTheme.fontFamily,
                                            fontSize: 11.5,
                                            fontWeight: FontWeight.w600,
                                            color: colorScheme.onSurfaceVariant,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                LanguageBadge(
                                  language: seg.detectedLanguage,
                                  compact: true,
                                ),
                              ],
                            ),
                            if (seg.sectionTitle != null &&
                                seg.sectionTitle!.trim().isNotEmpty) ...[
                              const SizedBox(height: 10),
                              Text.rich(
                                _buildHighlightedSpan(
                                  context,
                                  seg.sectionTitle!.trim(),
                                  _searchQuery,
                                  baseStyle: theme.textTheme.titleSmall!.copyWith(
                                    color: colorScheme.primary,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            ],
                            const SizedBox(height: 8),
                            Text.rich(
                              _buildHighlightedSpan(
                                context,
                                seg.arabicText,
                                _searchQuery,
                                baseStyle: theme.textTheme.bodyLarge!.copyWith(
                                  height: 1.65,
                                ),
                              ),
                            ),
                            if (_showOriginal && seg.hasOriginalDifference) ...[
                              const SizedBox(height: 12),
                              Container(
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: colorScheme.surfaceContainer,
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(
                                    color: colorScheme.outlineVariant,
                                  ),
                                ),
                                child: Column(
                                  crossAxisAlignment:
                                      CrossAxisAlignment.stretch,
                                  children: [
                                    Row(
                                      children: [
                                        Icon(
                                          Icons.translate_rounded,
                                          size: 14,
                                          color: colorScheme.onSurfaceVariant,
                                        ),
                                        const SizedBox(width: 5),
                                        Text(
                                          'النص الأصلي',
                                          style: theme.textTheme.labelMedium
                                              ?.copyWith(
                                                fontWeight: FontWeight.w700,
                                              ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 6),
                                    Directionality(
                                      textDirection: TextDirection.ltr,
                                      child: Text.rich(
                                        _buildHighlightedSpan(
                                          context,
                                          seg.originalText,
                                          _searchQuery,
                                          baseStyle: theme.textTheme.bodyMedium!
                                              .copyWith(
                                                color: colorScheme
                                                    .onSurfaceVariant,
                                                height: 1.55,
                                              ),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }

  // ---------------------------------------------------------------------------
  // Tab 2: الملخص المنظم
  // ---------------------------------------------------------------------------

  Widget _buildSummaryTab(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final summary = _lesson.summary;

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
      children: [
        // Executive summary
        Card(
          color: colorScheme.primaryContainer.withValues(
            alpha: theme.brightness == Brightness.dark ? 0.25 : 0.42,
          ),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
            side: BorderSide(
              color: colorScheme.primary.withValues(alpha: 0.28),
            ),
          ),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _SectionHeader(
                  icon: Icons.auto_awesome_rounded,
                  title: 'الملخص التنفيذي',
                  color: colorScheme.primary,
                ),
                const SizedBox(height: 10),
                Text(
                  summary.executiveSummary.trim().isEmpty
                      ? 'لا يتوفر ملخص تنفيذي لهذه الحصة.'
                      : summary.executiveSummary,
                  style: theme.textTheme.bodyLarge?.copyWith(height: 1.65),
                ),
              ],
            ),
          ),
        ),

        if (summary.keyPoints.isNotEmpty) ...[
          const SizedBox(height: 14),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _SectionHeader(
                    icon: Icons.format_list_numbered_rtl_rounded,
                    title: 'أهم النقاط المستخلصة',
                    color: AppTheme.secondaryIndigo,
                  ),
                  const SizedBox(height: 12),
                  for (var i = 0; i < summary.keyPoints.length; i++) ...[
                    if (i > 0) const SizedBox(height: 10),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Container(
                          width: 24,
                          height: 24,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: colorScheme.secondaryContainer,
                            shape: BoxShape.circle,
                          ),
                          child: Text(
                            '${i + 1}',
                            style: TextStyle(
                              fontFamily: AppTheme.fontFamily,
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: colorScheme.onSecondaryContainer,
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            summary.keyPoints[i],
                            style: theme.textTheme.bodyMedium?.copyWith(
                              height: 1.55,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],

        if (summary.keyTerms.isNotEmpty) ...[
          const SizedBox(height: 14),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _SectionHeader(
                    icon: Icons.menu_book_rounded,
                    title: 'المصطلحات والمفاهيم الأساسية',
                    color: colorScheme.primary,
                    trailing: _CountPill(count: summary.keyTerms.length),
                  ),
                  const SizedBox(height: 12),
                  for (var i = 0; i < summary.keyTerms.length; i++) ...[
                    if (i > 0) const SizedBox(height: 10),
                    _KeyTermCard(term: summary.keyTerms[i]),
                  ],
                ],
              ),
            ),
          ),
        ],

        if (summary.questionsAsked.isNotEmpty) ...[
          const SizedBox(height: 14),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _SectionHeader(
                    icon: Icons.quiz_outlined,
                    title: 'الأسئلة المطروحة في الحصة',
                    color: AppTheme.accentAmber,
                  ),
                  const SizedBox(height: 12),
                  for (var i = 0; i < summary.questionsAsked.length; i++) ...[
                    if (i > 0) const Divider(height: 18),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(
                          Icons.help_outline_rounded,
                          size: 19,
                          color: colorScheme.tertiary,
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            summary.questionsAsked[i],
                            style: theme.textTheme.bodyMedium?.copyWith(
                              height: 1.55,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],

        if (summary.homeworkAndActions.isNotEmpty) ...[
          const SizedBox(height: 14),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _SectionHeader(
                    icon: Icons.task_alt_rounded,
                    title: 'الواجبات والمهام المقترحة',
                    color: colorScheme.primary,
                    trailing: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 9,
                        vertical: 3,
                      ),
                      decoration: BoxDecoration(
                        color: colorScheme.primaryContainer,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        '${_checkedHomework.length} / ${summary.homeworkAndActions.length} مكتمل',
                        style: TextStyle(
                          fontFamily: AppTheme.fontFamily,
                          fontSize: 11.5,
                          fontWeight: FontWeight.w700,
                          color: colorScheme.onPrimaryContainer,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 8),
                  for (var i = 0; i < summary.homeworkAndActions.length; i++)
                    CheckboxListTile(
                      value: _checkedHomework.contains(i),
                      contentPadding: EdgeInsets.zero,
                      controlAffinity: ListTileControlAffinity.leading,
                      onChanged: (checked) {
                        setState(() {
                          if (checked == true) {
                            _checkedHomework.add(i);
                          } else {
                            _checkedHomework.remove(i);
                          }
                        });
                      },
                      title: Text(
                        summary.homeworkAndActions[i],
                        style: theme.textTheme.bodyMedium?.copyWith(
                          decoration: _checkedHomework.contains(i)
                              ? TextDecoration.lineThrough
                              : null,
                          color: _checkedHomework.contains(i)
                              ? colorScheme.onSurfaceVariant
                              : colorScheme.onSurface,
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }

  // ---------------------------------------------------------------------------
  // Tab 3: تصنيف الحصة
  // ---------------------------------------------------------------------------

  Widget _buildClassificationTab(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final isDark = theme.brightness == Brightness.dark;
    final classification = _lesson.classification;

    final strengthsBg = isDark
        ? const Color(0xFF064E3B).withValues(alpha: 0.30)
        : const Color(0xFFECFDF5);
    final strengthsBorder = isDark
        ? const Color(0xFF10B981).withValues(alpha: 0.40)
        : const Color(0xFFA7F3D0);
    final strengthsAccent = isDark
        ? const Color(0xFF34D399)
        : AppTheme.primaryTeal;

    final improveBg = isDark
        ? const Color(0xFF78350F).withValues(alpha: 0.28)
        : const Color(0xFFFFFBEB);
    final improveBorder = isDark
        ? const Color(0xFFF59E0B).withValues(alpha: 0.42)
        : const Color(0xFFFDE68A);
    final improveAccent = isDark
        ? const Color(0xFFFBBF24)
        : AppTheme.accentAmber;

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
      children: [
        // Metadata grid
        LayoutBuilder(
          builder: (context, constraints) {
            final itemWidth = (constraints.maxWidth - 10) / 2;
            return Wrap(
              spacing: 10,
              runSpacing: 10,
              children: [
                _MetaTile(
                  width: itemWidth,
                  icon: Icons.school_outlined,
                  label: 'المادة',
                  value: classification.subject,
                ),
                _MetaTile(
                  width: itemWidth,
                  icon: Icons.groups_outlined,
                  label: 'الصف',
                  value: classification.grade,
                ),
                _MetaTile(
                  width: itemWidth,
                  icon: Icons.topic_outlined,
                  label: 'الموضوع',
                  value: classification.topic,
                ),
                _MetaTile(
                  width: itemWidth,
                  icon: Icons.translate_rounded,
                  label: 'اللغة المكتشفة',
                  valueWidget: LanguageBadge(
                    language: classification.detectedLanguage,
                    compact: true,
                  ),
                ),
                _MetaTile(
                  width: itemWidth,
                  icon: Icons.mic_none_rounded,
                  label: 'المصدر',
                  value: _lesson.sourceType.labelAr,
                ),
                _MetaTile(
                  width: itemWidth,
                  icon: Icons.timer_outlined,
                  label: 'المدة',
                  value: _lesson.formattedDuration,
                  valueLtr: true,
                ),
              ],
            );
          },
        ),
        const SizedBox(height: 14),

        // Interactive rating card
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: _SectionHeader(
                        icon: Icons.star_rounded,
                        title: 'التقييم العام للحصة',
                        color: AppTheme.accentAmber,
                      ),
                    ),
                    Directionality(
                      textDirection: TextDirection.ltr,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: colorScheme.tertiaryContainer,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          '${classification.overallRating.toStringAsFixed(1)} / 5.0',
                          style: TextStyle(
                            fontFamily: AppTheme.fontFamily,
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                            color: colorScheme.onTertiaryContainer,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: List.generate(5, (index) {
                    final starValue = index + 1;
                    final rating = classification.overallRating;
                    final IconData iconData;
                    if (rating >= starValue - 0.2) {
                      iconData = Icons.star_rounded;
                    } else if (rating >= starValue - 0.7) {
                      iconData = Icons.star_half_rounded;
                    } else {
                      iconData = Icons.star_border_rounded;
                    }
                    final isFilled = iconData != Icons.star_border_rounded;

                    return IconButton(
                      onPressed: _isSavingRating
                          ? null
                          : () => _updateRating(starValue),
                      tooltip: 'تقييم $starValue من 5',
                      iconSize: 36,
                      icon: Icon(
                        iconData,
                        color: isFilled
                            ? AppTheme.accentAmber
                            : colorScheme.outline,
                      ),
                    );
                  }),
                ),
                Text(
                  _isSavingRating
                      ? 'جارٍ حفظ التقييم...'
                      : 'اضغط على النجوم لتعديل التقييم وحفظه تلقائياً',
                  textAlign: TextAlign.center,
                  style: theme.textTheme.bodySmall,
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),

        // Evaluation summary
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _SectionHeader(
                  icon: Icons.analytics_outlined,
                  title: 'ملخص التقييم التربوي',
                  color: colorScheme.primary,
                ),
                const SizedBox(height: 10),
                Text(
                  classification.evaluationSummary.trim().isEmpty
                      ? 'لا يوجد ملخص تقييم متاح.'
                      : classification.evaluationSummary,
                  style: theme.textTheme.bodyLarge?.copyWith(height: 1.65),
                ),
              ],
            ),
          ),
        ),

        if (classification.objectives.isNotEmpty) ...[
          const SizedBox(height: 14),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _SectionHeader(
                    icon: Icons.flag_outlined,
                    title: 'أهداف الحصة',
                    color: AppTheme.secondaryIndigo,
                  ),
                  const SizedBox(height: 10),
                  for (var i = 0; i < classification.objectives.length; i++) ...[
                    if (i > 0) const SizedBox(height: 8),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(
                          Icons.check_circle_outline_rounded,
                          size: 18,
                          color: isDark
                              ? AppTheme.secondaryIndigoLight
                              : AppTheme.secondaryIndigo,
                        ),
                        const SizedBox(width: 9),
                        Expanded(
                          child: Text(
                            classification.objectives[i],
                            style: theme.textTheme.bodyMedium?.copyWith(
                              height: 1.55,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],

        if (classification.strengths.isNotEmpty) ...[
          const SizedBox(height: 14),
          Card(
            color: strengthsBg,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
              side: BorderSide(color: strengthsBorder),
            ),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _SectionHeader(
                    icon: Icons.thumb_up_alt_outlined,
                    title: 'نقاط القوة',
                    color: strengthsAccent,
                  ),
                  const SizedBox(height: 10),
                  for (var i = 0; i < classification.strengths.length; i++) ...[
                    if (i > 0) const SizedBox(height: 8),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(
                          Icons.verified_outlined,
                          size: 18,
                          color: strengthsAccent,
                        ),
                        const SizedBox(width: 9),
                        Expanded(
                          child: Text(
                            classification.strengths[i],
                            style: theme.textTheme.bodyMedium?.copyWith(
                              height: 1.55,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],

        if (classification.improvements.isNotEmpty) ...[
          const SizedBox(height: 14),
          Card(
            color: improveBg,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
              side: BorderSide(color: improveBorder),
            ),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _SectionHeader(
                    icon: Icons.lightbulb_outline_rounded,
                    title: 'فرص التحسين والتطوير',
                    color: improveAccent,
                  ),
                  const SizedBox(height: 10),
                  for (var i = 0;
                      i < classification.improvements.length;
                      i++) ...[
                    if (i > 0) const SizedBox(height: 8),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(
                          Icons.trending_up_rounded,
                          size: 18,
                          color: improveAccent,
                        ),
                        const SizedBox(width: 9),
                        Expanded(
                          child: Text(
                            classification.improvements[i],
                            style: theme.textTheme.bodyMedium?.copyWith(
                              height: 1.55,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }

  // ---------------------------------------------------------------------------
  // Tab 4: الاستراتيجيات
  // ---------------------------------------------------------------------------

  Widget _buildStrategiesTab(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final strategies = _lesson.strategies;

    if (strategies.isEmpty) {
      return ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _buildEmptyCard(
            context,
            icon: Icons.psychology_outlined,
            title: 'لم تُرصد استراتيجيات تعلم نشط',
            subtitle:
                'لا تحتوي هذه الحصة على استراتيجيات مرصودة في التحليل الحالي.',
          ),
        ],
      );
    }

    final distribution = <String, int>{};
    for (final strategy in strategies) {
      final category = strategy.category.trim().isEmpty
          ? 'عام'
          : strategy.category.trim();
      distribution[category] = (distribution[category] ?? 0) + 1;
    }
    final sortedCategories = distribution.entries.toList()
      ..sort((a, b) => b.value.compareTo(a.value));
    final maxCount = sortedCategories.first.value;
    final highConfidenceCount = strategies
        .where((s) => s.confidence.code == 'high')
        .length;

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(
                  Icons.info_outline_rounded,
                  size: 19,
                  color: colorScheme.primary,
                ),
                const SizedBox(width: 9),
                Expanded(
                  child: Text(
                    'الرصد الآلي قرينة أولية: راجع تسلسل خطوات الاستراتيجية وسياق التفاعل داخل الحصة قبل اعتمادها في التقييم الإشرافي. مستوى الثقة تقدير يقدمه النموذج وليس نسبة دقة إحصائية.',
                    style: theme.textTheme.bodySmall?.copyWith(height: 1.5),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        // Summary metrics card
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                Expanded(
                  child: _StrategyStatItem(
                    label: 'إجمالي الاستراتيجيات',
                    value: '${strategies.length}',
                    color: colorScheme.primary,
                  ),
                ),
                Container(
                  width: 1,
                  height: 36,
                  color: colorScheme.outlineVariant,
                ),
                Expanded(
                  child: _StrategyStatItem(
                    label: 'الفئات التربوية',
                    value: '${sortedCategories.length}',
                    color: AppTheme.secondaryIndigo,
                  ),
                ),
                Container(
                  width: 1,
                  height: 36,
                  color: colorScheme.outlineVariant,
                ),
                Expanded(
                  child: _StrategyStatItem(
                    label: 'تقدير مرتفع من النموذج',
                    value: '$highConfidenceCount',
                    color: const Color(0xFF059669),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),

        // Category distribution horizontal bar chart
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _SectionHeader(
                  icon: Icons.bar_chart_rounded,
                  title: 'توزيع الفئات التربوية',
                  color: colorScheme.primary,
                ),
                const SizedBox(height: 14),
                for (var i = 0; i < sortedCategories.length; i++) ...[
                  if (i > 0) const SizedBox(height: 12),
                  _CategoryBarRow(
                    category: sortedCategories[i].key,
                    count: sortedCategories[i].value,
                    maxCount: maxCount,
                    totalCount: strategies.length,
                  ),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),

        // Strategy cards
        for (var i = 0; i < strategies.length; i++) ...[
          if (i > 0) const SizedBox(height: 12),
          _StrategyCard(
            strategy: strategies[i],
            onJumpToTimestamp: () => _jumpToTimestamp(strategies[i].timestamp),
          ),
        ],
      ],
    );
  }

  Widget _buildEmptyCard(
    BuildContext context, {
    required IconData icon,
    required String title,
    required String subtitle,
  }) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    return Card(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 32),
        child: Column(
          children: [
            Icon(icon, size: 42, color: colorScheme.onSurfaceVariant),
            const SizedBox(height: 12),
            Text(
              title,
              textAlign: TextAlign.center,
              style: theme.textTheme.titleMedium,
            ),
            const SizedBox(height: 6),
            Text(
              subtitle,
              textAlign: TextAlign.center,
              style: theme.textTheme.bodySmall,
            ),
          ],
        ),
      ),
    );
  }
}

// =============================================================================
// Supporting Private Widgets
// =============================================================================

class _SectionHeader extends StatelessWidget {
  const _SectionHeader({
    required this.icon,
    required this.title,
    required this.color,
    this.trailing,
  });

  final IconData icon;
  final String title;
  final Color color;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final effectiveColor = isDark ? Color.lerp(color, Colors.white, 0.30)! : color;

    return Row(
      children: [
        Icon(icon, size: 20, color: effectiveColor),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            title,
            style: theme.textTheme.titleMedium?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
        ?trailing,
      ],
    );
  }
}

class _CountPill extends StatelessWidget {
  const _CountPill({required this.count});

  final int count;

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 2),
      decoration: BoxDecoration(
        color: colorScheme.surfaceContainer,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        '$count',
        style: TextStyle(
          fontFamily: AppTheme.fontFamily,
          fontSize: 12,
          fontWeight: FontWeight.w700,
          color: colorScheme.onSurfaceVariant,
        ),
      ),
    );
  }
}

class _KeyTermCard extends StatelessWidget {
  const _KeyTermCard({required this.term});

  final KeyTerm term;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final isDark = theme.brightness == Brightness.dark;

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: colorScheme.surfaceContainerLow,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: colorScheme.outlineVariant),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Directionality(
                textDirection: TextDirection.ltr,
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 9,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: colorScheme.secondaryContainer,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    term.term,
                    style: TextStyle(
                      fontFamily: AppTheme.fontFamily,
                      fontSize: 12.5,
                      fontWeight: FontWeight.w700,
                      color: colorScheme.onSecondaryContainer,
                    ),
                  ),
                ),
              ),
              Text(
                term.arabicMeaning,
                style: theme.textTheme.titleSmall?.copyWith(
                  color: isDark
                      ? AppTheme.primaryTealLight
                      : AppTheme.primaryTeal,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
          if (term.definition.trim().isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(
              term.definition,
              style: theme.textTheme.bodyMedium?.copyWith(
                color: colorScheme.onSurfaceVariant,
                height: 1.5,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _MetaTile extends StatelessWidget {
  const _MetaTile({
    required this.width,
    required this.icon,
    required this.label,
    this.value,
    this.valueWidget,
    this.valueLtr = false,
  });

  final double width;
  final IconData icon;
  final String label;
  final String? value;
  final Widget? valueWidget;
  final bool valueLtr;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;

    return SizedBox(
      width: width,
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(13),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(icon, size: 16, color: colorScheme.primary),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.labelMedium,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 7),
              if (valueWidget != null)
                valueWidget!
              else
                Directionality(
                  textDirection: valueLtr
                      ? TextDirection.ltr
                      : TextDirection.rtl,
                  child: Text(
                    (value ?? '').trim().isEmpty ? 'غير محدد' : value!,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _StrategyStatItem extends StatelessWidget {
  const _StrategyStatItem({
    required this.label,
    required this.value,
    required this.color,
  });

  final String label;
  final String value;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final effectiveColor = isDark ? Color.lerp(color, Colors.white, 0.30)! : color;

    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          value,
          style: theme.textTheme.headlineMedium?.copyWith(
            color: effectiveColor,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          label,
          textAlign: TextAlign.center,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: theme.textTheme.labelSmall,
        ),
      ],
    );
  }
}

class _CategoryBarRow extends StatelessWidget {
  const _CategoryBarRow({
    required this.category,
    required this.count,
    required this.maxCount,
    required this.totalCount,
  });

  final String category;
  final int count;
  final int maxCount;
  final int totalCount;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final isDark = theme.brightness == Brightness.dark;
    final baseColor = AppTheme.categoryColor(category);
    final barColor = isDark
        ? Color.lerp(baseColor, Colors.white, 0.22)!
        : baseColor;
    final ratio = maxCount <= 0 ? 0.0 : (count / maxCount).clamp(0.0, 1.0);
    final percent = totalCount <= 0 ? 0 : ((count / totalCount) * 100).round();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Container(
              width: 9,
              height: 9,
              decoration: BoxDecoration(
                color: barColor,
                shape: BoxShape.circle,
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                category,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.titleSmall?.copyWith(
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            const SizedBox(width: 8),
            Text(
              '$count ($percent%)',
              style: theme.textTheme.labelMedium?.copyWith(
                fontWeight: FontWeight.w700,
                color: barColor,
              ),
            ),
          ],
        ),
        const SizedBox(height: 6),
        ClipRRect(
          borderRadius: BorderRadius.circular(999),
          child: Stack(
            children: [
              Container(
                height: 10,
                color: colorScheme.surfaceContainerHighest,
              ),
              FractionallySizedBox(
                alignment: AlignmentDirectional.centerStart,
                widthFactor: math.max(0.06, ratio),
                child: Container(
                  height: 10,
                  decoration: BoxDecoration(
                    color: barColor,
                    borderRadius: BorderRadius.circular(999),
                  ),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _StrategyCard extends StatelessWidget {
  const _StrategyCard({
    required this.strategy,
    required this.onJumpToTimestamp,
  });

  final TeachingStrategy strategy;
  final VoidCallback onJumpToTimestamp;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colorScheme = theme.colorScheme;
    final isDark = theme.brightness == Brightness.dark;
    final catColor = AppTheme.categoryColor(strategy.category);
    final catFg = isDark ? Color.lerp(catColor, Colors.white, 0.30)! : catColor;
    final confColor = AppTheme.confidenceColor(strategy.confidence);

    return Card(
      clipBehavior: Clip.antiAlias,
      child: Container(
        decoration: BoxDecoration(
          border: BorderDirectional(
            start: BorderSide(color: catFg, width: 4),
          ),
        ),
        padding: const EdgeInsets.all(15),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        strategy.name,
                        style: theme.textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      if (strategy.compassId != null) ...[
                        const SizedBox(height: 5),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 9,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: colorScheme.tertiaryContainer,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            'بوصلة #${strategy.compassId!.toString().padLeft(3, '0')}',
                            textDirection: TextDirection.ltr,
                            style: TextStyle(
                              fontFamily: AppTheme.fontFamily,
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                              color: colorScheme.onTertiaryContainer,
                            ),
                          ),
                        ),
                      ],
                      const SizedBox(height: 6),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 9,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: catColor.withValues(
                            alpha: isDark ? 0.22 : 0.11,
                          ),
                          borderRadius: BorderRadius.circular(999),
                          border: Border.all(
                            color: catColor.withValues(
                              alpha: isDark ? 0.45 : 0.25,
                            ),
                          ),
                        ),
                        child: Text(
                          strategy.category,
                          style: TextStyle(
                            fontFamily: AppTheme.fontFamily,
                            fontSize: 11.5,
                            fontWeight: FontWeight.w700,
                            color: catFg,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                  decoration: BoxDecoration(
                    color: confColor.withValues(alpha: isDark ? 0.22 : 0.11),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    'تقدير النموذج: ${strategy.confidence.labelAr}',
                    style: TextStyle(
                      fontFamily: AppTheme.fontFamily,
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: isDark ? Color.lerp(confColor, Colors.white, 0.3)! : confColor,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Text(
              strategy.description,
              style: theme.textTheme.bodyMedium?.copyWith(height: 1.55),
            ),
            if (strategy.evidenceQuote.trim().isNotEmpty) ...[
              const SizedBox(height: 12),
              ClipRRect(
                borderRadius: BorderRadius.circular(10),
                child: Container(
                  decoration: BoxDecoration(
                    color: colorScheme.surfaceContainerLow,
                    border: BorderDirectional(
                      start: BorderSide(color: catFg, width: 3.5),
                      top: BorderSide(color: colorScheme.outlineVariant),
                      end: BorderSide(color: colorScheme.outlineVariant),
                      bottom: BorderSide(color: colorScheme.outlineVariant),
                    ),
                  ),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 10,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          Icon(
                            Icons.format_quote_rounded,
                            size: 16,
                            color: catFg,
                          ),
                          const SizedBox(width: 5),
                          Expanded(
                            child: Text(
                              'دليل من النص',
                              style: theme.textTheme.labelMedium?.copyWith(
                                fontWeight: FontWeight.w700,
                                color: catFg,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(
                        '«${strategy.evidenceQuote.trim()}»',
                        style: theme.textTheme.bodyMedium?.copyWith(
                          fontStyle: FontStyle.italic,
                          color: colorScheme.onSurfaceVariant,
                          height: 1.55,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
            const SizedBox(height: 12),
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: strategy.timestamp.trim().isNotEmpty
                  ? OutlinedButton.icon(
                      onPressed: onJumpToTimestamp,
                      icon: const Icon(Icons.play_arrow_rounded, size: 18),
                      label: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Flexible(
                            child: Text(
                              'الانتقال إلى المقطع',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                          const SizedBox(width: 8),
                          Directionality(
                            textDirection: TextDirection.ltr,
                            child: Text(
                              strategy.timestamp,
                              style: TextStyle(
                                fontFamily: AppTheme.fontFamily,
                                fontWeight: FontWeight.w700,
                                color: colorScheme.primary,
                              ),
                            ),
                          ),
                        ],
                      ),
                    )
                  : Text(
                      'التوقيت غير متاح للتحقق',
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: colorScheme.onSurfaceVariant,
                      ),
                    ),
            ),
          ],
        ),
      ),
    );
  }
}
