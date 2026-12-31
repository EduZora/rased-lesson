/**
 * «راصد الحصة» — Deterministic no-key analysis.
 *
 * This path never fabricates a transcript, timestamps, lesson content, ratings,
 * homework, or strategies. It only extracts literal evidence from supplied text.
 */
import { normalizeLesson, computeLanguageBreakdown } from '../models/schema.js';
import { COMPASS_STRATEGIES } from '../data/compassStrategies.js';
import { normalizeEvidenceText, validateCompassStrategies } from './compassStrategyMatcher.js';

function detectLanguage(text) {
  const source = String(text || '');
  const ar = (source.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) || []).length;
  const en = (source.match(/[A-Za-z]/g) || []).length;
  if (ar === 0 && en > 0) return 'en';
  if (en === 0) return 'ar';
  const ratio = ar / Math.max(1, ar + en);
  return ratio > 0.78 ? 'ar' : ratio < 0.22 ? 'en' : 'mixed';
}

function splitTranscript(source) {
  return String(source || '')
    .replace(/\r\n?/g, '\n')
    .split(/\n+|(?<=[.!؟?])\s+/u)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 80);
}

function findLiteralStrategyCandidates(transcript) {
  const blocks = String(transcript || '').split(/\r?\n+/).map((x) => x.trim()).filter(Boolean);
  const candidates = [];
  for (const strategy of COMPASS_STRATEGIES) {
    const cues = (strategy.cues || []).map(normalizeEvidenceText).filter((x) => x.length >= 3);
    if (cues.length < 2) continue;
    const required = cues.length >= 3 ? 2 : 2;
    const evidence = blocks.find((block) => {
      const normalized = normalizeEvidenceText(block);
      return cues.filter((cue) => normalized.includes(cue)).length >= required;
    });
    if (!evidence) continue;
    candidates.push({
      compassId: strategy.id,
      evidenceQuote: evidence,
      description: strategy.summary,
      confidence: 'low',
      timestamp: '',
    });
  }
  return candidates;
}

export function buildLocalTranscriptLesson({
  transcript,
  titleHint = '',
  subjectHint = '',
  sourceType = 'pastedText',
  sourceUrl = '',
  durationSeconds = 0,
  mediaFileName = null,
  mediaFileSize = null,
  mediaMimeType = null,
}) {
  const rawTranscript = String(transcript || '').trim();
  if (rawTranscript.length < 12) {
    const error = new Error('لا يوجد تفريغ كافٍ لتحليله. فعّل المعاينة النصية أثناء التسجيل أو الصق نص الحصة الفعلي أولًا.');
    error.code = 'missing_transcript';
    throw error;
  }

  const sentences = splitTranscript(rawTranscript);
  const detectedLanguage = detectLanguage(rawTranscript);
  const segments = sentences.map((sentence, index) => ({
    id: `local-seg-${index + 1}`,
    startTime: '',
    endTime: '',
    speaker: '',
    sectionTitle: `مقطع ${index + 1}`,
    detectedLanguage: detectLanguage(sentence),
    arabicText: sentence,
    originalText: sentence,
    hasOriginalDifference: false,
  }));
  const verifiedStrategies = validateCompassStrategies({
    strategies: findLiteralStrategyCandidates(rawTranscript),
    transcript: rawTranscript,
    durationSeconds,
  });
  const questions = sentences.filter((sentence) => /[؟?]\s*$/.test(sentence));
  const keyPoints = sentences.slice(0, 6);

  return normalizeLesson({
    title: String(titleHint || '').trim() || 'تحليل أولي للحصة',
    durationSeconds: Math.max(0, Math.round(Number(durationSeconds) || 0)),
    sourceType,
    sourceUrl,
    mediaMimeType,
    mediaFileName,
    mediaFileSize,
    detectedLanguage,
    languageBreakdown: computeLanguageBreakdown(segments),
    tags: ['تحليل أولي', 'بدون نموذج خارجي'],
    classification: {
      subject: String(subjectHint || '').trim() || 'غير محدد',
      grade: '',
      topic: String(titleHint || '').trim() || 'غير محدد',
      detectedLanguage,
      objectives: [],
      overallRating: null,
      evaluationSummary: 'هذا تحليل أولي محلي للتفريغ المتاح فقط. لم يُحتسب تقييم لجودة التدريس أو تحقق الأهداف؛ يلزم تحليل سياقي ومراجعة بشرية لذلك.',
      strengths: [],
      improvements: [],
    },
    summary: {
      executiveSummary: 'تم تنظيم النص المقدم واستخراج الأسئلة والعبارات الظاهرة فيه. لم تُضف معلومات من خارج التفريغ.',
      keyPoints,
      keyTerms: [],
      questionsAsked: questions,
      homeworkAndActions: [],
    },
    segments,
    strategies: verifiedStrategies,
    rawTranscript,
  });
}
