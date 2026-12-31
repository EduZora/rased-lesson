"""Configurable Playwright route mock for the Gemini REST API.

Intercepts ``https://generativelanguage.googleapis.com/**`` in Chromium via
``page.route()`` so E2E tests execute deterministically with zero real API keys
and zero outbound network traffic.

Supports:
- Resumable Files API upload (with ``x-goog-upload-url`` exposed)
- Missing ``x-goog-upload-url`` simulation triggering ``uploadType=multipart``
- File state polling (``PROCESSING`` -> ``ACTIVE``)
- Two-stage audio pipeline: ``gemini-transcribe-1`` (v1beta) -> ``gemini-helium`` (v1)
- Direct video pipeline: ``gemini-helium`` (v1beta, ``processing: "auto"``)
- Direct text analysis: ``gemini-helium`` (v1)
- Cleanup ``DELETE /v1beta/{file.name}``
- Error modes: ``401``, ``403``, ``429 quota_exceeded``, ``429 rate_limit``,
  ``503``, HTTP ``200`` with ``status: "failed"``, and ``slow_upload`` for cancel tests
- Request recording & static contract checks (``api-revision``, deprecated models)
"""

from __future__ import annotations

import json
import re
import threading
import time
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import parse_qs, urlparse

GEMINI_ROUTE_GLOB = "https://generativelanguage.googleapis.com/**"
GEMINI_HOST = "generativelanguage.googleapis.com"
MOCK_FILE_NAME = "files/mock-lesson-001"
MOCK_FILE_URI = f"https://{GEMINI_HOST}/v1beta/{MOCK_FILE_NAME}"
MOCK_UPLOAD_URL = (
    f"https://{GEMINI_HOST}/upload/v1beta/files"
    "?upload_id=mock-resumable-session-001&upload_protocol=resumable"
)

DEPRECATED_MODEL_RE = re.compile(r"gemini-(?:2\.5|2\.0|1\.5)(?:[-.\w]*)", re.IGNORECASE)

XSS_SCRIPT_PAYLOAD = "<script>window.__xss=1</script>"
XSS_IMG_PAYLOAD = '<img src=x onerror="window.__xss=2">'


@dataclass
class RecordedRequest:
    """Normalized record of an intercepted Gemini HTTP request."""

    method: str
    url: str
    headers: dict[str, str]
    post_data: str
    post_data_len: int
    timestamp: float = field(default_factory=time.time)

    def path(self) -> str:
        return urlparse(self.url).path

    def query(self) -> dict[str, list[str]]:
        return parse_qs(urlparse(self.url).query)

    def json_body(self) -> Any | None:
        if not self.post_data:
            return None
        try:
            return json.loads(self.post_data)
        except json.JSONDecodeError:
            return None

    def model_name(self) -> str:
        body = self.json_body()
        if isinstance(body, dict) and isinstance(body.get("model"), str):
            return body["model"]
        return ""

    def as_dict(self) -> dict[str, Any]:
        return {
            "method": self.method,
            "url": self.url,
            "headers": dict(self.headers),
            "post_data": self.post_data,
        }


def build_transcript_text(variant: str = "standard") -> str:
    """Return realistic bilingual/Arabic transcript text from gemini-transcribe-1."""
    if variant == "large":
        return "\n".join(
            f"[00:{i * 2:02d}] المعلمة: مقطع تدريبي رقم {i + 1} حول التفاعلات الضوئية والطاقة الخلوية (Segment {i + 1})."
            for i in range(12)
        )
    if variant == "xss":
        return (
            f"صباح الخير {XSS_SCRIPT_PAYLOAD} اليوم ندرس الخلايا {XSS_IMG_PAYLOAD} "
            "والتمثيل الضوئي في المختبر."
        )
    return (
        "صباح الخير جميعًا. Good morning everyone. "
        "Think individually for one minute, then discuss with your partner: what happens to a plant living in the dark? "
        "قبل أن نفتح الكتاب، فكّروا فرديًا لمدة دقيقة ثم ناقشوا مع زميلكم: ماذا يحدث لنبات يعيش في الظلام؟ "
        "Today we explore Photosynthesis inside chloroplasts and stomata openings. "
        "أجبوا بسرية، ثم اكشفوا الأوراق وناقشوا وصححوا الإجابات. "
        "Do not forget to fill in the exit ticket before the end of class with one term and one open question. "
        "لا تنسوا تعبئة تذكرة الخروج قبل نهاية الحصة."
    )


def build_analysis_payload(variant: str = "standard") -> dict[str, Any]:
    """Build a structured JSON payload conforming to _lessonAnalysisSchema."""
    if variant == "large":
        segments = [
            {
                "id": f"large-seg-{i + 1}",
                "startTime": f"{i * 2:02d}:00",
                "endTime": f"{i * 2 + 1:02d}:50",
                "speaker": "المعلمة" if i % 2 == 0 else "طالب",
                "sectionTitle": f"محور رقم {i + 1}",
                "detectedLanguage": "mixed" if i % 3 == 0 else "ar",
                "arabicText": (
                    f"الشرح العربي الكامل للمقطع رقم {i + 1}: يوضّح هذا الجزء "
                    f"خطوة أساسية في الدرس رقم {i + 1} دون أي اختصار."
                ),
                "originalText": (
                    f"Original bilingual segment {i + 1}: detailed classroom explanation "
                    f"marker LARGE_SEG_{i + 1:02d}."
                ),
            }
            for i in range(12)
        ]
        key_terms = [
            {
                "term": f"Term-{i + 1:02d}",
                "arabicMeaning": f"مصطلح علمي رقم {i + 1}",
                "definition": f"تعريف تفصيلي كامل للمصطلح رقم {i + 1} مع علامة LARGE_TERM_{i + 1:02d}.",
            }
            for i in range(10)
        ]
        strategies = [
            {
                "compassId": i + 1,
                "name": f"استراتيجية نشطة {i + 1}",
                "category": ["تعاوني", "استقصاء", "تقويم تكويني", "عصف ذهني", "تفكير ناقد"][i],
                "description": f"وصف الاستراتيجية رقم {i + 1} داخل الحصة الطويلة.",
                "evidenceQuote": f"strategy evidence marker {i + 1} for the classroom review.",
                "timestamp": f"{i * 4:02d}:00",
                "confidence": "high" if i < 3 else "medium",
            }
            for i in range(5)
        ]
        return {
            "title": "حصة طويلة لاختبار عدم الاقتطاع — Full Export Audit",
            "classification": {
                "subject": "العلوم",
                "grade": "الصف الثامن",
                "topic": "اختبار التصدير الكامل للبيانات",
                "detectedLanguage": "mixed",
                "objectives": [
                    f"هدف تعليمي رقم {i + 1} للتحقق من حفظ كل الأهداف."
                    for i in range(4)
                ],
                "overallRating": 4.8,
                "evaluationSummary": "حصة طويلة تحتوي على 12 مقطعًا و10 مصطلحات للتحقق من عدم وجود اقتطاع.",
                "strengths": ["شمولية العرض", "تفاعل الطلبة", "التدرج المنطقي"],
                "improvements": ["إضافة نشاط إثرائي إضافي"],
            },
            "summary": {
                "executiveSummary": "ملخص تنفيذي شامل لحصة مكونة من اثني عشر مقطعًا وعشرة مصطلحات علمية.",
                "keyPoints": [f"نقطة رئيسية رقم {i + 1} من الدرس." for i in range(6)],
                "keyTerms": key_terms,
                "questionsAsked": [
                    "لماذا نحتاج إلى التوثيق الكامل للحصة؟",
                    "كيف يرتبط كل مقطع بالأهداف التعليمية؟",
                ],
                "homeworkAndActions": [
                    f"واجب منزلي رقم {i + 1} مع تفاصيل التسليم."
                    for i in range(4)
                ],
            },
            "segments": segments,
            "strategies": strategies,
        }

    if variant == "xss":
        return {
            "title": f"درس اختبار الأمان {XSS_SCRIPT_PAYLOAD} {XSS_IMG_PAYLOAD}",
            "classification": {
                "subject": f"علوم {XSS_IMG_PAYLOAD}",
                "grade": "الصف السابع",
                "topic": f"اختبار XSS {XSS_SCRIPT_PAYLOAD}",
                "detectedLanguage": "mixed",
                "objectives": [f"فهم الحماية {XSS_IMG_PAYLOAD}"],
                "overallRating": 3.5,
                "evaluationSummary": f"تقييم آمن {XSS_SCRIPT_PAYLOAD}",
                "strengths": [f"قوة {XSS_IMG_PAYLOAD}"],
                "improvements": [f"تحسين {XSS_SCRIPT_PAYLOAD}"],
            },
            "summary": {
                "executiveSummary": f"ملخص محمي {XSS_SCRIPT_PAYLOAD} {XSS_IMG_PAYLOAD}",
                "keyPoints": [f"نقطة محمية {XSS_IMG_PAYLOAD}"],
                "keyTerms": [
                    {
                        "term": f"SafeTerm {XSS_SCRIPT_PAYLOAD}",
                        "arabicMeaning": f"معنى آمن {XSS_IMG_PAYLOAD}",
                        "definition": f"تعريف آمن {XSS_SCRIPT_PAYLOAD}",
                    }
                ],
                "questionsAsked": [f"سؤال؟ {XSS_IMG_PAYLOAD}"],
                "homeworkAndActions": [f"واجب {XSS_SCRIPT_PAYLOAD}"],
            },
            "segments": [
                {
                    "id": "xss-seg-1",
                    "startTime": "00:00",
                    "endTime": "01:00",
                    "speaker": f"المعلم {XSS_IMG_PAYLOAD}",
                    "sectionTitle": f"قسم {XSS_SCRIPT_PAYLOAD}",
                    "detectedLanguage": "mixed",
                    "arabicText": f"نص آمن {XSS_SCRIPT_PAYLOAD} {XSS_IMG_PAYLOAD}",
                    "originalText": f"Raw text {XSS_SCRIPT_PAYLOAD} {XSS_IMG_PAYLOAD}",
                }
            ],
            "strategies": [
                {
                    "name": f"استراتيجية {XSS_IMG_PAYLOAD}",
                    "category": "تقويم تكويني",
                    "description": f"وصف {XSS_SCRIPT_PAYLOAD}",
                    "evidenceQuote": f"اقتباس {XSS_IMG_PAYLOAD}",
                    "timestamp": "00:15",
                    "confidence": "high",
                }
            ],
        }

    if variant == "video":
        return {
            "title": "تجربة الدوائر الكهربائية بالفيديو — Circuits Lab",
            "classification": {
                "subject": "الفيزياء",
                "grade": "الصف التاسع",
                "topic": "التوصيل على التوالي والتوازي",
                "detectedLanguage": "mixed",
                "objectives": [
                    "التمييز بين التوصيل على التوالي والتوازي.",
                    "قياس شدة التيار الكهربائي باستخدام الأميتر.",
                ],
                "overallRating": 4.7,
                "evaluationSummary": "درس عملي مرئي واضح يوظف التجربة الحية والتساؤل العلمي.",
                "strengths": [
                    "عرض بصري مباشر للدائرة الكهربائية.",
                    "توجيه الطلبة للتنبؤ قبل تشغيل المصدر.",
                ],
                "improvements": ["مراجعة وحدات القياس في نهاية الدرس."],
            },
            "summary": {
                "executiveSummary": "استعرض المعلم تجربة عملية لمقارنة إضاءة المصابيح في التوصيل على التوالي والتوازي.",
                "keyPoints": [
                    "في التوصيل على التوالي ينقطع التيار عن الجميع عند تلف أحد المصابيح.",
                    "في التوصيل على التوازي يبقى فرق الجهد ثابتًا عبر كل فرع.",
                ],
                "keyTerms": [
                    {
                        "term": "Series Circuit",
                        "arabicMeaning": "دائرة توالي",
                        "definition": "مسار واحد فقط لمرور التيار الكهربائي.",
                    },
                    {
                        "term": "Parallel Circuit",
                        "arabicMeaning": "دائرة توازي",
                        "definition": "تتعدد فيها مسارات مرور التيار الكهربائي.",
                    },
                ],
                "questionsAsked": [
                    "ماذا سيحدث إذا أزلنا المصباح الأول من دائرة التوالي؟",
                    "أي نوع من التوصيل يُستخدم في المنازل ولماذا؟",
                ],
                "homeworkAndActions": [
                    "رسم مخطط دائرة توازي بمصباحين ومفتاح تحكم.",
                    "كتابة مقارنة مختصرة من 3 نقاط بين التوالي والتوازي.",
                ],
            },
            "segments": [
                {
                    "id": "vid-seg-1",
                    "startTime": "00:00",
                    "endTime": "01:30",
                    "speaker": "المعلم",
                    "sectionTitle": "التمهيد والتنبؤ",
                    "detectedLanguage": "mixed",
                    "arabicText": "اليوم سنقارن عمليًا بين دائرة التوالي (Series Circuit) ودائرة التوازي (Parallel Circuit). توقعوا أولًا أيهما أشد إضاءة.",
                    "originalText": "Today we compare a series circuit and a parallel circuit. Predict first which will glow brighter.",
                },
                {
                    "id": "vid-seg-2",
                    "startTime": "01:30",
                    "endTime": "03:20",
                    "speaker": "المعلم",
                    "sectionTitle": "مشاهدة التجربة وتحليل النتائج",
                    "detectedLanguage": "ar",
                    "arabicText": "لاحظوا على اللوح عند فصل أحد المصابيح في التوالي تنطفئ الدائرة كلها، بينما تستمر المصابيح الأخرى في التوازي.",
                    "originalText": "لاحظوا على اللوح عند فصل أحد المصابيح في التوالي تنطفئ الدائرة كلها، بينما تستمر المصابيح الأخرى في التوازي.",
                },
                {
                    "id": "vid-seg-3",
                    "startTime": "03:20",
                    "endTime": "04:45",
                    "speaker": "طالب",
                    "sectionTitle": "استنتاج التطبيقات اليومية",
                    "detectedLanguage": "ar",
                    "arabicText": "لهذا السبب تُوصَّل أجهزة المنزل على التوازي حتى لا تنطفئ الغرفة كلها عند تعطل مصباح واحد.",
                    "originalText": "لهذا السبب تُوصَّل أجهزة المنزل على التوازي حتى لا تنطفئ الغرفة كلها عند تعطل مصباح واحد.",
                },
            ],
            "strategies": [
                {
                    "name": "التنبؤ والملاحظة والتفسير (POE)",
                    "category": "استقصاء",
                    "description": "طلب المعلم من الطلبة التنبؤ قبل توصيل الدائرة.",
                    "evidenceQuote": "توقعوا أولًا أيهما أشد إضاءة.",
                    "timestamp": "00:25",
                    "confidence": "high",
                },
                {
                    "name": "التعلم بالاكتشاف",
                    "category": "تعاوني",
                    "description": "استنتج الطلبة سبب توصيل المنازل على التوازي.",
                    "evidenceQuote": "لهذا السبب تُوصَّل أجهزة المنزل على التوازي.",
                    "timestamp": "03:25",
                    "confidence": "high",
                },
            ],
        }

    # Default bilingual Grade-8 Science payload
    return {
        "title": "البناء الضوئي والتنفس الخلوي — Bilingual Science Lab",
        "classification": {
            "subject": "العلوم",
            "grade": "الصف الثامن",
            "topic": "تحولات الطاقة في الخلية النباتية",
            "detectedLanguage": "mixed",
            "objectives": [
                "تحديد موقع التمثيل الضوئي داخل البلاستيدات الخضراء.",
                "شرح دور الثغور في تبادل الغازات.",
                "المقارنة بين مدخلات ومخرجات التمثيل الضوئي.",
            ],
            "overallRating": 4.5,
            "evaluationSummary": "حصة ثنائية اللغة منظمة تجمع بين التعلم التعاوني والربط البصري.",
            "strengths": [
                "توظيف استراتيجية فكّر-زاوج-شارك في التمهيد.",
                "دمج واضح للمصطلحات الإنجليزية مع الترجمة العربية.",
            ],
            "improvements": [
                "منح الطلبة زمنًا إضافيًا لكتابة الاستنتاج الفردي.",
            ],
        },
        "summary": {
            "executiveSummary": "تستعرض الحصة آلية التمثيل الضوئي ودور البلاستيدات الخضراء والثغور مع مقارنة مبسطة بالطاقة الخلوية.",
            "keyPoints": [
                "تمتص صبغة الكلوروفيل الطاقة الضوئية داخل البلاستيدات الخضراء.",
                "تدخل غازات ثاني أكسيد الكربون عبر الثغور ويُنتج الأكسجين والجلوكوز.",
                "تساعد تذكرة الخروج على قياس فهم الطلبة في نهاية الحصة.",
            ],
            "keyTerms": [
                {
                    "term": "Photosynthesis",
                    "arabicMeaning": "التمثيل الضوئي",
                    "definition": "عملية تحويل الطاقة الضوئية إلى طاقة كيميائية لإنتاج الغذاء في النبات.",
                },
                {
                    "term": "Chloroplasts",
                    "arabicMeaning": "البلاستيدات الخضراء",
                    "definition": "عضيات خلوية تحتوي على الكلوروفيل وتحدث فيها عملية البناء الضوئي.",
                },
                {
                    "term": "Stomata",
                    "arabicMeaning": "الثغور",
                    "definition": "فتحات مجهرية على سطح الورقة لتبادل الغازات.",
                },
            ],
            "questionsAsked": [
                "ماذا يحدث لنبات يعيش في الظلام لمدة أسبوعين؟",
                "لماذا تنخفض فقاعات الأكسجين عند إبعاد المصباح؟",
            ],
            "homeworkAndActions": [
                "كتابة المعادلة اللفظية للتمثيل الضوئي في الدفتر.",
                "إحضار رسم مبسط للبلاستيدة الخضراء الحصة القادمة.",
            ],
        },
        "segments": [
            {
                "id": "mock-seg-1",
                "startTime": "00:00",
                "endTime": "01:45",
                "speaker": "المعلمة",
                "sectionTitle": "التمهيد التفاعلي",
                "detectedLanguage": "mixed",
                "arabicText": "صباح الخير جميعًا. فكّروا فرديًا لمدة دقيقة ثم ناقشوا مع زميلكم: ماذا يحدث لنبات يعيش في الظلام؟",
                "originalText": "Good morning everyone. Think individually for one minute, then discuss with your partner: what happens to a plant living in the dark?",
            },
            {
                "id": "mock-seg-2",
                "startTime": "01:45",
                "endTime": "04:10",
                "speaker": "المعلمة",
                "sectionTitle": "شرح البلاستيدات الخضراء",
                "detectedLanguage": "mixed",
                "arabicText": "اليوم نستكشف التمثيل الضوئي (Photosynthesis) داخل البلاستيدات الخضراء (Chloroplasts) وفتحات الثغور (Stomata).",
                "originalText": "Today we explore photosynthesis inside chloroplasts and stomata openings.",
            },
            {
                "id": "mock-seg-3",
                "startTime": "04:10",
                "endTime": "06:00",
                "speaker": "المعلمة",
                "sectionTitle": "الغلق وتذكرة الخروج",
                "detectedLanguage": "ar",
                "arabicText": "لا تنسوا تعبئة تذكرة الخروج قبل نهاية الحصة بكتابة مصطلح واحد وسؤال مفتوح.",
                "originalText": "Do not forget to fill in the exit ticket before the end of class with one term and one open question.",
            },
        ],
        "strategies": [
            {
                "compassId": 1,
                "name": "فكّر - زاوج - شارك",
                "category": "تعاوني",
                "description": "منح الطلبة دقيقة للتفكير الفردي قبل النقاش الثنائي والمشاركة الصفية.",
                "evidenceQuote": "فكّروا فرديًا لمدة دقيقة ثم ناقشوا مع زميلكم.",
                "timestamp": "00:15",
                "confidence": "high",
            },
            {
                "compassId": 5,
                "name": "المواجهة (اكشف أوراقك)",
                "category": "تقويم تكويني",
                "description": "إجابة فردية سرية يتبعها كشف متزامن للأوراق ومناقشة وتصحيح.",
                "evidenceQuote": "أجبوا بسرية، ثم اكشفوا الأوراق وناقشوا وصححوا الإجابات.",
                "timestamp": "04:20",
                "confidence": "high",
            },
        ],
    }


def make_interaction_response(
    text: str,
    *,
    interaction_id: str = "int-mock-001",
    status: str = "completed",
    errors: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    """Wrap text in a May-2026 Interactions API ``steps`` response."""
    payload: dict[str, Any] = {
        "id": interaction_id,
        "status": status,
        "steps": [
            {
                "type": "model_output",
                "content": [{"type": "text", "text": text}],
            }
        ]
        if status != "failed"
        else [],
    }
    if errors:
        payload["errors"] = errors
    return payload


def find_forbidden_headers(
    recorded: list[RecordedRequest],
    *,
    check_content_length: bool = True,
) -> list[str]:
    """Return human-readable violations for forbidden Gemini browser headers."""
    violations: list[str] = []
    for req in recorded:
        lower_headers = {k.lower(): v for k, v in req.headers.items()}
        if "api-revision" in lower_headers:
            violations.append(
                f"Forbidden header 'api-revision: {lower_headers['api-revision']}' "
                f"on {req.method} {req.url}"
            )
        if check_content_length and "x-rased-manual-content-length" in lower_headers:
            violations.append(
                f"Forbidden manual Content-Length marker on {req.method} {req.url}"
            )
    return violations


def find_deprecated_models(recorded: list[RecordedRequest]) -> list[str]:
    """Return violations if any intercepted Gemini request references deprecated models."""
    violations: list[str] = []
    for req in recorded:
        match = DEPRECATED_MODEL_RE.search(req.url) or DEPRECATED_MODEL_RE.search(
            req.post_data or ""
        )
        if match:
            violations.append(
                f"Deprecated model '{match.group(0)}' used on {req.method} {req.url}"
            )
    return violations


class GeminiMockController:
    """Thread-safe configurable route handler for Gemini REST API calls."""

    def __init__(self, mode: str = "success_audio_resumable", variant: str = "standard"):
        self.mode = mode
        self.variant = variant
        self.slow_delay_seconds = 10.0
        self.recorded: list[RecordedRequest] = []
        self._lock = threading.Lock()
        self._file_poll_count = 0
        self._interaction_attempt = 0

    def reset_requests(self) -> None:
        with self._lock:
            self.recorded.clear()
            self._file_poll_count = 0
            self._interaction_attempt = 0

    def set_mode(self, mode: str, *, variant: str | None = None) -> None:
        with self._lock:
            self.mode = mode
            if variant is not None:
                self.variant = variant
            self._file_poll_count = 0
            self._interaction_attempt = 0

    def requests_matching(
        self,
        *,
        method: str | None = None,
        path_contains: str | None = None,
        model: str | None = None,
    ) -> list[RecordedRequest]:
        out: list[RecordedRequest] = []
        with self._lock:
            items = list(self.recorded)
        for req in items:
            if method and req.method.upper() != method.upper():
                continue
            if path_contains and path_contains not in req.url:
                continue
            if model and req.model_name() != model:
                continue
            out.append(req)
        return out

    def count_requests(
        self,
        *,
        method: str | None = None,
        path_contains: str | None = None,
        model: str | None = None,
    ) -> int:
        return len(
            self.requests_matching(
                method=method, path_contains=path_contains, model=model
            )
        )

    def install(self, page: Any) -> None:
        """Install the route interception on a Playwright Page or BrowserContext."""
        page.route(GEMINI_ROUTE_GLOB, self._handle)

    def _cors_headers(self, expose: str | None = None) -> dict[str, str]:
        headers = {
            "access-control-allow-origin": "*",
            "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
            "access-control-allow-headers": (
                "content-type, x-goog-api-key, x-goog-upload-protocol, "
                "x-goog-upload-command, x-goog-upload-offset, "
                "x-goog-upload-header-content-length, "
                "x-goog-upload-header-content-type"
            ),
        }
        if expose:
            headers["access-control-expose-headers"] = expose
        return headers

    def _fulfill_json(
        self,
        route: Any,
        status: int,
        payload: dict[str, Any],
        extra_headers: dict[str, str] | None = None,
    ) -> None:
        headers = self._cors_headers()
        headers["content-type"] = "application/json; charset=utf-8"
        if extra_headers:
            headers.update(extra_headers)
        route.fulfill(
            status=status,
            headers=headers,
            body=json.dumps(payload, ensure_ascii=False),
        )

    def _record(self, request: Any) -> RecordedRequest:
        headers = {k.lower(): v for k, v in (request.headers or {}).items()}
        post_data = ""
        post_data_len = 0
        try:
            raw = request.post_data_buffer
            if raw:
                post_data_len = len(raw)
                # Decode small textual payloads (JSON/multipart metadata); avoid giant binary noise
                if post_data_len <= 128_000:
                    post_data = raw.decode("utf-8", errors="replace")
                else:
                    post_data = f"<binary {post_data_len} bytes>"
        except Exception:
            try:
                post_data = request.post_data or ""
                post_data_len = len(post_data.encode("utf-8"))
            except Exception:
                post_data = ""
        rec = RecordedRequest(
            method=request.method,
            url=request.url,
            headers=headers,
            post_data=post_data,
            post_data_len=post_data_len,
        )
        with self._lock:
            self.recorded.append(rec)
        return rec

    def _handle(self, route: Any) -> None:
        request = route.request
        if request.method.upper() == "OPTIONS":
            route.fulfill(status=200, headers=self._cors_headers())
            return

        rec = self._record(request)
        path = rec.path()
        query = rec.query()
        mode = self.mode

        # Global API-key check endpoint
        if rec.method == "GET" and path == "/v1beta/files":
            if mode == "err_401":
                self._fulfill_json(
                    route,
                    401,
                    {"error": {"code": 401, "status": "UNAUTHENTICATED", "message": "API key not valid."}},
                )
                return
            if mode == "err_403":
                self._fulfill_json(
                    route,
                    403,
                    {"error": {"code": 403, "status": "PERMISSION_DENIED", "message": "Access forbidden."}},
                )
                return
            self._fulfill_json(route, 200, {"files": []})
            return

        # Slow upload mode for testing AbortController cancellation
        if mode == "slow_upload":
            deadline = time.time() + self.slow_delay_seconds
            while time.time() < deadline:
                time.sleep(0.1)
            self._fulfill_json(
                route,
                504,
                {"error": {"code": 504, "message": "Mock slow upload timed out."}},
            )
            return

        # File DELETE cleanup
        if rec.method == "DELETE" and path.startswith("/v1beta/files/"):
            self._fulfill_json(route, 200, {})
            return

        # File upload endpoints
        if rec.method == "POST" and path == "/upload/v1beta/files":
            upload_type = query.get("uploadType", [""])[0]
            upload_cmd = rec.headers.get("x-goog-upload-command", "").lower()

            if mode == "err_401":
                self._fulfill_json(
                    route,
                    401,
                    {"error": {"code": 401, "status": "UNAUTHENTICATED", "message": "Invalid API key."}},
                )
                return
            if mode == "err_403":
                self._fulfill_json(
                    route,
                    403,
                    {"error": {"code": 403, "status": "PERMISSION_DENIED", "message": "Permission denied."}},
                )
                return
            if mode == "err_429_quota":
                self._fulfill_json(
                    route,
                    429,
                    {"error": {"code": "quota_exceeded", "message": "Quota exceeded for project."}},
                )
                return

            # Multipart upload fallback endpoint
            if upload_type == "multipart":
                mime = "audio/webm"
                if "video/mp4" in rec.post_data:
                    mime = "video/mp4"
                elif "audio/mp4" in rec.post_data or "audio/m4a" in rec.post_data:
                    mime = "audio/m4a"
                elif "audio/wav" in rec.post_data:
                    mime = "audio/wav"
                self._fulfill_json(
                    route,
                    200,
                    {
                        "file": {
                            "name": MOCK_FILE_NAME,
                            "uri": MOCK_FILE_URI,
                            "mimeType": mime,
                            "state": "ACTIVE",
                        }
                    },
                )
                return

            # Resumable start
            if "start" in upload_cmd:
                if mode == "success_audio_multipart_fallback":
                    # Intentionally omit x-goog-upload-url to trigger multipart fallback
                    self._fulfill_json(
                        route,
                        200,
                        {},
                        extra_headers={
                            "x-goog-upload-status": "active",
                            "access-control-expose-headers": "x-goog-upload-status",
                        },
                    )
                    return
                self._fulfill_json(
                    route,
                    200,
                    {},
                    extra_headers={
                        "x-goog-upload-url": MOCK_UPLOAD_URL,
                        "x-goog-upload-status": "active",
                        "access-control-expose-headers": "x-goog-upload-url, x-goog-upload-status",
                    },
                )
                return

            # Resumable finalize
            if "finalize" in upload_cmd or "upload" in upload_cmd:
                mime = "video/mp4" if mode == "success_video_direct" else "audio/m4a"
                self._fulfill_json(
                    route,
                    200,
                    {
                        "file": {
                            "name": MOCK_FILE_NAME,
                            "uri": MOCK_FILE_URI,
                            "mimeType": mime,
                            "state": "PROCESSING",
                        }
                    },
                )
                return

            self._fulfill_json(
                route,
                200,
                {
                    "file": {
                        "name": MOCK_FILE_NAME,
                        "uri": MOCK_FILE_URI,
                        "mimeType": "audio/webm",
                        "state": "ACTIVE",
                    }
                },
            )
            return

        # File polling endpoint
        if rec.method == "GET" and path.startswith("/v1beta/files/"):
            with self._lock:
                self._file_poll_count += 1
                state = "ACTIVE"
            mime = "video/mp4" if mode == "success_video_direct" else "audio/m4a"
            self._fulfill_json(
                route,
                200,
                {
                    "name": MOCK_FILE_NAME,
                    "uri": MOCK_FILE_URI,
                    "mimeType": mime,
                    "state": state,
                },
            )
            return

        # Interactions API endpoints (v1beta & v1)
        if rec.method == "POST" and path in ("/v1beta/interactions", "/v1/interactions"):
            with self._lock:
                self._interaction_attempt += 1
                attempt = self._interaction_attempt

            if mode == "err_401":
                self._fulfill_json(
                    route,
                    401,
                    {"error": {"code": 401, "status": "UNAUTHENTICATED", "message": "API key not valid."}},
                )
                return
            if mode == "err_403":
                self._fulfill_json(
                    route,
                    403,
                    {"error": {"code": 403, "status": "PERMISSION_DENIED", "message": "Gemini API access denied."}},
                )
                return
            if mode == "err_429_quota":
                self._fulfill_json(
                    route,
                    429,
                    {"error": {"code": "quota_exceeded", "message": "Quota exceeded. Check billing."}},
                )
                return
            if mode == "err_429_rate_limit_then_ok" and attempt == 1:
                self._fulfill_json(
                    route,
                    429,
                    {"error": {"code": "rate_limit_exceeded", "message": "Rate limit exceeded, retry."}},
                )
                return
            if mode == "err_503_then_ok" and attempt == 1:
                self._fulfill_json(
                    route,
                    503,
                    {"error": {"code": 503, "status": "UNAVAILABLE", "message": "Service temporarily unavailable."}},
                )
                return
            if mode == "err_200_failed":
                self._fulfill_json(
                    route,
                    200,
                    make_interaction_response(
                        "",
                        interaction_id="int-mock-failed",
                        status="failed",
                        errors=[{"code": "internal", "message": "Model analysis failed."}],
                    ),
                )
                return

            model = rec.model_name()
            if model == "gemini-transcribe-1":
                transcript = build_transcript_text(self.variant)
                self._fulfill_json(
                    route,
                    200,
                    make_interaction_response(transcript, interaction_id="int-transcribe-001"),
                )
                return

            # gemini-helium structured analysis
            variant = "video" if mode == "success_video_direct" else self.variant
            analysis_json = json.dumps(build_analysis_payload(variant), ensure_ascii=False)
            self._fulfill_json(
                route,
                200,
                make_interaction_response(analysis_json, interaction_id="int-helium-001"),
            )
            return

        # Interaction polling endpoints
        if rec.method == "GET" and re.match(r"^/(v1|v1beta)/interactions/[^/]+$", path):
            variant = "video" if mode == "success_video_direct" else self.variant
            analysis_json = json.dumps(build_analysis_payload(variant), ensure_ascii=False)
            self._fulfill_json(
                route,
                200,
                make_interaction_response(analysis_json, interaction_id=path.rsplit("/", 1)[-1]),
            )
            return

        # Fallback for any unexpected Gemini path
        self._fulfill_json(
            route,
            404,
            {"error": {"code": 404, "message": f"Unmocked Gemini endpoint: {rec.method} {path}"}},
        )
