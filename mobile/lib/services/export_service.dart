import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:intl/intl.dart' as intl;
import 'package:path_provider/path_provider.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:share_plus/share_plus.dart';

import '../models/lesson.dart';

/// Builds offline RTL Arabic reports (TXT, JSON, PDF) and shares them using
/// `share_plus` 13.x (`SharePlus.instance.share`).
class ExportService {
  const ExportService();

  static const String _regularFontAsset = 'assets/fonts/Tajawal-Regular.ttf';
  static const String _boldFontAsset = 'assets/fonts/Tajawal-Bold.ttf';

  /// Formats a complete human-readable Arabic TXT report for [lesson].
  String buildTextReport(Lesson lesson, {bool includeOriginal = true}) {
    final buffer = StringBuffer();
    final dateStr = intl.DateFormat('yyyy/MM/dd - HH:mm').format(
      lesson.createdAt,
    );

    buffer.writeln('══════════════════════════════════════');
    buffer.writeln('تقرير تحليل الحصة — راصد الحصة');
    buffer.writeln('══════════════════════════════════════');
    buffer.writeln('العنوان: ${lesson.title}');
    buffer.writeln('المادة: ${lesson.classification.subject}');
    buffer.writeln('الصف: ${lesson.classification.grade}');
    buffer.writeln('الموضوع: ${lesson.classification.topic}');
    buffer.writeln('اللغة: ${lesson.classification.detectedLanguage.labelAr}');
    buffer.writeln('التاريخ: $dateStr');
    buffer.writeln('المدة: ${lesson.formattedDuration}');
    buffer.writeln('المصدر: ${lesson.sourceType.labelAr}');
    buffer.writeln(
      'التقييم العام: ${lesson.classification.overallRating.toStringAsFixed(1)} / 5.0',
    );
    buffer.writeln();

    buffer.writeln('── التقييم التربوي والأهداف ──');
    buffer.writeln(lesson.classification.evaluationSummary);
    if (lesson.classification.objectives.isNotEmpty) {
      buffer.writeln('\nأهداف الحصة:');
      for (final obj in lesson.classification.objectives) {
        buffer.writeln('• $obj');
      }
    }
    if (lesson.classification.strengths.isNotEmpty) {
      buffer.writeln('\nنقاط القوة:');
      for (final item in lesson.classification.strengths) {
        buffer.writeln('✓ $item');
      }
    }
    if (lesson.classification.improvements.isNotEmpty) {
      buffer.writeln('\nفرص التحسين:');
      for (final item in lesson.classification.improvements) {
        buffer.writeln('△ $item');
      }
    }
    buffer.writeln();

    buffer.writeln('── الملخص المنظم ──');
    buffer.writeln(lesson.summary.executiveSummary);
    if (lesson.summary.keyPoints.isNotEmpty) {
      buffer.writeln('\nأهم النقاط:');
      for (final point in lesson.summary.keyPoints) {
        buffer.writeln('• $point');
      }
    }
    if (lesson.summary.keyTerms.isNotEmpty) {
      buffer.writeln('\nالمصطلحات الأساسية:');
      for (final term in lesson.summary.keyTerms) {
        buffer.writeln(
          '• ${term.term} (${term.arabicMeaning}): ${term.definition}',
        );
      }
    }
    if (lesson.summary.questionsAsked.isNotEmpty) {
      buffer.writeln('\nالأسئلة المطروحة:');
      for (final q in lesson.summary.questionsAsked) {
        buffer.writeln('؟ $q');
      }
    }
    if (lesson.summary.homeworkAndActions.isNotEmpty) {
      buffer.writeln('\nالواجبات والمهام:');
      for (final hw in lesson.summary.homeworkAndActions) {
        buffer.writeln('☐ $hw');
      }
    }
    buffer.writeln();

    buffer.writeln('── استراتيجيات التعلم النشط المرصودة (${lesson.strategyCount}) ──');
    for (var i = 0; i < lesson.strategies.length; i++) {
      final st = lesson.strategies[i];
      buffer.writeln(
        '${i + 1}. ${st.name} [${st.category}] — الثقة: ${st.confidence.labelAr} (${st.timestamp})',
      );
      buffer.writeln('   الوصف: ${st.description}');
      if (st.evidenceQuote.trim().isNotEmpty) {
        buffer.writeln('   الدليل: "${st.evidenceQuote}"');
      }
    }
    buffer.writeln();

    buffer.writeln('── النص المفرّغ ──');
    for (final seg in lesson.segments) {
      final range = seg.endTime.trim().isNotEmpty
          ? '${seg.startTime} - ${seg.endTime}'
          : seg.startTime;
      final headerParts = <String>[
        '[$range]',
        if (seg.sectionTitle != null && seg.sectionTitle!.trim().isNotEmpty)
          seg.sectionTitle!.trim(),
        if (seg.speaker != null && seg.speaker!.trim().isNotEmpty)
          seg.speaker!.trim(),
        '(${seg.detectedLanguage.labelAr})',
      ];
      buffer.writeln(headerParts.join(' '));
      buffer.writeln(seg.arabicText);
      if (includeOriginal && seg.hasOriginalDifference) {
        buffer.writeln('الأصل: ${seg.originalText}');
      }
      buffer.writeln();
    }

    return buffer.toString().trimRight();
  }

  /// Formats [lesson] as pretty-printed UTF-8 JSON.
  String buildJsonReport(Lesson lesson) {
    const encoder = JsonEncoder.withIndent('  ');
    return encoder.convert(lesson.toJson());
  }

  /// Generates a multi-page, 100% offline RTL Arabic PDF report using bundled
  /// Tajawal TTF fonts.
  Future<Uint8List> buildPdfBytes(
    Lesson lesson, {
    bool includeOriginal = true,
    ByteData? regularFontOverride,
    ByteData? boldFontOverride,
  }) async {
    final regularData =
        regularFontOverride ?? await rootBundle.load(_regularFontAsset);
    final boldData = boldFontOverride ?? await rootBundle.load(_boldFontAsset);

    final regularFont = pw.Font.ttf(regularData);
    final boldFont = pw.Font.ttf(boldData);

    final pdf = pw.Document(
      title: lesson.title,
      author: 'راصد الحصة',
      subject: lesson.classification.subject,
    );

    const primaryColor = PdfColor.fromInt(0xFF0F766E);
    const primaryLight = PdfColor.fromInt(0xFFE6F4F1);
    const secondaryColor = PdfColor.fromInt(0xFF3730A3);
    const borderColor = PdfColor.fromInt(0xFFD1D5DB);
    const mutedColor = PdfColor.fromInt(0xFF4B5563);
    const surfaceColor = PdfColor.fromInt(0xFFF8FAFC);

    final dateStr = intl.DateFormat('yyyy/MM/dd - HH:mm').format(
      lesson.createdAt,
    );

    final theme = pw.ThemeData.withFont(
      base: regularFont,
      bold: boldFont,
    );

    pdf.addPage(
      pw.MultiPage(
        pageFormat: PdfPageFormat.a4,
        margin: const pw.EdgeInsets.fromLTRB(28, 30, 28, 34),
        textDirection: pw.TextDirection.rtl,
        theme: theme,
        header: (context) {
          if (context.pageNumber == 1) return pw.SizedBox.shrink();
          return pw.Container(
            margin: const pw.EdgeInsets.only(bottom: 12),
            padding: const pw.EdgeInsets.only(bottom: 6),
            decoration: const pw.BoxDecoration(
              border: pw.Border(
                bottom: pw.BorderSide(color: borderColor, width: 0.7),
              ),
            ),
            child: pw.Row(
              mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
              children: [
                pw.Text(
                  lesson.title,
                  style: pw.TextStyle(
                    font: boldFont,
                    fontSize: 10,
                    color: primaryColor,
                  ),
                ),
                pw.Text(
                  'راصد الحصة',
                  style: const pw.TextStyle(fontSize: 9, color: mutedColor),
                ),
              ],
            ),
          );
        },
        footer: (context) => pw.Container(
          margin: const pw.EdgeInsets.only(top: 10),
          padding: const pw.EdgeInsets.only(top: 6),
          decoration: const pw.BoxDecoration(
            border: pw.Border(
              top: pw.BorderSide(color: borderColor, width: 0.6),
            ),
          ),
          child: pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              pw.Text(
                'تقرير مولّد محلياً عبر راصد الحصة',
                style: const pw.TextStyle(fontSize: 8.5, color: mutedColor),
              ),
              pw.Text(
                'صفحة ${context.pageNumber} من ${context.pagesCount}',
                style: const pw.TextStyle(fontSize: 8.5, color: mutedColor),
              ),
            ],
          ),
        ),
        build: (context) => [
          // Header banner
          pw.Container(
            padding: const pw.EdgeInsets.all(16),
            decoration: pw.BoxDecoration(
              color: primaryColor,
              borderRadius: pw.BorderRadius.circular(10),
            ),
            child: pw.Column(
              crossAxisAlignment: pw.CrossAxisAlignment.stretch,
              children: [
                pw.Text(
                  'تقرير تحليل الحصة الدراسية',
                  style: pw.TextStyle(
                    font: boldFont,
                    fontSize: 11,
                    color: PdfColors.white,
                  ),
                ),
                pw.SizedBox(height: 6),
                pw.Text(
                  lesson.title,
                  style: pw.TextStyle(
                    font: boldFont,
                    fontSize: 18,
                    color: PdfColors.white,
                  ),
                ),
                pw.SizedBox(height: 8),
                pw.Wrap(
                  spacing: 12,
                  runSpacing: 4,
                  children: [
                    pw.Text(
                      'التاريخ: $dateStr',
                      style: const pw.TextStyle(
                        fontSize: 9.5,
                        color: PdfColors.white,
                      ),
                    ),
                    pw.Text(
                      'المدة: ${lesson.formattedDuration}',
                      style: const pw.TextStyle(
                        fontSize: 9.5,
                        color: PdfColors.white,
                      ),
                    ),
                    pw.Text(
                      'المصدر: ${lesson.sourceType.labelAr}',
                      style: const pw.TextStyle(
                        fontSize: 9.5,
                        color: PdfColors.white,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          pw.SizedBox(height: 14),

          // Classification card
          _pdfSectionTitle('تصنيف الحصة والتقييم', boldFont, primaryColor),
          pw.Container(
            padding: const pw.EdgeInsets.all(12),
            decoration: pw.BoxDecoration(
              color: primaryLight,
              borderRadius: pw.BorderRadius.circular(8),
              border: pw.Border.all(color: primaryColor, width: 0.5),
            ),
            child: pw.Column(
              crossAxisAlignment: pw.CrossAxisAlignment.stretch,
              children: [
                pw.Row(
                  mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                  children: [
                    _pdfMetaItem(
                      'المادة',
                      lesson.classification.subject,
                      boldFont,
                    ),
                    _pdfMetaItem('الصف', lesson.classification.grade, boldFont),
                    _pdfMetaItem(
                      'اللغة',
                      lesson.classification.detectedLanguage.labelAr,
                      boldFont,
                    ),
                    _pdfMetaItem(
                      'التقييم',
                      '${lesson.classification.overallRating.toStringAsFixed(1)} / 5',
                      boldFont,
                    ),
                  ],
                ),
                pw.SizedBox(height: 8),
                pw.Text(
                  'الموضوع: ${lesson.classification.topic}',
                  style: pw.TextStyle(font: boldFont, fontSize: 10),
                ),
                pw.SizedBox(height: 4),
                pw.Text(
                  lesson.classification.evaluationSummary,
                  style: const pw.TextStyle(fontSize: 9.5, lineSpacing: 2.5),
                ),
              ],
            ),
          ),

          if (lesson.classification.objectives.isNotEmpty) ...[
            pw.SizedBox(height: 10),
            pw.Text(
              'أهداف الحصة:',
              style: pw.TextStyle(font: boldFont, fontSize: 10.5),
            ),
            pw.SizedBox(height: 4),
            ...lesson.classification.objectives.map(
              (obj) => _pdfBullet(obj),
            ),
          ],

          if (lesson.classification.strengths.isNotEmpty ||
              lesson.classification.improvements.isNotEmpty) ...[
            pw.SizedBox(height: 10),
            pw.Row(
              crossAxisAlignment: pw.CrossAxisAlignment.start,
              children: [
                if (lesson.classification.strengths.isNotEmpty)
                  pw.Expanded(
                    child: pw.Container(
                      padding: const pw.EdgeInsets.all(10),
                      decoration: pw.BoxDecoration(
                        color: surfaceColor,
                        borderRadius: pw.BorderRadius.circular(6),
                        border: pw.Border.all(color: borderColor, width: 0.5),
                      ),
                      child: pw.Column(
                        crossAxisAlignment: pw.CrossAxisAlignment.stretch,
                        children: [
                          pw.Text(
                            'نقاط القوة',
                            style: pw.TextStyle(
                              font: boldFont,
                              fontSize: 10,
                              color: primaryColor,
                            ),
                          ),
                          pw.SizedBox(height: 4),
                          ...lesson.classification.strengths.map(_pdfBullet),
                        ],
                      ),
                    ),
                  ),
                if (lesson.classification.strengths.isNotEmpty &&
                    lesson.classification.improvements.isNotEmpty)
                  pw.SizedBox(width: 10),
                if (lesson.classification.improvements.isNotEmpty)
                  pw.Expanded(
                    child: pw.Container(
                      padding: const pw.EdgeInsets.all(10),
                      decoration: pw.BoxDecoration(
                        color: surfaceColor,
                        borderRadius: pw.BorderRadius.circular(6),
                        border: pw.Border.all(color: borderColor, width: 0.5),
                      ),
                      child: pw.Column(
                        crossAxisAlignment: pw.CrossAxisAlignment.stretch,
                        children: [
                          pw.Text(
                            'فرص التحسين',
                            style: pw.TextStyle(
                              font: boldFont,
                              fontSize: 10,
                              color: secondaryColor,
                            ),
                          ),
                          pw.SizedBox(height: 4),
                          ...lesson.classification.improvements.map(_pdfBullet),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ],
          pw.SizedBox(height: 16),

          // Summary section
          _pdfSectionTitle('الملخص المنظم', boldFont, primaryColor),
          pw.Text(
            lesson.summary.executiveSummary,
            style: const pw.TextStyle(fontSize: 10, lineSpacing: 3),
          ),

          if (lesson.summary.keyPoints.isNotEmpty) ...[
            pw.SizedBox(height: 8),
            pw.Text(
              'أهم النقاط:',
              style: pw.TextStyle(font: boldFont, fontSize: 10.5),
            ),
            pw.SizedBox(height: 4),
            ...lesson.summary.keyPoints.map(_pdfBullet),
          ],

          if (lesson.summary.keyTerms.isNotEmpty) ...[
            pw.SizedBox(height: 12),
            pw.Text(
              'المصطلحات الأساسية:',
              style: pw.TextStyle(font: boldFont, fontSize: 10.5),
            ),
            pw.SizedBox(height: 6),
            pw.TableHelper.fromTextArray(
              context: context,
              headerDirection: pw.TextDirection.rtl,
              tableWidth: pw.TableWidth.max,
              border: pw.TableBorder.all(color: borderColor, width: 0.5),
              headerDecoration: const pw.BoxDecoration(color: primaryLight),
              headerStyle: pw.TextStyle(
                font: boldFont,
                fontSize: 9.5,
                color: primaryColor,
              ),
              cellStyle: const pw.TextStyle(fontSize: 9, lineSpacing: 2),
              cellPadding: const pw.EdgeInsets.symmetric(
                horizontal: 8,
                vertical: 6,
              ),
              headers: ['التعريف', 'المعنى بالعربية', 'المصطلح'],
              data: lesson.summary.keyTerms
                  .map(
                    (term) => [term.definition, term.arabicMeaning, term.term],
                  )
                  .toList(),
            ),
          ],

          if (lesson.summary.questionsAsked.isNotEmpty) ...[
            pw.SizedBox(height: 10),
            pw.Text(
              'الأسئلة المطروحة:',
              style: pw.TextStyle(font: boldFont, fontSize: 10.5),
            ),
            pw.SizedBox(height: 4),
            ...lesson.summary.questionsAsked.map(_pdfBullet),
          ],

          if (lesson.summary.homeworkAndActions.isNotEmpty) ...[
            pw.SizedBox(height: 10),
            pw.Text(
              'الواجبات والمهام:',
              style: pw.TextStyle(font: boldFont, fontSize: 10.5),
            ),
            pw.SizedBox(height: 4),
            ...lesson.summary.homeworkAndActions.map(_pdfBullet),
          ],
          pw.SizedBox(height: 16),

          // Strategies section
          _pdfSectionTitle(
            'استراتيجيات التعلم النشط المرصودة (${lesson.strategyCount})',
            boldFont,
            primaryColor,
          ),
          ...lesson.strategies.map(
            (strategy) => pw.Container(
              margin: const pw.EdgeInsets.only(bottom: 8),
              padding: const pw.EdgeInsets.all(10),
              decoration: pw.BoxDecoration(
                color: surfaceColor,
                borderRadius: pw.BorderRadius.circular(7),
                border: pw.Border.all(color: borderColor, width: 0.6),
              ),
              child: pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.stretch,
                children: [
                  pw.Row(
                    mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                    children: [
                      pw.Text(
                        '${strategy.name} • ${strategy.category}',
                        style: pw.TextStyle(
                          font: boldFont,
                          fontSize: 10.5,
                          color: secondaryColor,
                        ),
                      ),
                      pw.Text(
                        'الثقة: ${strategy.confidence.labelAr} (${strategy.timestamp})',
                        style: const pw.TextStyle(
                          fontSize: 8.5,
                          color: mutedColor,
                        ),
                      ),
                    ],
                  ),
                  pw.SizedBox(height: 4),
                  pw.Text(
                    strategy.description,
                    style: const pw.TextStyle(fontSize: 9.5, lineSpacing: 2),
                  ),
                  if (strategy.evidenceQuote.trim().isNotEmpty) ...[
                    pw.SizedBox(height: 4),
                    pw.Container(
                      padding: const pw.EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 5,
                      ),
                      decoration: const pw.BoxDecoration(
                        color: PdfColors.white,
                        border: pw.Border(
                          right: pw.BorderSide(color: primaryColor, width: 2.5),
                        ),
                      ),
                      child: pw.Text(
                        'الدليل: "${strategy.evidenceQuote}"',
                        style: const pw.TextStyle(
                          fontSize: 9,
                          color: mutedColor,
                          lineSpacing: 2,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          pw.SizedBox(height: 16),

          // Transcript section
          _pdfSectionTitle('النص المفرّغ للحصة', boldFont, primaryColor),
          ...lesson.segments.map((segment) {
            final range = segment.endTime.trim().isNotEmpty
                ? '${segment.startTime} - ${segment.endTime}'
                : segment.startTime;
            final meta = <String>[
              range,
              if (segment.sectionTitle != null &&
                  segment.sectionTitle!.trim().isNotEmpty)
                segment.sectionTitle!.trim(),
              if (segment.speaker != null && segment.speaker!.trim().isNotEmpty)
                segment.speaker!.trim(),
              segment.detectedLanguage.labelAr,
            ].join(' | ');

            return pw.Container(
              margin: const pw.EdgeInsets.only(bottom: 8),
              padding: const pw.EdgeInsets.all(10),
              decoration: pw.BoxDecoration(
                color: PdfColors.white,
                borderRadius: pw.BorderRadius.circular(6),
                border: pw.Border.all(color: borderColor, width: 0.5),
              ),
              child: pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.stretch,
                children: [
                  pw.Text(
                    meta,
                    style: pw.TextStyle(
                      font: boldFont,
                      fontSize: 8.5,
                      color: primaryColor,
                    ),
                  ),
                  pw.SizedBox(height: 4),
                  pw.Text(
                    segment.arabicText,
                    style: const pw.TextStyle(fontSize: 9.5, lineSpacing: 2.8),
                  ),
                  if (includeOriginal && segment.hasOriginalDifference) ...[
                    pw.SizedBox(height: 5),
                    pw.Container(
                      padding: const pw.EdgeInsets.all(6),
                      decoration: pw.BoxDecoration(
                        color: surfaceColor,
                        borderRadius: pw.BorderRadius.circular(4),
                      ),
                      child: pw.Directionality(
                        textDirection: pw.TextDirection.ltr,
                        child: pw.Text(
                          segment.originalText,
                          style: const pw.TextStyle(
                            fontSize: 8.5,
                            color: mutedColor,
                            lineSpacing: 2,
                          ),
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            );
          }),
        ],
      ),
    );

    return pdf.save();
  }

  /// Shares the formatted TXT report via the platform share sheet.
  Future<void> shareText(
    Lesson lesson, {
    bool includeOriginal = true,
  }) async {
    final content = buildTextReport(lesson, includeOriginal: includeOriginal);
    final file = await _writeTempFile(
      fileName: '${_safeFileBase(lesson.title)}.txt',
      bytes: utf8.encode(content),
    );
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile(file.path, mimeType: 'text/plain')],
        subject: 'تقرير الحصة: ${lesson.title}',
        title: 'تصدير تقرير نصي',
      ),
    );
  }

  /// Shares the structured JSON export via the platform share sheet.
  Future<void> shareJson(Lesson lesson) async {
    final content = buildJsonReport(lesson);
    final file = await _writeTempFile(
      fileName: '${_safeFileBase(lesson.title)}.json',
      bytes: utf8.encode(content),
    );
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile(file.path, mimeType: 'application/json')],
        subject: 'بيانات الحصة JSON: ${lesson.title}',
        title: 'تصدير ملف JSON',
      ),
    );
  }

  /// Shares the generated RTL Arabic PDF report via the platform share sheet.
  Future<void> sharePdf(
    Lesson lesson, {
    bool includeOriginal = true,
  }) async {
    final bytes = await buildPdfBytes(lesson, includeOriginal: includeOriginal);
    final file = await _writeTempFile(
      fileName: '${_safeFileBase(lesson.title)}.pdf',
      bytes: bytes,
    );
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile(file.path, mimeType: 'application/pdf')],
        subject: 'تقرير PDF: ${lesson.title}',
        title: 'تصدير تقرير PDF',
      ),
    );
  }

  pw.Widget _pdfSectionTitle(
    String title,
    pw.Font boldFont,
    PdfColor color,
  ) {
    return pw.Container(
      margin: const pw.EdgeInsets.only(bottom: 8),
      padding: const pw.EdgeInsets.only(bottom: 4),
      decoration: pw.BoxDecoration(
        border: pw.Border(
          bottom: pw.BorderSide(color: color, width: 1.4),
        ),
      ),
      child: pw.Text(
        title,
        style: pw.TextStyle(font: boldFont, fontSize: 12.5, color: color),
      ),
    );
  }

  pw.Widget _pdfMetaItem(String label, String value, pw.Font boldFont) {
    return pw.Column(
      crossAxisAlignment: pw.CrossAxisAlignment.start,
      children: [
        pw.Text(
          label,
          style: const pw.TextStyle(fontSize: 8, color: PdfColors.blueGrey700),
        ),
        pw.SizedBox(height: 1),
        pw.Text(
          value,
          style: pw.TextStyle(font: boldFont, fontSize: 9.5),
        ),
      ],
    );
  }

  pw.Widget _pdfBullet(String text) {
    return pw.Padding(
      padding: const pw.EdgeInsets.only(bottom: 3),
      child: pw.Row(
        crossAxisAlignment: pw.CrossAxisAlignment.start,
        children: [
          pw.Text('• ', style: const pw.TextStyle(fontSize: 9.5)),
          pw.Expanded(
            child: pw.Text(
              text,
              style: const pw.TextStyle(fontSize: 9.5, lineSpacing: 2),
            ),
          ),
        ],
      ),
    );
  }

  Future<File> _writeTempFile({
    required String fileName,
    required List<int> bytes,
  }) async {
    final tempDir = await getTemporaryDirectory();
    final exportDir = Directory(
      '${tempDir.path}${Platform.pathSeparator}rased_exports',
    );
    if (!await exportDir.exists()) {
      await exportDir.create(recursive: true);
    }
    final file = File('${exportDir.path}${Platform.pathSeparator}$fileName');
    await file.writeAsBytes(bytes, flush: true);
    return file;
  }

  String _safeFileBase(String title) {
    final cleaned = title
        .trim()
        .replaceAll(RegExp(r'[\\/:*?"<>|]+'), '_')
        .replaceAll(RegExp(r'\s+'), '_');
    if (cleaned.isEmpty) {
      return 'rased_lesson_${DateTime.now().millisecondsSinceEpoch}';
    }
    return cleaned.length > 48 ? cleaned.substring(0, 48) : cleaned;
  }
}
