# راصد الحصة (Rased Lesson)

تطبيق Flutter محلي بالكامل باللغة العربية (`RTL`) لتسجيل واستيراد وتفريغ وتحليل الحصص الدراسية باستخدام **Gemini AI** مباشرةً عبر REST HTTPS، مع **التخزين المحلي الكامل** دون أي خادم خلفي.

## أبرز المميزات

- **تسجيل مباشر للحصة** مع مؤشر موجي حيّ (`WaveformVisualizer`)، إيقاف مؤقت واستئناف، وحفظ تلقائي بصيغة `M4A/AAC`.
- **استيراد الملفات أو النصوص**: دعم ملفات الصوت (`MP3, M4A, WAV, AAC, OGG, FLAC, OPUS, WEBM`) والفيديو (`MP4, MOV, M4V, AVI, 3GP`)، إضافةً إلى لصق النص المفرّغ مباشرة.
- **مسار تحليل ذكي ثنائي المراحل عبر Gemini REST API**:
  - **الصوت**: رفع قابل للاستئناف عبر Files API ← تفريغ عالي الدقة باستخدام `gemini-transcribe-1` (`v1beta/interactions`) ← ترجمة وتلخيص ورصد استراتيجيات بصيغة JSON منظّمة باستخدام `gemini-helium` (`v1/interactions`).
  - **الفيديو**: يُرسل مباشرة إلى `gemini-helium` (`v1beta/interactions`) مع `"processing": "auto"`.
  - حذف مؤقت للملفات المرفوعة من خوادم Gemini فور انتهاء التحليل، مع تفعيل `store: false` للخصوصية في الطلبات المتزامنة.
- **دعم العربية والإنجليزية والثنائية اللغة**: ترجمة تلقائية للشروح والمصطلحات الإنجليزية إلى العربية الفصحى مع إمكانية إظهار/إخفاء النص الأصلي (`إظهار النص الأصلي`).
- **4 تبويبات تفصيلية للحصة**:
  1. **النص المفرّغ**: بحث فوري مع تمييز النتائج، إظهار النص الأصلي، ونسخ النص الكامل.
  2. **الملخص المنظم**: ملخص تنفيذي، أهم النقاط، المصطلحات الأساسية، الأسئلة، وقائمة واجبات تفاعلية.
  3. **تصنيف الحصة**: المادة، الصف، الموضوع، الأهداف، تقييم تفاعلي (1–5 نجوم)، نقاط القوة، وفرص التحسين.
  4. **الاستراتيجيات**: رصد استراتيجيات التعلم النشط مع الدليل المقتبس ومستوى الثقة والانتقال المباشر إلى المقطع الزمني.
- **تصدير ومشاركة دون اتصال**: تقارير `PDF` عربية متكاملة بخط **Tajawal** المضمّن (`assets/fonts/`)، وتقارير `TXT` و`JSON` عبر ورقة المشاركة.
- **دروس نموذجية مدمجة**: درسان كاملان عند أول تشغيل (حصة علوم ثنائية اللغة + حصة لغة عربية).

## هيكل المشروع

```text
lib/
├── main.dart                     # تهيئة التطبيق وتحميل الإعدادات والدروس النموذجية
├── app.dart                      # RasedApp و MainShell (RTL + 4 تبويبات)
├── data/
│   └── sample_lessons.dart       # الدروس النموذجية المدمجة
├── models/
│   ├── enums.dart                # اللغات، أوضاع التفريغ، مصادر الصوت، الثقة
│   ├── transcript_segment.dart   # مقاطع النص المفرّغ والترجمة
│   ├── lesson_analysis.dart      # التصنيف، الملخص، المصطلحات، الاستراتيجيات
│   ├── lesson.dart               # الكيان الرئيسي للحصة
│   └── app_settings.dart         # إعدادات التطبيق ومفتاح API
├── services/
│   ├── gemini_service.dart       # عميل REST المباشر لـ Files API / transcribe-1 / helium
│   ├── lesson_storage_service.dart # تخزين JSON المحلي وإدارة ملفات الوسائط
│   ├── settings_service.dart     # التخزين الآمن للمفتاح والتفضيلات
│   ├── audio_recorder_service.dart # تسجيل الصوت بالميكروفون
│   ├── file_import_service.dart  # استيراد ملفات الصوت والفيديو
│   └── export_service.dart       # تصدير PDF (Tajawal) و TXT و JSON
├── screens/
│   ├── home_screen.dart          # الرئيسية والبحث والتصفية
│   ├── record_screen.dart        # شاشة التسجيل المباشر
│   ├── import_screen.dart        # استيراد ملف أو نص
│   ├── settings_screen.dart      # الإعدادات ومفتاح Gemini API
│   └── lesson_detail_screen.dart # شاشة تفاصيل الحصة ذات التبويبات الأربعة
├── theme/
│   └── app_theme.dart            # ثيم Material 3 الفاتح والداكن بخط Tajawal
└── widgets/
    ├── analysis_progress_card.dart
    ├── export_sheet.dart
    ├── language_badge.dart
    └── waveform_visualizer.dart
test/
├── models_test.dart              # اختبارات النماذج والتسلسل والبحث
├── gemini_service_test.dart      # اختبارات GeminiService باستخدام MockClient
├── storage_and_export_test.dart  # اختبارات التخزين المحلي وتصدير PDF/TXT/JSON
└── widget_test.dart              # اختبارات الواجهة والتنقل والفلاتر
```

## إعداد مفتاح Gemini API

> **ملاحظة أمنية:** لا يحتوي التطبيق على أي مفتاح API مضمّن داخل الشيفرة المصدرية، ولا يجب وضع المفتاح داخل الملفات أو رفعه إلى Git.

1. أنشئ مفتاح API من [Google AI Studio](https://aistudio.google.com/apikey).
2. افتح تطبيق **راصد الحصة** ← انتقل إلى تبويب **الإعدادات**.
3. ألصق المفتاح في حقل **مفتاح Gemini API** ثم اضغط **حفظ** و**اختبار الاتصال**.
4. يُحفظ المفتاح محلياً فقط عبر `flutter_secure_storage` (Keychain على iOS / Keystore على Android) ولا يُرسل إلا مباشرةً إلى خوادم Gemini عند التحليل.

## التشغيل والاختبار

```bash
# تثبيت الحزم
flutter pub get

# تشغيل التطبيق على جهاز متصل أو محاكي
flutter run

# التحليل الساكن (Zero warnings/errors)
flutter analyze

# تشغيل جميع الاختبارات
flutter test
```

## البناء للإنتاج

### Android (APK)
```bash
flutter build apk --release
```

### iOS
```bash
flutter build ios --release
```
*(يتطلب macOS وXcode مع تفعيل شهادة التوقيع).*
