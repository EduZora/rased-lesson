import 'package:material_ui/material_ui.dart';

import '../models/app_settings.dart';
import '../models/enums.dart';
import '../services/gemini_service.dart';
import '../theme/app_theme.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({
    super.key,
    required this.settings,
    required this.geminiService,
    required this.onSettingsChanged,
    required this.onRestoreSamples,
  });

  final AppSettings settings;
  final GeminiService geminiService;
  final Future<void> Function(AppSettings settings) onSettingsChanged;
  final Future<int> Function() onRestoreSamples;

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  late final TextEditingController _apiKeyController;
  final TextEditingController _vocabController = TextEditingController();

  bool _obscureKey = true;
  bool _isTestingKey = false;
  bool? _testSuccess;
  String? _testMessage;

  @override
  void initState() {
    super.initState();
    _apiKeyController = TextEditingController(text: widget.settings.apiKey);
  }

  @override
  void didUpdateWidget(covariant SettingsScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.settings.apiKey != widget.settings.apiKey &&
        _apiKeyController.text.trim() != widget.settings.apiKey.trim()) {
      _apiKeyController.text = widget.settings.apiKey;
    }
  }

  @override
  void dispose() {
    _apiKeyController.dispose();
    _vocabController.dispose();
    super.dispose();
  }

  Future<void> _saveApiKey() async {
    final trimmed = _apiKeyController.text.trim();
    try {
      await widget.onSettingsChanged(widget.settings.copyWith(apiKey: trimmed));
      if (!mounted) return;
      setState(() {
        _testSuccess = null;
        _testMessage = null;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            trimmed.isEmpty
                ? 'تم حذف مفتاح Gemini API.'
                : 'تم حفظ مفتاح Gemini API في التخزين الآمن على جهازك.',
          ),
        ),
      );
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _testSuccess = false;
        _testMessage = 'تعذّر حفظ المفتاح في التخزين الآمن. لم يُحفظ في مساحة تخزين عادية.';
      });
    }
  }

  Future<void> _clearApiKey() async {
    try {
      await widget.onSettingsChanged(widget.settings.copyWith(apiKey: ''));
      if (!mounted) return;
      _apiKeyController.clear();
      setState(() {
        _testSuccess = null;
        _testMessage = null;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تم مسح مفتاح Gemini API.')),
      );
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _testSuccess = false;
        _testMessage = 'تعذّر تأكيد حذف المفتاح من التخزين الآمن. تحقق من إعدادات الجهاز.';
      });
    }
  }


  Future<void> _testApiKey() async {
    final candidate = _apiKeyController.text.trim();
    if (candidate.isEmpty) {
      setState(() {
        _testSuccess = false;
        _testMessage = 'يرجى إدخال مفتاح Gemini API أولاً.';
      });
      return;
    }

    setState(() {
      _isTestingKey = true;
      _testSuccess = null;
      _testMessage = null;
    });

    try {
      await widget.geminiService.testApiKey(candidate);
      if (candidate != widget.settings.apiKey.trim()) {
        await widget.onSettingsChanged(
          widget.settings.copyWith(apiKey: candidate),
        );
      }
      if (!mounted) return;
      setState(() {
        _testSuccess = true;
        _testMessage = 'الاتصال ناجح! مفتاح Gemini API صالح وجاهز للاستخدام.';
      });
    } on GeminiApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _testSuccess = false;
        _testMessage = e.messageAr;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _testSuccess = false;
        _testMessage = 'تعذر التحقق من الاتصال. تأكد من اتصالك بالإنترنت ومن صحة المفتاح.';
      });
    } finally {
      if (mounted) {
        setState(() => _isTestingKey = false);
      }
    }
  }

import 'package:material_ui/material_ui.dart';

import '../models/app_settings.dart';
import '../models/enums.dart';
import '../services/gemini_service.dart';
import '../theme/app_theme.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({
    super.key,
    required this.settings,
    required this.geminiService,
    required this.onSettingsChanged,
    required this.onRestoreSamples,
  });

  final AppSettings settings;
  final GeminiService geminiService;
  final Future<void> Function(AppSettings settings) onSettingsChanged;
  final Future<int> Function() onRestoreSamples;

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  late final TextEditingController _apiKeyController;
  final TextEditingController _vocabController = TextEditingController();

  bool _obscureKey = true;
  bool _isTestingKey = false;
  bool? _testSuccess;
  String? _testMessage;

  @override
  void initState() {
    super.initState();
    _apiKeyController = TextEditingController(text: widget.settings.apiKey);
  }

  @override
  void didUpdateWidget(covariant SettingsScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.settings.apiKey != widget.settings.apiKey &&
        _apiKeyController.text.trim() != widget.settings.apiKey.trim()) {
      _apiKeyController.text = widget.settings.apiKey;
    }
  }

  @override
  void dispose() {
    _apiKeyController.dispose();
    _vocabController.dispose();
    super.dispose();
  }

  Future<void> _saveApiKey() async {
    final trimmed = _apiKeyController.text.trim();
    try {
      await widget.onSettingsChanged(widget.settings.copyWith(apiKey: trimmed));
      if (!mounted) return;
      setState(() {
        _testSuccess = null;
        _testMessage = null;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            trimmed.isEmpty
                ? 'تم حذف مفتاح Gemini API.'
                : 'تم حفظ مفتاح Gemini API في التخزين الآمن على جهازك.',
          ),
        ),
      );
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _testSuccess = false;
        _testMessage = 'تعذّر حفظ المفتاح في التخزين الآمن. لم يُحفظ في مساحة تخزين عادية.';
      });
    }
  }

  Future<void> _clearApiKey() async {
    try {
      await widget.onSettingsChanged(widget.settings.copyWith(apiKey: ''));
      if (!mounted) return;
      _apiKeyController.clear();
      setState(() {
        _testSuccess = null;
        _testMessage = null;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تم مسح مفتاح Gemini API.')),
      );
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _testSuccess = false;
        _testMessage = 'تعذّر تأكيد حذف المفتاح من التخزين الآمن. تحقق من إعدادات الجهاز.';
      });
    }
  }


  Future<void> _testApiKey() async {
    final candidate = _apiKeyController.text.trim();
    if (candidate.isEmpty) {
      setState(() {
        _testSuccess = false;
        _testMessage = 'يرجى إدخال مفتاح Gemini API أولاً.';
      });
      return;
    }

    setState(() {
      _isTestingKey = true;
      _testSuccess = null;
      _testMessage = null;
    });

    try {
      await widget.geminiService.testApiKey(candidate);
      if (candidate != widget.settings.apiKey.trim()) {
        await widget.onSettingsChanged(
          widget.settings.copyWith(apiKey: candidate),
        );
      }
      if (!mounted) return;
      setState(() {
        _testSuccess = true;
        _testMessage = 'الاتصال ناجح! مفتاح Gemini API صالح وجاهز للاستخدام.';
      });
    } on GeminiApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _testSuccess = false;
        _testMessage = e.messageAr;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _testSuccess = false;
        _testMessage = 'تعذر التحقق من الاتصال. تأكد من اتصالك بالإنترنت ومن صحة المفتاح.';
      });
    } finally {
      if (mounted) {
        setState(() => _isTestingKey = false);
      }
    }
  }

  Future<void> _addVocabularyTerm() async {
    final term = _vocabController.text.trim();
    if (term.isEmpty) return;

    final exists = widget.settings.customVocabulary.any(
      (item) => item.toLowerCase() == term.toLowerCase(),
    );
    if (exists) {
      _vocabController.clear();
      return;
    }

    final updated = [...widget.settings.customVocabulary, term];
    _vocabController.clear();
    await widget.onSettingsChanged(
      widget.settings.copyWith(customVocabulary: updated),
    );
  }

  Future<void> _removeVocabularyTerm(String term) async {
    final updated = widget.settings.customVocabulary
        .where((item) => item != term)
        .toList();
    await widget.onSettingsChanged(
      widget.settings.copyWith(customVocabulary: updated),
    );
  }

  Future<void> _restoreSamples() async {
    final added = await widget.onRestoreSamples();
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          added > 0
              ? 'تمت استعادة الحصص التجريبية بنجاح.'
              : 'الحصص التجريبية موجودة ومحدّثة بالفعل.',
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;

    return Scaffold(
      appBar: AppBar(
        title: const Text('الإعدادات'),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            _buildSectionHeader(
              theme,
              icon: Icons.key_rounded,
              title: 'مفتاح Gemini API',
            ),
            const SizedBox(height: 8),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: widget.settings.hasApiKey
                                ? const Color(0xFF059669).withValues(alpha: 0.14)
                                : theme.colorScheme.errorContainer,
                            borderRadius: BorderRadius.circular(20),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                widget.settings.hasApiKey
                                    ? Icons.check_circle_rounded
                                    : Icons.warning_amber_rounded,
                                size: 15,
                                color: widget.settings.hasApiKey
                                    ? const Color(0xFF059669)
                                    : theme.colorScheme.error,
                              ),
                              const SizedBox(width: 5),
                              Text(
                                widget.settings.hasApiKey
                                    ? 'مفتاح محفوظ'
                                    : 'غير مهيّأ',
                                style: theme.textTheme.labelSmall?.copyWith(
                                  fontWeight: FontWeight.w700,
                                  color: widget.settings.hasApiKey
                                      ? const Color(0xFF059669)
                                      : theme.colorScheme.error,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const Spacer(),
                        if (widget.settings.hasApiKey)
                          TextButton.icon(
                            onPressed: _clearApiKey,
                            icon: const Icon(Icons.delete_outline_rounded, size: 17),
                            label: const Text('مسح'),
                          ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Directionality(
                      textDirection: TextDirection.ltr,
                      child: TextField(
                        controller: _apiKeyController,
                        obscureText: _obscureKey,
                        autocorrect: false,
                        enableSuggestions: false,
                        decoration: InputDecoration(
                          labelText: 'Gemini API Key',
                          hintText: 'AIza...',
                          prefixIcon: const Icon(Icons.vpn_key_outlined),
                          suffixIcon: IconButton(
                            tooltip: _obscureKey ? 'إظهار المفتاح' : 'إخفاء المفتاح',
                            onPressed: () {
                              setState(() => _obscureKey = !_obscureKey);
                            },
                            icon: Icon(
                              _obscureKey
                                  ? Icons.visibility_outlined
                                  : Icons.visibility_off_outlined,
                            ),
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: FilledButton.icon(
                            onPressed: _saveApiKey,
                            icon: const Icon(Icons.save_rounded),
                            label: const Text('حفظ المفتاح'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: _isTestingKey ? null : _testApiKey,
                            icon: _isTestingKey
                                ? const SizedBox(
                                    width: 16,
                                    height: 16,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                    ),
                                  )
                                : const Icon(Icons.wifi_tethering_rounded),
                            label: const Text('اختبار الاتصال'),
                          ),
                        ),
                      ],
                    ),
                    if (_testMessage != null) ...[
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: _testSuccess == true
                              ? const Color(0xFF059669).withValues(alpha: 0.12)
                              : theme.colorScheme.errorContainer,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Row(
                          children: [
                            Icon(
                              _testSuccess == true
                                  ? Icons.check_circle_rounded
                                  : Icons.error_outline_rounded,
                              size: 19,
                              color: _testSuccess == true
                                  ? const Color(0xFF059669)
                                  : theme.colorScheme.onErrorContainer,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                _testMessage!,
                                style: theme.textTheme.bodySmall?.copyWith(
                                  color: _testSuccess == true
                                      ? (isDark
                                            ? const Color(0xFF6EE7B7)
                                            : const Color(0xFF065F46))
                                      : theme.colorScheme.onErrorContainer,
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(11),
                      decoration: BoxDecoration(
                        color: theme.colorScheme.surfaceContainerLow,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.lock_outline_rounded,
                            size: 18,
                            color: theme.colorScheme.primary,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              'يُحفظ المفتاح محلياً بأمان على جهازك فقط، ولا يُرسل إلى أي جهة أخرى سوى Google Gemini API.',
                              style: theme.textTheme.bodySmall,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 20),
            _buildSectionHeader(
              theme,
              icon: Icons.tune_rounded,
              title: 'إعدادات التحليل الافتراضية',
            ),
            const SizedBox(height: 8),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text('نمط التفريغ الافتراضي', style: theme.textTheme.titleSmall),
                    const SizedBox(height: 10),
                    SegmentedButton<TranscriptionMode>(
                      showSelectedIcon: false,
                      segments: const [
                        ButtonSegment<TranscriptionMode>(
                          value: TranscriptionMode.smart,
                          label: Text('تفريغ ذكي'),
                        ),
                        ButtonSegment<TranscriptionMode>(
                          value: TranscriptionMode.verbatim,
                          label: Text('تفريغ حرفي'),
                        ),
                      ],
                      selected: {widget.settings.transcriptionMode},
                      onSelectionChanged: (selection) {
                        widget.onSettingsChanged(
                          widget.settings.copyWith(
                            transcriptionMode: selection.first,
                          ),
                        );
                      },
                    ),
                    const SizedBox(height: 8),
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('الترجمة التلقائية إلى العربية'),
                      subtitle: const Text(
                        'ترجمة الحصص الإنجليزية وثنائية اللغة مع حفظ الأصل',
                      ),
                      value: widget.settings.translateToArabic,
                      onChanged: (value) {
                        widget.onSettingsChanged(
                          widget.settings.copyWith(translateToArabic: value),
                        );
                      },
                    ),
                    Divider(height: 1, color: theme.colorScheme.outlineVariant),
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('إظهار النص الأصلي افتراضياً'),
                      subtitle: const Text(
                        'عرض النص الإنجليزي الأصلي بجانب الترجمة في تفاصيل الحصة',
                      ),
                      value: widget.settings.showOriginalByDefault,
                      onChanged: (value) {
                        widget.onSettingsChanged(
                          widget.settings.copyWith(showOriginalByDefault: value),
                        );
                      },
                    ),
                    Divider(height: 1, color: theme.colorScheme.outlineVariant),
                    const SizedBox(height: 12),
                    Text(
                      'المصطلحات المخصصة (Custom Vocabulary)',
                      style: theme.textTheme.titleSmall,
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'أضف أسماء المفاهيم أو المصطلحات العلمية لتحسين دقة التفريغ في gemini-transcribe-1.',
                      style: theme.textTheme.bodySmall,
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _vocabController,
                            textInputAction: TextInputAction.done,
                            onSubmitted: (_) => _addVocabularyTerm(),
                            decoration: const InputDecoration(
                              hintText: 'مثال: Photosynthesis أو البلاستيدات',
                              isDense: true,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        FilledButton.tonalIcon(
                          onPressed: _addVocabularyTerm,
                          icon: const Icon(Icons.add_rounded, size: 18),
                          label: const Text('إضافة'),
                        ),
                      ],
                    ),
                    if (widget.settings.customVocabulary.isNotEmpty) ...[
                      const SizedBox(height: 12),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: widget.settings.customVocabulary
                            .map(
                              (term) => InputChip(
                                label: Text(term),
                                onDeleted: () => _removeVocabularyTerm(term),
                              ),
                            )
                            .toList(),
                      ),
                    ],
                  ],
                ),
              ),
            ),
            const SizedBox(height: 20),
            _buildSectionHeader(
              theme,
              icon: Icons.palette_outlined,
              title: 'المظهر',
            ),
            const SizedBox(height: 8),
            Card(
              child: SwitchListTile(
                contentPadding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 4,
                ),
                secondary: Icon(
                  widget.settings.darkMode
                      ? Icons.dark_mode_rounded
                      : Icons.light_mode_rounded,
                  color: widget.settings.darkMode
                      ? AppTheme.secondaryIndigoLight
                      : AppTheme.accentAmber,
                ),
                title: const Text('الوضع الداكن'),
                subtitle: const Text('مريح للعين أثناء العمل في الإضاءة المنخفضة'),
                value: widget.settings.darkMode,
                onChanged: (value) {
                  widget.onSettingsChanged(
                    widget.settings.copyWith(darkMode: value),
                  );
                },
              ),
            ),
            const SizedBox(height: 20),
            _buildSectionHeader(
              theme,
              icon: Icons.shield_outlined,
              title: 'البيانات والخصوصية',
            ),
            const SizedBox(height: 8),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 5,
                          ),
                          decoration: BoxDecoration(
                            color: theme.colorScheme.primaryContainer,
                            borderRadius: BorderRadius.circular(20),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                Icons.phonelink_lock_rounded,
                                size: 16,
                                color: theme.colorScheme.onPrimaryContainer,
                              ),
                              const SizedBox(width: 6),
                              Text(
                                'تخزين محلي فقط',
                                style: theme.textTheme.labelMedium?.copyWith(
                                  color: theme.colorScheme.onPrimaryContainer,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Text(
                      'تُحفظ جميع التسجيلات والنصوص والتقارير داخل جهازك فقط. عند تحليل ملف، يُرفع مؤقتاً إلى Gemini للمعالجة ثم يُحذف تلقائياً.',
                      style: theme.textTheme.bodySmall,
                    ),
                    const SizedBox(height: 14),
                    OutlinedButton.icon(
                      onPressed: _restoreSamples,
                      icon: const Icon(Icons.restore_rounded),
                      label: const Text('استعادة الحصص التجريبية'),
                    ),
                    const SizedBox(height: 14),
                    Divider(height: 1, color: theme.colorScheme.outlineVariant),
                    const SizedBox(height: 12),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          'تطبيق راصد الحصة',
                          style: theme.textTheme.bodySmall?.copyWith(
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        Text(
                          'الإصدار 1.0.0',
                          style: theme.textTheme.labelSmall,
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSectionHeader(
    ThemeData theme, {
    required IconData icon,
    required String title,
  }) {
    return Row(
      children: [
        Icon(icon, size: 19, color: theme.colorScheme.primary),
        const SizedBox(width: 7),
        Expanded(
          child: Text(title, style: theme.textTheme.titleMedium),
        ),
      ],
    );
  }
}
