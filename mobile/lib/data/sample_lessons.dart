import '../models/enums.dart';
import '../models/lesson.dart';
import '../models/lesson_analysis.dart';
import '../models/transcript_segment.dart';

List<Lesson> buildSampleLessons() {
  final now = DateTime.now();

  final scienceSegments = <TranscriptSegment>[
    const TranscriptSegment(
      id: 'sci-seg-1',
      startTime: '00:00',
      endTime: '03:15',
      speaker: 'المعلمة',
      sectionTitle: 'التهيئة وربط الخبرات السابقة',
      detectedLanguage: LessonLanguage.mixed,
      arabicText:
          'صباح الخير جميعًا. قبل أن نفتح الكتاب، تخيّلوا أن شجرة زيتون صغيرة تعيش داخل شرفة مغلقة ولا يصلها ضوء الشمس. ماذا سيحدث لها بعد أسبوعين؟ فكّروا فرديًا لمدة دقيقة، ثم ناقشوا إجابتكم مع زميلكم المجاور قبل أن نشاركها مع الصف.',
      originalText:
          'Good morning everyone. Before we open the textbook, imagine a small olive tree living on a closed balcony with no sunlight. What will happen to it after two weeks? Think individually for one minute, then discuss your answer with your partner before we share with the class.',
    ),
    const TranscriptSegment(
      id: 'sci-seg-2',
      startTime: '03:15',
      endTime: '07:40',
      speaker: 'المعلمة',
      sectionTitle: 'مفهوم البلاستيدات الخضراء والثغور',
      detectedLanguage: LessonLanguage.mixed,
      arabicText:
          'ممتاز! كما ذكرتم ستذبل الأوراق وتصفرّ لأنها تفقد قدرتها على إنتاج غذائها. هنا يبدأ موضوعنا الأساسي: عملية التمثيل الضوئي (Photosynthesis). تحدث هذه العملية داخل البلاستيدات الخضراء (Chloroplasts)، وهي عضيّات تحتوي على صبغة الكلوروفيل التي تمتص الضوء. ولكي يدخل ثاني أكسيد الكربون ويخرج الأكسجين، تعتمد الورقة على فتحات دقيقة تُسمّى الثغور (Stomata).',
      originalText:
          'Excellent! As you mentioned, the leaves will wilt and turn yellow because they lose their ability to make food. Here begins our core topic: photosynthesis. This process takes place inside chloroplasts, organelles containing chlorophyll pigment that absorbs light. To let carbon dioxide in and oxygen out, the leaf relies on tiny openings called stomata.',
    ),
    const TranscriptSegment(
      id: 'sci-seg-3',
      startTime: '07:40',
      endTime: '12:50',
      speaker: 'المعلمة',
      sectionTitle: 'المخطط البصري ومعادلة التفاعل',
      detectedLanguage: LessonLanguage.mixed,
      arabicText:
          'دعونا نرسم خريطة مفاهيم على السبورة تقسّم التمثيل الضوئي إلى مرحلتين مترابطتين: التفاعلات المعتمدة على الضوء (Light-Dependent Reactions) حيث تتحوّل الطاقة الضوئية إلى طاقة كيميائية مؤقتة في جزيئات ATP، والمرحلة الثانية التي تبني سكر الجلوكوز (Glucose). لاحظوا الأسهم بين المدخلات والمخرجات: ماء وثاني أكسيد الكربون بوجود الضوء، فينتج جلوكوز وأكسجين.',
      originalText:
          'Let us draw a concept map on the board dividing photosynthesis into two connected stages: light-dependent reactions, where light energy turns into temporary chemical energy in ATP molecules, and the second stage that builds glucose sugar. Notice the arrows between inputs and outputs: water and carbon dioxide in the presence of light produce glucose and oxygen.',
    ),
    const TranscriptSegment(
      id: 'sci-seg-4',
      startTime: '12:50',
      endTime: '17:20',
      speaker: 'المعلمة',
      sectionTitle: 'أسئلة سابرة وتعميق الفهم',
      detectedLanguage: LessonLanguage.mixed,
      arabicText:
          'سؤال للتفكير العميق: لماذا تتوقف النباتات في الظلام عن إطلاق الأكسجين رغم أن الماء ما زال متوفرًا في التربة؟ وما الدليل التجريبي الذي يثبت أن شدة الضوء تغيّر سرعة إنتاج فقاعات الأكسجين في نبات الإلوديا المائي؟ لا تكتفوا بكلمة «لأن» — اربطوا إجابتكم بدور جزيئات ATP.',
      originalText:
          'A question for deeper thinking: why do plants in the dark stop releasing oxygen even when water is still available in the soil? And what experimental evidence shows that light intensity changes the rate of oxygen bubbles in the aquatic plant Elodea? Do not stop at "because" — connect your answer to the role of ATP molecules.',
    ),
    const TranscriptSegment(
      id: 'sci-seg-5',
      startTime: '17:20',
      endTime: '21:10',
      speaker: 'المعلمة',
      sectionTitle: 'تحليل تجربة ومناقشة صفية',
      detectedLanguage: LessonLanguage.en,
      arabicText:
          'إذا قارنّا بين قراءتين لمصباح على مسافة عشرين سنتيمترًا ثم أربعين سنتيمترًا، سنجد أن عدد الفقاعات انخفض بوضوح مع زيادة المسافة. هذا يعني أن شدة الضوء عامل محدّد لمعدل التمثيل الضوئي، بشرط أن تبقى درجة الحرارة وتركيز ثاني أكسيد الكربون ثابتَين في التجربة.',
      originalText:
          'If we compare two readings with a lamp placed at twenty centimeters and then forty centimeters, we find that the bubble count drops clearly as distance increases. This means light intensity is a limiting factor for the rate of photosynthesis, provided temperature and carbon dioxide concentration remain constant in the experiment.',
    ),
    const TranscriptSegment(
      id: 'sci-seg-6',
      startTime: '21:10',
      endTime: '24:00',
      speaker: 'المعلمة',
      sectionTitle: 'الغلق وتذكرة الخروج',
      detectedLanguage: LessonLanguage.mixed,
      arabicText:
          'قبل أن نغادر القاعة، أريد من كل طالب تعبئة تذكرة الخروج الصغيرة خلال دقيقتين: اكتبوا المعادلة اللفظية للتمثيل الضوئي، ومصطلحًا علميًا جديدًا تعلمتموه اليوم مع معناه، وسؤالًا واحدًا ما زال يدور في ذهنكم لنبدأ به الحصة القادمة.',
      originalText:
          'Before we leave the classroom, I want every student to fill out this short exit ticket in two minutes: write the word equation for photosynthesis, one new scientific term you learned today with its meaning, and one question still on your mind so we can open the next lesson with it.',
    ),
  ];

  final scienceLesson = Lesson(
    id: 'sample-science-photosynthesis',
    title: 'التمثيل الضوئي والطاقة الخلوية — Photosynthesis',
    createdAt: now.subtract(const Duration(days: 2, hours: 3)),
    durationSeconds: 1440,
    sourceType: AudioSourceType.sample,
    originalFileName: 'grade8_photosynthesis_bilingual.mp3',
    isSample: true,
    classification: const LessonClassification(
      subject: 'العلوم',
      grade: 'الصف الثامن',
      topic: 'التمثيل الضوئي وتحولات الطاقة الخلوية',
      detectedLanguage: LessonLanguage.mixed,
      objectives: [
        'توضيح دور البلاستيدات الخضراء والثغور في عملية التمثيل الضوئي.',
        'التمييز بين التفاعلات المعتمدة على الضوء ومرحلة بناء سكر الجلوكوز.',
        'تفسير أثر شدة الضوء كعامل محدّد لمعدل إنتاج الأكسجين تجريبيًا.',
      ],
      overallRating: 4.6,
      evaluationSummary:
          'حصة ثنائية اللغة عالية التنظيم جمعت بين وضوح المفاهيم العلمية والربط البصري بالتجربة الصفية. برز توظيف التمهيد التفاعلي والأسئلة السابرة لإشراك الطلبة في تفسير الظواهر بدل الاكتفاء بالحفظ.',
      strengths: [
        'دمج سلس للمصطلحات الإنجليزية مع شروح عربية دقيقة ومبسّطة.',
        'استخدام خريطة مفاهيم لربط مدخلات التفاعل بمخرجاته والربط بمرحلة ATP.',
        'غلق الدرس بتذكرة خروج تقيس الفهم الفردي وترصد استفسارات الطلبة.',
      ],
      improvements: [
        'تخصيص وقت أطول لإجابات الطلبة الشفهية ومناقشة الأخطاء المفاهيمية الشائعة.',
        'إضافة مهمة تمايز إثرائية لربط التمثيل الضوئي بالتنفس الخلوي في الحصة التالية.',
      ],
    ),
    summary: const LessonSummary(
      executiveSummary:
          'تناولت الحصة عملية التمثيل الضوئي بوصفها المسار الأساسي لتحويل الطاقة الضوئية إلى طاقة كيميائية داخل النبات. شرحت المعلمة بنية الورقة المسؤولة عن العملية (البلاستيدات الخضراء والثغور)، ثم نظّمت المراحل في خريطة مفاهيم تربط بين التفاعلات المعتمدة على الضوء وتكوين ATP وبناء الجلوكوز، واختتمت بتحليل أثر شدة الضوء وتذكرة خروج تقويمية.',
      keyPoints: [
        'تحدث عملية التمثيل الضوئي داخل البلاستيدات الخضراء بمساعدة صبغة الكلوروفيل.',
        'تنظّم الثغور تبادل الغازات عبر دخول ثاني أكسيد الكربون وخروج الأكسجين.',
        'تحوّل التفاعلات المعتمدة على الضوء الطاقة الضوئية إلى طاقة كيميائية مؤقتة في جزيئات ATP.',
        'يُعد الجلوكوز ناتج الطاقة الأساسي المخزّن إلى جانب الأكسجين المنطلق.',
        'تُؤثّر شدة الضوء بوصفها عاملًا محدّدًا في سرعة إطلاق فقاعات الأكسجين عند ثبات المتغيرات الأخرى.',
      ],
      keyTerms: [
        KeyTerm(
          term: 'Chloroplast',
          arabicMeaning: 'البلاستيدة الخضراء',
          definition:
              'عضيّة خلوية نباتية تحتوي على صبغة الكلوروفيل وتُجرى فيها عملية التمثيل الضوئي.',
        ),
        KeyTerm(
          term: 'ATP',
          arabicMeaning: 'أدينوسين ثلاثي الفوسفات',
          definition:
              'جزيء ناقل للطاقة الكيميائية المؤقتة يتكوّن خلال التفاعلات المعتمدة على الضوء.',
        ),
        KeyTerm(
          term: 'Stomata',
          arabicMeaning: 'الثغور',
          definition:
              'فتحات مجهرية في سطح الورقة تسمح بدخول ثاني أكسيد الكربون وخروج الأكسجين.',
        ),
        KeyTerm(
          term: 'Glucose',
          arabicMeaning: 'سكر الجلوكوز',
          definition:
              'المركّب السكري الناتج عن التمثيل الضوئي والمستخدم مصدرًا للطاقة وبناء الخلايا.',
        ),
        KeyTerm(
          term: 'Light-Dependent Reactions',
          arabicMeaning: 'التفاعلات المعتمدة على الضوء',
          definition:
              'المرحلة الأولى من التمثيل الضوئي التي تتطلب الضوء المباشر لإنتاج ATP وإطلاق الأكسجين.',
        ),
      ],
      questionsAsked: [
        'ماذا سيحدث لشجرة زيتون صغيرة تعيش داخل شرفة مغلقة دون ضوء شمس بعد أسبوعين؟',
        'لماذا تتوقف النباتات في الظلام عن إطلاق الأكسجين رغم توفر الماء في التربة؟',
        'ما الدليل التجريبي على أن شدة الضوء تغيّر سرعة إنتاج فقاعات الأكسجين في نبات الإلوديا؟',
      ],
      homeworkAndActions: [
        'إكمال رسم خريطة مفاهيم التمثيل الضوئي مع كتابة المعادلة اللفظية والرمزية.',
        'حل سؤال تحليل البيانات حول أثر المسافة عن مصدر الضوء (ص ٤٨) مع تثبيت المتغيرات الضابطة.',
        'إحضار ورقتين نباتيتين (إحداهما من الظل والأخرى معرضة للضوء) لنشاط المقارنة القادم.',
      ],
    ),
    segments: scienceSegments,
    strategies: const [
      TeachingStrategy(
        name: 'فكّر-زاوج-شارك',
        category: 'التعلّم التعاوني',
        description:
            'توجيه الطلبة للتفكير الفردي أولًا ثم مناقشة الفكرة مع زميل مجاور قبل المشاركة الجماعية لرفع جاهزية الإجابات.',
        evidenceQuote:
            'فكّروا فرديًا لمدة دقيقة، ثم ناقشوا إجابتكم مع زميلكم المجاور قبل أن نشاركها مع الصف.',
        timestamp: '00:00',
        confidence: StrategyConfidence.high,
      ),
      TeachingStrategy(
        name: 'المنظمات البصرية',
        category: 'التمثيل البصري',
        description:
            'توظيف خريطة مفاهيم على السبورة لتقسيم العملية العلمية المعقدة إلى مرحلتين مترابطتين وتوضيح المدخلات والمخرجات.',
        evidenceQuote:
            'دعونا نرسم خريطة مفاهيم على السبورة تقسّم التمثيل الضوئي إلى مرحلتين مترابطتين',
        timestamp: '07:40',
        confidence: StrategyConfidence.high,
      ),
      TeachingStrategy(
        name: 'طرح الأسئلة السابرة',
        category: 'التفكير الناقد والاستقصاء',
        description:
            'مطالبة الطلبة بتجاوز الإجابات السطحية وربط التفسيرات العلمية بالأدلة التجريبية ودور جزيئات ATP.',
        evidenceQuote:
            'لا تكتفوا بكلمة «لأن» — اربطوا إجابتكم بدور جزيئات ATP.',
        timestamp: '12:50',
        confidence: StrategyConfidence.high,
      ),
      TeachingStrategy(
        name: 'تذكرة الخروج',
        category: 'التقويم التكويني',
        description:
            'استخدام مهمة كتابية سريعة في ختام الحصة لرصد استيعاب المعادلة والمصطلحات واستخلاص الأسئلة المتبقية للحصة القادمة.',
        evidenceQuote:
            'أريد من كل طالب تعبئة تذكرة الخروج الصغيرة خلال دقيقتين',
        timestamp: '21:10',
        confidence: StrategyConfidence.medium,
      ),
    ],
    rawTranscript: scienceSegments.map((s) => s.arabicText).join('\n\n'),
  );

  final arabicSegments = <TranscriptSegment>[
    const TranscriptSegment(
      id: 'arb-seg-1',
      startTime: '00:00',
      endTime: '04:00',
      speaker: 'المعلم',
      sectionTitle: 'الاستهلال والعصف الذهني',
      detectedLanguage: LessonLanguage.ar,
      arabicText:
          'مرحبًا بكم في حصة اللغة العربية. قبل قراءة الأبيات، نكتب في منتصف السبورة كلمة «الوطن». خلال تسعين ثانية، أريد منكم تدفقًا حرًا لأكبر عدد ممكن من الكلمات والصور والمشاعر التي تستدعيها هذه الكلمة في أذهانكم، دون تقييم أو تصحيح لأي فكرة.',
      originalText:
          'مرحبًا بكم في حصة اللغة العربية. قبل قراءة الأبيات، نكتب في منتصف السبورة كلمة «الوطن». خلال تسعين ثانية، أريد منكم تدفقًا حرًا لأكبر عدد ممكن من الكلمات والصور والمشاعر التي تستدعيها هذه الكلمة في أذهانكم، دون تقييم أو تصحيح لأي فكرة.',
    ),
    const TranscriptSegment(
      id: 'arb-seg-2',
      startTime: '04:00',
      endTime: '08:30',
      speaker: 'المعلم',
      sectionTitle: 'قراءة النص واكتشاف الصور البلاغية',
      detectedLanguage: LessonLanguage.ar,
      arabicText:
          'بعد قراءتنا الجهرية للأبيات، لاحظوا كيف خاطب الشاعر وطنه قائلًا: «يا دارُ، أنتِ القصيدةُ التي أُنشِدُها كلَّ صباحٍ». هنا نجد تشبيهًا بليغًا حذف منه الشاعر الأداة ووجه الشبه ليدل على شدة الالتحام. أما حين قال: «يبتسمُ الترابُ حين تعودُ الخطى»، فهي استعارة مكنية جسّدت التراب إنسانًا يبتسم فرحًا.',
      originalText:
          'بعد قراءتنا الجهرية للأبيات، لاحظوا كيف خاطب الشاعر وطنه قائلًا: «يا دارُ، أنتِ القصيدةُ التي أُنشِدُها كلَّ صباحٍ». هنا نجد تشبيهًا بليغًا حذف منه الشاعر الأداة ووجه الشبه ليدل على شدة الالتحام. أما حين قال: «يبتسمُ الترابُ حين تعودُ الخطى»، فهي استعارة مكنية جسّدت التراب إنسانًا يبتسم فرحًا.',
    ),
    const TranscriptSegment(
      id: 'arb-seg-3',
      startTime: '08:30',
      endTime: '14:15',
      speaker: 'المعلم',
      sectionTitle: 'تحليل تعاوني في مجموعات',
      detectedLanguage: LessonLanguage.ar,
      arabicText:
          'سننقسم الآن إلى أربع مجموعات متكاملة، لكل عضو فيها دور محدد: قارئ، ومدوّن للأدلة، ومتحدث رسمي. ستعمل كل مجموعة على تحليل مقطع شعري واحد لاستخراج الصور البلاغية وتفسير أثر الإيقاع الداخلي وتكرار حروف المد في إظهار العاطفة، ثم تعرض خلاصتها خلال دقيقتين.',
      originalText:
          'سننقسم الآن إلى أربع مجموعات متكاملة، لكل عضو فيها دور محدد: قارئ، ومدوّن للأدلة، ومتحدث رسمي. ستعمل كل مجموعة على تحليل مقطع شعري واحد لاستخراج الصور البلاغية وتفسير أثر الإيقاع الداخلي وتكرار حروف المد في إظهار العاطفة، ثم تعرض خلاصتها خلال دقيقتين.',
    ),
    const TranscriptSegment(
      id: 'arb-seg-4',
      startTime: '14:15',
      endTime: '19:00',
      speaker: 'المعلم',
      sectionTitle: 'محاكاة حوارية ولعب الأدوار',
      detectedLanguage: LessonLanguage.ar,
      arabicText:
          'الآن ننتقل إلى فقرة ممتعة: يتقمص أحدكم شخصية الشاعر نفسه، ويجلس زميله في دور المحاور الأدبي ليطرح عليه أسئلة حول سبب اختياره لصورة التراب المبتسم والغربة والحنين. أريد أن نسمع تبريرات نابعة من ألفاظ القصيدة لا من مجرد انطباعات عامة.',
      originalText:
          'الآن ننتقل إلى فقرة ممتعة: يتقمص أحدكم شخصية الشاعر نفسه، ويجلس زميله في دور المحاور الأدبي ليطرح عليه أسئلة حول سبب اختياره لصورة التراب المبتسم والغربة والحنين. أريد أن نسمع تبريرات نابعة من ألفاظ القصيدة لا من مجرد انطباعات عامة.',
    ),
    const TranscriptSegment(
      id: 'arb-seg-5',
      startTime: '19:00',
      endTime: '23:10',
      speaker: 'المعلم',
      sectionTitle: 'صياغة التعليق وتقويم الأقران',
      detectedLanguage: LessonLanguage.ar,
      arabicText:
          'بعد أن كتب كل طالب فقرة تحليلية من ثلاثة أسطر، تبادلوا الدفاتر مع المجموعة المجاورة. استخدموا قائمة المعايير على الشاشة لتقييم كتابة زميلكم: هل حدد الصورة البلاغية بدقة؟ وهل ربطها بالدلالة الشعورية؟ اكتبوا نقطة قوة واحدة ومقترح تحسين محددًا بأسلوب لطيف وبنّاء.',
      originalText:
          'بعد أن كتب كل طالب فقرة تحليلية من ثلاثة أسطر، تبادلوا الدفاتر مع المجموعة المجاورة. استخدموا قائمة المعايير على الشاشة لتقييم كتابة زميلكم: هل حدد الصورة البلاغية بدقة؟ وهل ربطها بالدلالة الشعورية؟ اكتبوا نقطة قوة واحدة ومقترح تحسين محددًا بأسلوب لطيف وبنّاء.',
    ),
    const TranscriptSegment(
      id: 'arb-seg-6',
      startTime: '23:10',
      endTime: '25:45',
      speaker: 'المعلم',
      sectionTitle: 'الخلاصة وبطاقة الخروج',
      detectedLanguage: LessonLanguage.ar,
      arabicText:
          'أحسنتم جميعًا هذا التفاعل الراقي. في الدقائق المتبقية، سلّموني بطاقة الخروج مكتوبًا عليها: بيت الشعر الذي أثّر فيكم أكثر، ونوع الصورة البيانية التي يتضمنها، وجملة واحدة توضّح أثر الإيقاع الداخلي في نفس القارئ.',
      originalText:
          'أحسنتم جميعًا هذا التفاعل الراقي. في الدقائق المتبقية، سلّموني بطاقة الخروج مكتوبًا عليها: بيت الشعر الذي أثّر فيكم أكثر، ونوع الصورة البيانية التي يتضمنها، وجملة واحدة توضّح أثر الإيقاع الداخلي في نفس القارئ.',
    ),
  ];

  final arabicLesson = Lesson(
    id: 'sample-arabic-poetry-homeland',
    title: 'تحليل النص الشعري — قصيدة في حب الوطن',
    createdAt: now.subtract(const Duration(days: 5, hours: 6)),
    durationSeconds: 1545,
    sourceType: AudioSourceType.sample,
    originalFileName: 'grade9_arabic_poetry_analysis.m4a',
    isSample: true,
    classification: const LessonClassification(
      subject: 'اللغة العربية',
      grade: 'الصف التاسع',
      topic: 'التحليل البلاغي والموسيقي لقصيدة في حب الوطن',
      detectedLanguage: LessonLanguage.ar,
      objectives: [
        'التمييز بين التشبيه البليغ والاستعارة المكنية في سياق النص الشعري.',
        'تحليل دور الإيقاع الداخلي وتكرار حروف المد في إبراز العاطفة الوطنية.',
        'كتابة فقرة تحليلية موجزة مدعّمة بالشواهد النصية وتقويمها وفق معايير واضحة.',
      ],
      overallRating: 4.8,
      evaluationSummary:
          'حصة لغوية ثرية ومتنوعة الاستراتيجيات حققت مشاركة نشطة عالية طوال الوقت. نجح المعلم في تحويل التحليل البلاغي من تلقين نظري إلى استكشاف تعاوني ومحاكاة أدبية وتقويم بنّاء بين الأقران.',
      strengths: [
        'تدرّج منطقي من العصف الذهني إلى التحليل العميق فالإنتاج الكتابي والتقويم.',
        'توزيع واضح للأدوار داخل المجموعات مما ضمن مشاركة جميع الطلبة.',
        'استخدام معايير صريحة في التقويم بالأقران تعزز التغذية الراجعة الإيجابية.',
      ],
      improvements: [
        'إضافة مقارنة قصيرة مع نص شعري موازٍ لتعميق مهارة التذوق والنقد الأدبي.',
        'توثيق أبرز إجابات الحوار مع «الشاعر» في لوحة صفية رقمية للرجوع إليها لاحقًا.',
      ],
    ),
    summary: const LessonSummary(
      executiveSummary:
          'ركّزت الحصة على تذوق وتحليل نص شعري وطني عبر استثمار البلاغة والموسيقى الداخلية. استهلّ المعلم الدرس بعصف ذهني حول مفهوم الوطن، ثم استخرج مع الطلبة نماذج للتشبيه البليغ والاستعارة المكنية، وتوسّع عبر العمل التعاوني ولعب الأدوار وتقويم الأقران لترسيخ مهارة الكتابة التحليلية المدعومة بالدليل النصي.',
      keyPoints: [
        'استثارة المعجم العاطفي للطلبة حول الوطن قبل التحليل النصي يرفع جودة التذوق.',
        'يقوم التشبيه البليغ على حذف الأداة ووجه الشبه لتقوية الدلالة وإظهار التماهي.',
        'تضفي الاستعارة المكنية حياة وإحساسًا إنسانيًا على عناصر المكان في القصيدة.',
        'يسهم الإيقاع الداخلي وتكرار حروف المد في نقل نبرة الشوق والاعتزاز.',
        'يعزّز التقويم بالأقران وفق معايير واضحة جودة الكتابة التحليلية ودقة التبرير.',
      ],
      keyTerms: [
        KeyTerm(
          term: 'التشبيه البليغ',
          arabicMeaning: 'تشبيه مباشر بلا أداة ولا وجه شبه',
          definition:
              'صورة بيانية يُحذف فيها أداة التشبيه ووجه الشبه، مثل «أنتِ القصيدةُ»، لبيان شدة الترابط.',
        ),
        KeyTerm(
          term: 'الاستعارة المكنية',
          arabicMeaning: 'تشبيه حُذف منه المشبّه به',
          definition:
              'تعبير مجازي يُحذف فيه المشبّه به ويُرمز إليه بأحد لوازمه، كما في «يبتسمُ الترابُ».',
        ),
        KeyTerm(
          term: 'الإيقاع الداخلي',
          arabicMeaning: 'الموسيقى الخفية داخل البيت الشعري',
          definition:
              'تآلف الأصوات وتكرار الحروف والكلمات داخل الأبيات بما ينسجم مع الحالة الشعورية للنص.',
        ),
      ],
      questionsAsked: [
        'ما الكلمات والصور والمشاعر التي تستدعيها كلمة «الوطن» في أذهانكم؟',
        'كيف أسهمت الاستعارة في «يبتسم التراب» في نقل شعور الفرح بالعودة؟',
        'هل حدّد زميلك الصورة البلاغية بدقة وربطها بالدلالة الشعورية؟',
      ],
      homeworkAndActions: [
        'تنقيح الفقرة التحليلية المكتوبة في ضوء ملاحظات تقويم الأقران.',
        'اختيار بيت شعري آخر من القصيدة وتحليل صورته البيانية وإيقاعه في أربعة أسطر.',
        'إعداد تسجيل صوتي قصير (دقيقة واحدة) لإلقاء المقطع المفضل مع مراعاة التنغيم العاطفي.',
      ],
    ),
    segments: arabicSegments,
    strategies: const [
      TeachingStrategy(
        name: 'العصف الذهني',
        category: 'التفكير الناقد والاستقصاء',
        description:
            'جمع أكبر قدر ممكن من المفردات والمشاعر المرتبطة بعنوان القصيدة خلال زمن محدد دون إصدار أحكام مسبقة.',
        evidenceQuote:
            'أريد منكم تدفقًا حرًا لأكبر عدد ممكن من الكلمات والصور والمشاعر التي تستدعيها هذه الكلمة في أذهانكم، دون تقييم أو تصحيح لأي فكرة.',
        timestamp: '00:00',
        confidence: StrategyConfidence.high,
      ),
      TeachingStrategy(
        name: 'التعلّم التعاوني',
        category: 'التعلّم التعاوني',
        description:
            'تقسيم الطلبة إلى مجموعات عمل ذات أدوار واضحة (قارئ، مدوّن، متحدث) لتحليل المقاطع الشعرية وتقديم خلاصة جماعية.',
        evidenceQuote:
            'سننقسم الآن إلى أربع مجموعات متكاملة، لكل عضو فيها دور محدد: قارئ، ومدوّن للأدلة، ومتحدث رسمي.',
        timestamp: '08:30',
        confidence: StrategyConfidence.high,
      ),
      TeachingStrategy(
        name: 'لعب الأدوار',
        category: 'التعلّم النشط والتمثيل',
        description:
            'محاكاة مقابلة أدبية يتقمص فيها طالب شخصية الشاعر لتبرير اختياراته الفنية استنادًا إلى ألفاظ النص.',
        evidenceQuote:
            'يتقمص أحدكم شخصية الشاعر نفسه، ويجلس زميله في دور المحاور الأدبي ليطرح عليه أسئلة',
        timestamp: '14:15',
        confidence: StrategyConfidence.high,
      ),
      TeachingStrategy(
        name: 'التقويم بالأقران',
        category: 'التقويم التكويني',
        description:
            'تبادل الفقرات التحليلية وتقييمها وفق قائمة معايير واضحة مع تقديم نقطة قوة ومقترح تحسين بنّاء.',
        evidenceQuote:
            'استخدموا قائمة المعايير على الشاشة لتقييم كتابة زميلكم: هل حدد الصورة البلاغية بدقة؟',
        timestamp: '19:00',
        confidence: StrategyConfidence.high,
      ),
      TeachingStrategy(
        name: 'بطاقة الخروج',
        category: 'التقويم التكويني',
        description:
            'قياس الاستيعاب الفردي في نهاية الحصة بطلب تحديد بيت مؤثر وصورة بيانية وأثر الإيقاع الداخلي.',
        evidenceQuote:
            'سلّموني بطاقة الخروج مكتوبًا عليها: بيت الشعر الذي أثّر فيكم أكثر',
        timestamp: '23:10',
        confidence: StrategyConfidence.medium,
      ),
    ],
    rawTranscript: arabicSegments.map((s) => s.arabicText).join('\n\n'),
  );

  return [scienceLesson, arabicLesson];
}
