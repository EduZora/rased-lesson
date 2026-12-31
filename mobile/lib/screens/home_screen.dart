import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:rased_lesson/screens/lesson_detail_screen.dart';
import 'package:rased_lesson/widgets/export_sheet.dart';
import 'package:rased_lesson/widgets/language_badge.dart';

import '../models/app_settings.dart';
import '../models/enums.dart';
import '../models/lesson.dart';
import '../theme/app_theme.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({
    super.key,
    required this.lessons,
    required this.settings,
    required this.onLessonUpdated,
    required this.onLessonDeleted,
    required this.onRefresh,
    required this.onRestoreSamples,
    required this.onNavigateToTab,
  });

  final List<Lesson> lessons;
  final AppSettings settings;
  final Future<void> Function(Lesson lesson) onLessonUpdated;
  final Future<void> Function(String id) onLessonDeleted;
  final Future<void> Function() onRefresh;
  final Future<int> Function() onRestoreSamples;
  final ValueChanged<int> onNavigateToTab;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  final TextEditingController _searchController = TextEditingController();
  String _searchQuery = '';
  LessonLanguage? _languageFilter;

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  List<Lesson> get _filteredLessons {
    return widget.lessons.where((lesson) {
      if (_languageFilter != null &&
          lesson.classification.detectedLanguage != _languageFilter) {
        return false;
      }
      if (_searchQuery.trim().isNotEmpty &&
          !lesson.matchesQuery(_searchQuery)) {
        return false;
      }
      return true;
    }).toList();
  }

  int get _totalMinutes {
    final totalSeconds = widget.lessons.fold<int>(
      0,
      (sum, lesson) => sum + (lesson.durationSeconds < 0 ? 0 : lesson.durationSeconds),
    );
    if (totalSeconds == 0) return 0;
    return (totalSeconds / 60).ceil();
  }

  int get _totalStrategies {
    return widget.lessons.fold<int>(
      0,
      (sum, lesson) => sum + lesson.strategyCount,
    );
  }

  String _formatArabicDate(DateTime date) {
    try {
      return DateFormat('d MMMM y', 'ar').format(date);
    } catch (_) {
      return '${date.year}/${date.month.toString().padLeft(2, '0')}/${date.day.toString().padLeft(2, '0')}';
    }
  }

  void _openLessonDetail(Lesson lesson) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => LessonDetailScreen(
          lesson: lesson,
          defaultShowOriginal: widget.settings.showOriginalByDefault,
          onLessonUpdated: widget.onLessonUpdated,
          onLessonDeleted: widget.onLessonDeleted,
        ),
      ),
    );
  }

  Future<void> _confirmDelete(Lesson lesson) async {
    final theme = Theme.of(context);
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('حذف الحصة'),
        content: Text(
          'هل تريد حذف حصة «${lesson.title}» نهائياً من جهازك؟ لا يمكن التراجع عن هذه العملية.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('إلغاء'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: theme.colorScheme.error,
              foregroundColor: theme.colorScheme.onError,
            ),
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('حذف'),
          ),
        ],
      ),
    );

    if (confirmed == true && mounted) {
      await widget.onLessonDeleted(lesson.id);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('تم حذف «${lesson.title}»')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final filtered = _filteredLessons;
    final hasAnyLessons = widget.lessons.isNotEmpty;

    return Scaffold(
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: widget.onRefresh,
          color: theme.colorScheme.primary,
          child: CustomScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            slivers: [
              SliverPadding(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                sliver: SliverToBoxAdapter(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      _buildHeroHeader(theme),
                      const SizedBox(height: 14),
                      _buildStatsStrip(theme),
                      const SizedBox(height: 14),
                      _buildQuickActions(theme),
                      if (!widget.settings.hasApiKey) ...[
                        const SizedBox(height: 12),
                        _buildApiKeyHintBanner(theme),
                      ],
                      const SizedBox(height: 16),
                      _buildSearchBar(theme),
                      const SizedBox(height: 12),
                      _buildFilterChips(theme),
                      const SizedBox(height: 14),
                      Wrap(
                        alignment: WrapAlignment.spaceBetween,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        spacing: 8,
                        runSpacing: 4,
                        children: [
                          Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                'سجل الحصص',
                                style: theme.textTheme.titleLarge,
                              ),
                              const SizedBox(width: 8),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 9,
                                  vertical: 2,
                                ),
                                decoration: BoxDecoration(
                                  color: theme.colorScheme.primaryContainer,
                                  borderRadius: BorderRadius.circular(20),
                                ),
                                child: Text(
                                  '${filtered.length}',
                                  style: theme.textTheme.labelMedium?.copyWith(
                                    color: theme.colorScheme.onPrimaryContainer,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          if (_languageFilter != null ||
                              _searchQuery.trim().isNotEmpty)
                            TextButton.icon(
                              style: TextButton.styleFrom(
                                visualDensity: VisualDensity.compact,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 8,
                                  vertical: 4,
                                ),
                              ),
                              onPressed: () {
                                _searchController.clear();
                                setState(() {
                                  _searchQuery = '';
                                  _languageFilter = null;
                                });
                              },
                              icon: const Icon(Icons.close_rounded, size: 16),
                              label: const Text('مسح التصفية'),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              if (!hasAnyLessons)
                SliverPadding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
                  sliver: SliverToBoxAdapter(child: _buildNoLessonsState(theme)),
                )
              else if (filtered.isEmpty)
                SliverPadding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
                  sliver: SliverToBoxAdapter(child: _buildEmptyFilterState(theme)),
                )
              else
                SliverPadding(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 28),
                  sliver: SliverList.separated(
                    itemCount: filtered.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 12),
                    itemBuilder: (context, index) {
                      return _LessonCard(
                        lesson: filtered[index],
                        formattedDate: _formatArabicDate(filtered[index].createdAt),
                        onTap: () => _openLessonDetail(filtered[index]),
                        onExport: () => showExportSheet(
                          context,
                          filtered[index],
                          initialIncludeOriginal:
                              widget.settings.showOriginalByDefault,
                        ),
                        onDelete: () => _confirmDelete(filtered[index]),
                      );
                    },
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildHeroHeader(ThemeData theme) {
    final isDark = theme.brightness == Brightness.dark;
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(20),
        gradient: LinearGradient(
          begin: Alignment.topRight,
          end: Alignment.bottomLeft,
          colors: isDark
              ? const [Color(0xFF0F3D3B), Color(0xFF1E2252)]
              : const [AppTheme.primaryTeal, AppTheme.secondaryIndigo],
        ),
      ),
      child: Row(
        children: [
          Container(
            width: 52,
            height: 52,
            decoration: BoxDecoration(
              color: Colors.white.withValues(alpha: 0.16),
              borderRadius: BorderRadius.circular(15),
              border: Border.all(
                color: Colors.white.withValues(alpha: 0.25),
              ),
            ),
            child: const Icon(
              Icons.graphic_eq_rounded,
              color: Colors.white,
              size: 28,
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'راصد الحصة',
                  style: theme.textTheme.headlineMedium?.copyWith(
                    color: Colors.white,
                    fontSize: 22,
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  'تفريغ ذكي وترجمة وتصنيف استراتيجيات التدريس محلياً',
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: Colors.white.withValues(alpha: 0.88),
                    fontSize: 12.5,
                  ),
                ),
              ],
            ),
          ),
          IconButton(
            tooltip: 'الإعدادات',
            onPressed: () => widget.onNavigateToTab(3),
            style: IconButton.styleFrom(
              backgroundColor: Colors.white.withValues(alpha: 0.14),
              foregroundColor: Colors.white,
            ),
            icon: const Icon(Icons.tune_rounded),
          ),
        ],
      ),
    );
  }

  Widget _buildStatsStrip(ThemeData theme) {
    return Row(
      children: [
        Expanded(
          child: _StatTile(
            label: 'عدد الحصص',
            value: '${widget.lessons.length}',
            icon: Icons.menu_book_rounded,
            color: AppTheme.primaryTeal,
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: _StatTile(
            label: 'إجمالي الدقائق',
            value: '$_totalMinutes',
            icon: Icons.schedule_rounded,
            color: AppTheme.secondaryIndigo,
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: _StatTile(
            label: 'الاستراتيجيات',
            value: '$_totalStrategies',
            icon: Icons.psychology_alt_rounded,
            color: AppTheme.accentAmber,
          ),
        ),
      ],
    );
  }

  Widget _buildQuickActions(ThemeData theme) {
    return Row(
      children: [
        Expanded(
          child: FilledButton.icon(
            onPressed: () => widget.onNavigateToTab(1),
            icon: const Icon(Icons.mic_rounded),
            label: const Text('تسجيل جديد'),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: OutlinedButton.icon(
            onPressed: () => widget.onNavigateToTab(2),
            style: OutlinedButton.styleFrom(
              foregroundColor: theme.colorScheme.primary,
              side: BorderSide(
                color: theme.colorScheme.primary.withValues(alpha: 0.45),
              ),
              backgroundColor: theme.colorScheme.primaryContainer.withValues(
                alpha: theme.brightness == Brightness.dark ? 0.2 : 0.35,
              ),
            ),
            icon: const Icon(Icons.upload_file_rounded),
            label: const Text('استيراد ملف'),
          ),
        ),
      ],
    );
  }

  Widget _buildApiKeyHintBanner(ThemeData theme) {
    final isDark = theme.brightness == Brightness.dark;
    return InkWell(
      onTap: () => widget.onNavigateToTab(3),
      borderRadius: BorderRadius.circular(14),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: isDark
              ? const Color(0xFF3B2806)
              : const Color(0xFFFEF3C7),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: isDark
                ? const Color(0xFF92400E)
                : const Color(0xFFFCD34D),
          ),
        ),
        child: Row(
          children: [
            Icon(
              Icons.key_rounded,
              size: 20,
              color: isDark ? const Color(0xFFFBBF24) : const Color(0xFFB45309),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                'أضف مفتاح Gemini API من الإعدادات لتفعيل التفريغ والتحليل المباشر.',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: isDark
                      ? const Color(0xFFFEF3C7)
                      : const Color(0xFF78350F),
                  fontWeight: FontWeight.w500,
                ),
              ),
            ),
            Icon(
              Icons.chevron_left_rounded,
              color: isDark ? const Color(0xFFFBBF24) : const Color(0xFFB45309),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSearchBar(ThemeData theme) {
    return TextField(
      controller: _searchController,
      onChanged: (value) => setState(() => _searchQuery = value),
      textInputAction: TextInputAction.search,
      decoration: InputDecoration(
        hintText: 'ابحث في العناوين، المواد، المصطلحات أو النص...',
        prefixIcon: const Icon(Icons.search_rounded),
        suffixIcon: _searchQuery.isNotEmpty
            ? IconButton(
                tooltip: 'مسح البحث',
                icon: const Icon(Icons.clear_rounded),
                onPressed: () {
                  _searchController.clear();
                  setState(() => _searchQuery = '');
                },
              )
            : null,
      ),
    );
  }

  Widget _buildFilterChips(ThemeData theme) {
    final options = <(LessonLanguage?, String)>[
      (null, 'الكل'),
      (LessonLanguage.ar, 'عربي'),
      (LessonLanguage.en, 'إنجليزي (مترجم)'),
      (LessonLanguage.mixed, 'ثنائي اللغة'),
    ];

    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          for (var i = 0; i < options.length; i++) ...[
            if (i > 0) const SizedBox(width: 8),
            ChoiceChip(
              label: Text(options[i].$2),
              selected: _languageFilter == options[i].$1,
              onSelected: (_) {
                setState(() => _languageFilter = options[i].$1);
              },
              showCheckmark: false,
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildNoLessonsState(ThemeData theme) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          children: [
            Container(
              width: 64,
              height: 64,
              decoration: BoxDecoration(
                color: theme.colorScheme.primaryContainer,
                borderRadius: BorderRadius.circular(18),
              ),
              child: Icon(
                Icons.record_voice_over_rounded,
                size: 32,
                color: theme.colorScheme.onPrimaryContainer,
              ),
            ),
            const SizedBox(height: 14),
            Text(
              'لا توجد حصص محفوظة بعد',
              style: theme.textTheme.titleLarge,
            ),
            const SizedBox(height: 6),
            Text(
              'ابدأ بتسجيل حصة جديدة مباشرة، أو استورد ملف صوت/فيديو، أو استعد الحصص التجريبية لاستكشاف المزايا.',
              textAlign: TextAlign.center,
              style: theme.textTheme.bodySmall,
            ),
            const SizedBox(height: 18),
            Wrap(
              spacing: 10,
              runSpacing: 10,
              alignment: WrapAlignment.center,
              children: [
                FilledButton.icon(
                  onPressed: () => widget.onNavigateToTab(1),
                  icon: const Icon(Icons.mic_rounded),
                  label: const Text('تسجيل حصة'),
                ),
                OutlinedButton.icon(
                  onPressed: () async {
                    final added = await widget.onRestoreSamples();
                    if (!mounted) return;
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(
                        content: Text(
                          added > 0
                              ? 'تمت استعادة الحصص التجريبية بنجاح.'
                              : 'الحصص التجريبية محدثة بالفعل.',
                        ),
                      ),
                    );
                  },
                  icon: const Icon(Icons.restore_rounded),
                  label: const Text('استعادة النماذج'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildEmptyFilterState(ThemeData theme) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          children: [
            Icon(
              Icons.search_off_rounded,
              size: 46,
              color: theme.colorScheme.onSurfaceVariant,
            ),
            const SizedBox(height: 12),
            Text(
              'لا توجد نتائج مطابقة',
              style: theme.textTheme.titleMedium,
            ),
            const SizedBox(height: 6),
            Text(
              'جرّب كلمة بحث أخرى أو اختر «الكل» من مرشحات اللغة.',
              textAlign: TextAlign.center,
              style: theme.textTheme.bodySmall,
            ),
            const SizedBox(height: 14),
            OutlinedButton.icon(
              onPressed: () {
                _searchController.clear();
                setState(() {
                  _searchQuery = '';
                  _languageFilter = null;
                });
              },
              icon: const Icon(Icons.refresh_rounded),
              label: const Text('عرض كل الحصص'),
            ),
          ],
        ),
      ),
    );
  }
}

class _StatTile extends StatelessWidget {
  const _StatTile({
    required this.label,
    required this.value,
    required this.icon,
    required this.color,
  });

  final String label;
  final String value;
  final IconData icon;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 30,
              height: 30,
              decoration: BoxDecoration(
                color: color.withValues(alpha: 0.13),
                borderRadius: BorderRadius.circular(9),
              ),
              child: Icon(icon, size: 17, color: color),
            ),
            const SizedBox(height: 8),
            Text(
              value,
              style: theme.textTheme.titleLarge?.copyWith(
                fontSize: 20,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
            ),
            const SizedBox(height: 1),
            Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: theme.textTheme.labelSmall,
            ),
          ],
        ),
      ),
    );
  }
}

class _LessonCard extends StatelessWidget {
  const _LessonCard({
    required this.lesson,
    required this.formattedDate,
    required this.onTap,
    required this.onExport,
    required this.onDelete,
  });

  final Lesson lesson;
  final String formattedDate;
  final VoidCallback onTap;
  final VoidCallback onExport;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final subject = lesson.classification.subject.trim();
    final grade = lesson.classification.grade.trim();
    final metaParts = [
      if (subject.isNotEmpty) subject,
      if (grade.isNotEmpty) grade,
    ];

    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(15),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            LanguageBadge(
                              language: lesson.classification.detectedLanguage,
                              compact: true,
                            ),
                            if (lesson.isSample)
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 8,
                                  vertical: 3,
                                ),
                                decoration: BoxDecoration(
                                  color: theme.colorScheme.secondaryContainer,
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: Text(
                                  'نموذج تجريبي',
                                  style: theme.textTheme.labelSmall?.copyWith(
                                    color: theme.colorScheme.onSecondaryContainer,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Text(
                          lesson.title,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.titleMedium,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 9,
                      vertical: 5,
                    ),
                    decoration: BoxDecoration(
                      color: isDark
                          ? const Color(0xFF3B2806)
                          : const Color(0xFFFEF3C7),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(
                          Icons.star_rounded,
                          size: 16,
                          color: AppTheme.accentAmber,
                        ),
                        const SizedBox(width: 3),
                        Text(
                          lesson.classification.overallRating.toStringAsFixed(1),
                          style: theme.textTheme.labelMedium?.copyWith(
                            color: isDark
                                ? const Color(0xFFFCD34D)
                                : const Color(0xFF92400E),
                            fontWeight: FontWeight.w700,
                            fontFeatures: const [FontFeature.tabularFigures()],
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              if (metaParts.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(
                  metaParts.join(' • '),
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              ],
              const SizedBox(height: 12),
              Divider(height: 1, color: theme.colorScheme.outlineVariant),
              const SizedBox(height: 10),
              Row(
                children: [
                  Icon(
                    Icons.calendar_today_rounded,
                    size: 14,
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                  const SizedBox(width: 4),
                  Flexible(
                    child: Text(
                      formattedDate,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.labelSmall,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Icon(
                    Icons.timer_outlined,
                    size: 15,
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                  const SizedBox(width: 3),
                  Text(
                    lesson.formattedDuration,
                    style: theme.textTheme.labelSmall?.copyWith(
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                  const SizedBox(width: 10),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 3,
                    ),
                    decoration: BoxDecoration(
                      color: theme.colorScheme.primaryContainer.withValues(
                        alpha: isDark ? 0.45 : 0.75,
                      ),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      '${lesson.strategyCount} استراتيجيات',
                      style: theme.textTheme.labelSmall?.copyWith(
                        color: theme.colorScheme.onPrimaryContainer,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  const Spacer(),
                  IconButton(
                    tooltip: 'تصدير التقرير',
                    visualDensity: VisualDensity.compact,
                    onPressed: onExport,
                    icon: const Icon(Icons.ios_share_rounded, size: 19),
                  ),
                  IconButton(
                    tooltip: 'حذف الحصة',
                    visualDensity: VisualDensity.compact,
                    onPressed: onDelete,
                    icon: Icon(
                      Icons.delete_outline_rounded,
                      size: 20,
                      color: theme.colorScheme.error,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
