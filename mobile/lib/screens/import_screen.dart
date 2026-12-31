import 'package:material_ui/material_ui.dart';
import 'package:rased_lesson/screens/lesson_detail_screen.dart';
import 'package:rased_lesson/widgets/analysis_progress_card.dart';
import 'package:uuid/uuid.dart';

import '../models/app_settings.dart';
import '../models/enums.dart';
import '../models/lesson.dart';
import '../services/file_import_service.dart';
import '../services/gemini_service.dart';
import '../services/lesson_storage_service.dart';
import '../theme/app_theme.dart';

class ImportScreen extends StatefulWidget {
  const ImportScreen({
    super.key,
    required this.settings,
    required this.storageService,
    required this.fileImportService,
    required this.geminiService,
    required this.onLessonCreated,
    required this.onLessonUpdated,
    required this.onLessonDeleted,
    required this.onNavigateToSettings,
  });

  final AppSettings settings;
  final LessonStorageService storageService;
  final FileImportService fileImportService;
  final GeminiService geminiService;
  final Future<void> Function(Lesson lesson) onLessonCreated;
  final Future<void> Function(Lesson lesson) onLessonUpdated;
  final Future<void> Function(String id) onLessonDeleted;
  final VoidCallback onNavigateToSettings;

  @override
  State<ImportScreen> createState() => _ImportScreenState();
}

class _ImportScreenState extends State<ImportScreen> {
  static const List<String> _formatChips = [
    'MP3',
    'M4A',
    'WAV',
    'AAC',
    'OGG',
    'MP4',
    'MOV',
    'WEBM',
  ];
  static const Uuid _uuid = Uuid();

  int _selectedModeTab = 0; // 0 = file, 1 = text
  PickedMediaFile? _selectedFile;
  String? _savedMediaPath;
  String? _savedMediaSourcePath;

  final TextEditingController _mediaTitleController = TextEditingController();
  final TextEditingController _mediaSubjectController = TextEditingController();
  final TextEditingController _textTitleController = TextEditingController();
  final TextEditingController _textSubjectController = TextEditingController();
  final TextEditingController _transcriptController = TextEditingController();

  TranscriptionMode? _modeOverride;
  bool? _translateOverride;

  bool _isPicking = false;
  bool _isAnalyzing = false;
  String _analysisStage = '';
  double _analysisProgress = 0.0;
  String? _analysisError;
  String? _pickerError;

  TranscriptionMode get _effectiveMode =>
      _modeOverride ?? widget.settings.transcriptionMode;

  bool get _effectiveTranslate =>
      _translateOverride ?? widget.settings.translateToArabic;

  @override
  void dispose() {
    _mediaTitleController.dispose();
    _mediaSubjectController.dispose();
    _textTitleController.dispose();
    _textSubjectController.dispose();
    _transcriptController.dispose();
    super.dispose();
  }

  String _formatSize(int bytes) {
    if (bytes <= 0) return '—';
    final mb = bytes / (1024 * 1024);
    if (mb < 1) {
      return '${(bytes / 1024).toStringAsFixed(0)} كيلوبايت';
    }
    return '${mb.toStringAsFixed(2)} ميجابايت';
  }

  String? _composeTitleHint(String titleRaw, String subjectRaw) {
    final title = titleRaw.trim();
    final subject = subjectRaw.trim();
    if (title.isNotEmpty) return title;
    if (subject.isNotEmpty) return 'حصة $subject';
    return null;
  }

  Future<void> _pickFile() async {
    setState(() {
      _isPicking = true;
      _pickerError = null;
      _analysisError = null;
    });
    try {
      final picked = await widget.fileImportService.pickAudioOrVideo();
      if (!mounted) return;
      if (picked != null) {
        setState(() {
          _selectedFile = picked;
          _savedMediaPath = null;
          _savedMediaSourcePath = null;
        });
      }
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _pickerError = 'تعذر اختيار الملف. يرجى التحقق من صلاحيات الوصول والمحاولة مجدداً.';
      });
    } finally {
      if (mounted) {
        setState(() => _isPicking = false);
      }
    }
  }

  Future<void> _showMissingApiKeyDialog() async {
    final goToSettings = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('مفتاح Gemini API مطلوب'),
        content: const Text(
          'لتحليل الملفات أو النصوص باستخدام Gemini AI، يرجى إدخال مفتاح API في شاشة الإعدادات أولاً.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('لاحقاً'),
          ),
          FilledButton.icon(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            icon: const Icon(Icons.settings_rounded),
            label: const Text('الذهاب للإعدادات'),
          ),
        ],
      ),
    );
    if (goToSettings == true) {
      widget.onNavigateToSettings();
    }
  }

  Future<void> _startMediaAnalysis() async {
    final picked = _selectedFile;
    if (picked == null) return;

    if (!widget.settings.hasApiKey) {
      await _showMissingApiKeyDialog();
      return;
    }

    setState(() {
      _isAnalyzing = true;
      _analysisStage = 'جارٍ نسخ الملف إلى التخزين المحلي...';
      _analysisProgress = 0.06;
      _analysisError = null;
    });

    try {
      String localPath;
      if (_savedMediaPath != null && _savedMediaSourcePath == picked.path) {
        localPath = _savedMediaPath!;
      } else {
        localPath = await widget.storageService.saveMediaFile(
          picked.path,
          _uuid.v4(),
        );
        _savedMediaPath = localPath;
        _savedMediaSourcePath = picked.path;
      }

      final lesson = await widget.geminiService.analyzeMediaFile(
        apiKey: widget.settings.apiKey,
        filePath: localPath,
        mimeType: picked.mimeType,
        title: _composeTitleHint(
          _mediaTitleController.text,
          _mediaSubjectController.text,
        ),
        sourceType: picked.isVideo
            ? AudioSourceType.videoFile
            : AudioSourceType.audioFile,
        transcriptionMode: _effectiveMode,
        translateToArabic: _effectiveTranslate,
        customVocabulary: widget.settings.customVocabulary,
        onProgress: (stage, progress) {
          if (!mounted) return;
          setState(() {
            _analysisStage = stage;
            _analysisProgress = progress;
          });
        },
      );

      final subjectHint = _mediaSubjectController.text.trim();
      final finalLesson = lesson.copyWith(
        originalFileName: picked.name,
        classification: (subjectHint.isNotEmpty &&
                lesson.classification.subject.trim().isEmpty)
            ? lesson.classification.copyWith(subject: subjectHint)
            : lesson.classification,
      );

      await widget.onLessonCreated(finalLesson);
      if (!mounted) return;

      setState(() {
        _isAnalyzing = false;
        _selectedFile = null;
        _savedMediaPath = null;
        _savedMediaSourcePath = null;
        _mediaTitleController.clear();
        _mediaSubjectController.clear();
      });

      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => LessonDetailScreen(
            lesson: finalLesson,
            defaultShowOriginal: widget.settings.showOriginalByDefault,
            onLessonUpdated: widget.onLessonUpdated,
            onLessonDeleted: widget.onLessonDeleted,
          ),
        ),
      );
    } on GeminiApiException catch (e) {
      if (!mounted) return;
      setState(() => _analysisError = e.messageAr);
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _analysisError = 'تعذر تحليل الملف المرفق. يرجى التحقق من الاتصال والمحاولة مرة أخرى.';
      });
    }
  }

  Future<void> _startTextAnalysis() async {
    final transcript = _transcriptController.text.trim();
    if (transcript.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('يرجى لصق نص الحصة أو الملاحظات أولاً.')),
      );
      return;
    }

    if (!widget.settings.hasApiKey) {
      await _showMissingApiKeyDialog();
      return;
    }

    setState(() {
      _isAnalyzing = true;
      _analysisStage = 'جارٍ تجهيز النص للتحليل...';
      _analysisProgress = 0.1;
      _analysisError = null;
    });

    try {
      final lesson = await widget.geminiService.analyzeTextTranscript(
        apiKey: widget.settings.apiKey,
        transcript: transcript,
        title: _composeTitleHint(
          _textTitleController.text,
          _textSubjectController.text,
        ),
        sourceType: AudioSourceType.audioFile,
        translateToArabic: _effectiveTranslate,
        onProgress: (stage, progress) {
          if (!mounted) return;
          setState(() {
            _analysisStage = stage;
            _analysisProgress = progress;
          });
        },
      );

      final subjectHint = _textSubjectController.text.trim();
      final finalLesson = (subjectHint.isNotEmpty &&
              lesson.classification.subject.trim().isEmpty)
          ? lesson.copyWith(
              classification: lesson.classification.copyWith(
                subject: subjectHint,
              ),
            )
          : lesson;

      await widget.onLessonCreated(finalLesson);
      if (!mounted) return;

      setState(() {
        _isAnalyzing = false;
        _transcriptController.clear();
        _textTitleController.clear();
        _textSubjectController.clear();
      });

      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => LessonDetailScreen(
            lesson: finalLesson,
            defaultShowOriginal: widget.settings.showOriginalByDefault,
            onLessonUpdated: widget.onLessonUpdated,
            onLessonDeleted: widget.onLessonDeleted,
          ),
        ),
      );
    } on GeminiApiException catch (e) {
      if (!mounted) return;
      setState(() => _analysisError = e.messageAr);
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _analysisError = 'تعذر تحليل النص. يرجى المحاولة مرة أخرى.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: const Text('استيراد وتحليل'),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              SegmentedButton<int>(
                showSelectedIcon: false,
                segments: const [
                  ButtonSegment<int>(
                    value: 0,
                    icon: Icon(Icons.audio_file_rounded),
                    label: Text('ملف صوت/فيديو'),
                  ),
                  ButtonSegment<int>(
                    value: 1,
                    icon: Icon(Icons.notes_rounded),
                    label: Text('لصق نص مباشرة'),
                  ),
                  ButtonSegment<int>(
                    value: 2,
                    icon: Icon(Icons.data_object_rounded),
                    label: Text('ملف JSON'),
                  ),
                ],
                selected: {_selectedModeTab},
                onSelectionChanged: _isAnalyzing
                    ? null
                    : (selection) {
                        setState(() {
                          _selectedModeTab = selection.first;
                          _analysisError = null;
                          _pickerError = null;
                        });
                      },
              ),
              if (!widget.settings.hasApiKey && _selectedModeTab != 2) ...[
                const SizedBox(height: 12),
                _buildMissingKeyBanner(theme),
              ],
              const SizedBox(height: 14),
              if (_selectedModeTab == 0)
                _buildMediaImportSection(theme)
              else if (_selectedModeTab == 1)
                _buildTextImportSection(theme)
              else
                _buildJsonImportSection(theme),
              if (_isAnalyzing) ...[
                const SizedBox(height: 14),
                AnalysisProgressCard(
                  stageLabel: _analysisStage,
                  progress: _analysisProgress,
                  errorMessage: _analysisError,
                  onRetry: _analysisError != null
                      ? (_selectedModeTab == 0
                            ? _startMediaAnalysis
                            : _selectedModeTab == 1
                                ? _startTextAnalysis
                                : _startJsonImport)
                      : null,
                ),
                if (_analysisError != null) ...[
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    onPressed: () {
                      setState(() {
                        _isAnalyzing = false;
                        _analysisError = null;
                      });
                    },
                    icon: const Icon(Icons.close_rounded),
                    label: const Text('إغلاق رسالة الخطأ'),
                  ),
                ],
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildMissingKeyBanner(ThemeData theme) {
    final isDark = theme.brightness == Brightness.dark;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: isDark ? const Color(0xFF3B2806) : const Color(0xFFFEF3C7),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: isDark ? const Color(0xFF92400E) : const Color(0xFFFCD34D),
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
              'يجب حفظ مفتاح Gemini API في الإعدادات لبدء التحليل.',
              style: theme.textTheme.bodySmall?.copyWith(
                color: isDark
                    ? const Color(0xFFFEF3C7)
                    : const Color(0xFF78350F),
              ),
            ),
          ),
          TextButton(
            onPressed: widget.onNavigateToSettings,
            child: const Text('الإعدادات'),
          ),
        ],
      ),
    );
  }

  Widget _buildMediaImportSection(ThemeData theme) {
    final picked = _selectedFile;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: (_isPicking || _isAnalyzing) ? null : _pickFile,
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                children: [
                  Container(
                    width: 60,
                    height: 60,
                    decoration: BoxDecoration(
                      color: theme.colorScheme.primaryContainer,
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: _isPicking
                        ? const Padding(
                            padding: EdgeInsets.all(16),
                            child: CircularProgressIndicator(strokeWidth: 2.5),
                          )
                        : Icon(
                            Icons.cloud_upload_outlined,
                            size: 30,
                            color: theme.colorScheme.onPrimaryContainer,
                          ),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    picked == null
                        ? 'اختر ملف صوت أو فيديو للحصة'
                        : 'استبدال الملف المختار',
                    style: theme.textTheme.titleMedium,
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'يدعم التسجيلات العربية، الإنجليزية، وثنائية اللغة',
                    textAlign: TextAlign.center,
                    style: theme.textTheme.bodySmall,
                  ),
                  const SizedBox(height: 14),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    alignment: WrapAlignment.center,
                    children: _formatChips
                        .map(
                          (ext) => Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 9,
                              vertical: 4,
                            ),
                            decoration: BoxDecoration(
                              color: theme.colorScheme.surfaceContainer,
                              borderRadius: BorderRadius.circular(8),
                              border: Border.all(
                                color: theme.colorScheme.outlineVariant,
                              ),
                            ),
                            child: Text(
                              ext,
                              style: theme.textTheme.labelSmall?.copyWith(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        )
                        .toList(),
                  ),
                ],
              ),
            ),
          ),
        ),
        if (_pickerError != null) ...[
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: theme.colorScheme.errorContainer,
              borderRadius: BorderRadius.circular(12),
            ),
            child: Text(
              _pickerError!,
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onErrorContainer,
              ),
            ),
          ),
        ],
        if (picked != null) ...[
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Row(
                children: [
                  Container(
                    width: 48,
                    height: 48,
                    decoration: BoxDecoration(
                      color: (picked.isVideo
                              ? AppTheme.secondaryIndigo
                              : AppTheme.primaryTeal)
                          .withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Icon(
                      picked.isVideo
                          ? Icons.videocam_rounded
                          : Icons.audio_file_rounded,
                      color: picked.isVideo
                          ? AppTheme.secondaryIndigo
                          : AppTheme.primaryTeal,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          picked.name,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.titleSmall,
                        ),
                        const SizedBox(height: 3),
                        Text(
                          '${_formatSize(picked.sizeBytes)} • ${picked.isVideo ? 'ملف فيديو (تحليل مباشر)' : 'ملف صوتي (تفريغ ثم تحليل)'}',
                          style: theme.textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    tooltip: 'إزالة الملف',
                    onPressed: _isAnalyzing
                        ? null
                        : () {
                            setState(() {
                              _selectedFile = null;
                              _savedMediaPath = null;
                              _savedMediaSourcePath = null;
                            });
                          },
                    icon: const Icon(Icons.close_rounded),
                  ),
                ],
              ),
            ),
          ),
        ],
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('تفاصيل وتحكم التحليل', style: theme.textTheme.titleSmall),
                const SizedBox(height: 10),
                TextField(
                  controller: _mediaTitleController,
                  enabled: !_isAnalyzing,
                  decoration: const InputDecoration(
                    labelText: 'عنوان الحصة (اختياري)',
                    hintText: 'يُولَّد تلقائياً إن تُرك فارغاً',
                    prefixIcon: Icon(Icons.title_rounded),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _mediaSubjectController,
                  enabled: !_isAnalyzing,
                  decoration: const InputDecoration(
                    labelText: 'المادة أو الصف (اختياري)',
                    hintText: 'مثال: لغة إنجليزية — الصف العاشر',
                    prefixIcon: Icon(Icons.school_outlined),
                  ),
                ),
                const SizedBox(height: 14),
                Text('نمط التفريغ', style: theme.textTheme.labelLarge),
                const SizedBox(height: 8),
                if (picked?.isVideo == true)
                  Text(
                    'ملاحظة: ملفات الفيديو تُحلّل مباشرة عبر Gemini بالصوت والصورة.',
                    style: theme.textTheme.bodySmall,
                  )
                else
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      ChoiceChip(
                        label: const Text('تفريغ ذكي ومنظّم'),
                        selected: _effectiveMode == TranscriptionMode.smart,
                        onSelected: _isAnalyzing
                            ? null
                            : (_) => setState(
                                  () => _modeOverride = TranscriptionMode.smart,
                                ),
                        showCheckmark: false,
                      ),
                      ChoiceChip(
                        label: const Text('تفريغ حرفي كامل'),
                        selected: _effectiveMode == TranscriptionMode.verbatim,
                        onSelected: _isAnalyzing
                            ? null
                            : (_) => setState(
                                  () => _modeOverride =
                                      TranscriptionMode.verbatim,
                                ),
                        showCheckmark: false,
                      ),
                    ],
                  ),
                const SizedBox(height: 6),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('ترجمة المحتوى الإنجليزي إلى العربية'),
                  subtitle: const Text(
                    'يحفظ النص الأصلي بجانب الترجمة العربية الدقيقة',
                  ),
                  value: _effectiveTranslate,
                  onChanged: _isAnalyzing
                      ? null
                      : (value) => setState(() => _translateOverride = value),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        FilledButton.icon(
          onPressed: (picked == null || _isAnalyzing) ? null : _startMediaAnalysis,
          icon: const Icon(Icons.auto_awesome_rounded),
          label: const Text('بدء التحليل والتصنيف'),
        ),
      ],
    );
  }

  Widget _buildTextImportSection(ThemeData theme) {
    final textLength = _transcriptController.text.trim().length;
    final wordCount = _transcriptController.text.trim().isEmpty
        ? 0
        : _transcriptController.text.trim().split(RegExp(r'\s+')).length;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Icon(
                      Icons.auto_fix_high_rounded,
                      color: theme.colorScheme.primary,
                      size: 20,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'الصق نصاً عربياً أو إنجليزياً أو مختلطاً لتنظيمه وتصنيفه فوراً.',
                        style: theme.textTheme.bodySmall,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _textTitleController,
                  enabled: !_isAnalyzing,
                  decoration: const InputDecoration(
                    labelText: 'عنوان الحصة (اختياري)',
                    prefixIcon: Icon(Icons.title_rounded),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _textSubjectController,
                  enabled: !_isAnalyzing,
                  decoration: const InputDecoration(
                    labelText: 'المادة أو الصف (اختياري)',
                    prefixIcon: Icon(Icons.school_outlined),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _transcriptController,
                  enabled: !_isAnalyzing,
                  minLines: 7,
                  maxLines: 14,
                  onChanged: (_) => setState(() {}),
                  decoration: InputDecoration(
                    labelText: 'نص الحصة أو الملاحظات الصفية',
                    hintText: 'الصق هنا تفريغ الحصة أو ملاحظاتك الدراسية...',
                    alignLabelWithHint: true,
                    suffixIcon: textLength > 0
                        ? IconButton(
                            tooltip: 'مسح النص',
                            onPressed: _isAnalyzing
                                ? null
                                : () {
                                    _transcriptController.clear();
                                    setState(() {});
                                  },
                            icon: const Icon(Icons.clear_rounded),
                          )
                        : null,
                  ),
                ),
                const SizedBox(height: 6),
                Align(
                  alignment: AlignmentDirectional.centerEnd,
                  child: Text(
                    '$wordCount كلمة • $textLength حرف',
                    style: theme.textTheme.labelSmall,
                  ),
                ),
                const SizedBox(height: 4),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('ترجمة الأجزاء الإنجليزية إلى العربية'),
                  value: _effectiveTranslate,
                  onChanged: _isAnalyzing
                      ? null
                      : (value) => setState(() => _translateOverride = value),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        FilledButton.icon(
          onPressed: (_isAnalyzing || textLength == 0) ? null : _startTextAnalysis,
          icon: const Icon(Icons.analytics_rounded),
          label: const Text('تنظيم وتصنيف النص'),
        ),
      ],
    );
  }

  Future<void> _startJsonImport() async {
    setState(() {
      _isPicking = true;
      _pickerError = null;
      _analysisError = null;
    });

    try {
      final imported = await widget.fileImportService.pickAndParseLessonsJson();
      if (!mounted) return;
      if (imported == null) {
        setState(() => _isPicking = false);
        return;
      }

      setState(() {
        _isPicking = false;
        _isAnalyzing = true;
        _analysisStage = 'جارٍ حفظ الحصص المستوردة محلياً...';
        _analysisProgress = 0.5;
      });

      for (var i = 0; i < imported.length; i++) {
        await widget.onLessonCreated(imported[i]);
        if (!mounted) return;
        setState(() {
          _analysisProgress = 0.5 + (0.5 * (i + 1) / imported.length);
        });
      }

      setState(() {
        _isAnalyzing = false;
        _analysisProgress = 1.0;
      });

      final count = imported.length;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            count == 1
                ? 'تم استيراد الحصة بنجاح من ملف JSON.'
                : 'تم استيراد $count حصص بنجاح من ملف JSON.',
          ),
        ),
      );

      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => LessonDetailScreen(
            lesson: imported.first,
            defaultShowOriginal: widget.settings.showOriginalByDefault,
            onLessonUpdated: widget.onLessonUpdated,
            onLessonDeleted: widget.onLessonDeleted,
          ),
        ),
      );
    } on FormatException catch (e) {
      if (!mounted) return;
      setState(() {
        _isPicking = false;
        _isAnalyzing = false;
        _pickerError = e.message;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _isPicking = false;
        _isAnalyzing = false;
        _pickerError =
            'تعذّر استيراد ملف JSON. يرجى التحقق من الملف والمحاولة مجدداً.';
      });
    }
  }

  Widget _buildJsonImportSection(ThemeData theme) {
    final colorScheme = theme.colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: colorScheme.primary.withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Icon(
                        Icons.data_object_rounded,
                        color: colorScheme.primary,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'استيراد حصة أو نسخة احتياطية JSON',
                            style: theme.textTheme.titleMedium,
                          ),
                          const SizedBox(height: 2),
                          Text(
                            'متوافق مع تطبيق الويب «راصد الحصة» وملفات Flutter بدون الحاجة إلى مفتاح API أو إنترنت.',
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: colorScheme.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                Text(
                  'يدعم الملفات التالية:',
                  style: theme.textTheme.labelLarge,
                ),
                const SizedBox(height: 6),
                const Wrap(
                  spacing: 8,
                  runSpacing: 6,
                  children: [
                    Chip(
                      label: Text('ملف حصة واحدة (.json)'),
                      avatar: Icon(Icons.description_outlined, size: 16),
                    ),
                    Chip(
                      label: Text('نسخة احتياطية للويب'),
                      avatar: Icon(Icons.cloud_download_outlined, size: 16),
                    ),
                    Chip(
                      label: Text('قائمة حصص متعددة'),
                      avatar: Icon(Icons.list_alt_rounded, size: 16),
                    ),
                  ],
                ),
                if (_pickerError != null) ...[
                  const SizedBox(height: 12),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: colorScheme.errorContainer,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      _pickerError!,
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: colorScheme.onErrorContainer,
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        FilledButton.icon(
          onPressed: (_isPicking || _isAnalyzing) ? null : _startJsonImport,
          icon: const Icon(Icons.file_open_rounded),
          label: Text(_isPicking ? 'جارٍ فتح الملف...' : 'اختيار ملف JSON'),
        ),
      ],
    );
  }
}
