import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  EXTERNAL_ASSISTANTS,
  buildExternalAnalysisPrompt,
  normalizeExternalAnalysis,
} from '../../src/services/providerBridge.js';

function fixture() {
  return {
    title: 'درس الجهاز الهضمي',
    classification: {
      subject: 'الأحياء',
      grade: 'الصف الثامن',
      topic: 'الجهاز الهضمي',
      detectedLanguage: 'ar',
      objectives: [],
      overallRating: 4,
      evaluationSummary: 'أظهر التفريغ خطوات تعاون واضحة.',
      strengths: [],
      improvements: [],
    },
    summary: {
      executiveSummary: 'ملخص تجريبي',
      keyPoints: ['ناقش الطلاب الفكرة.'],
      keyTerms: [],
      questionsAsked: ['ما وظيفة المعدة؟'],
      homeworkAndActions: [],
    },
    segments: [{
      startTime: '00:12',
      endTime: '00:30',
      arabicText: 'ما وظيفة المعدة؟',
      originalText: 'ما وظيفة المعدة؟',
    }],
    strategies: [{
      compassId: 1,
      evidenceQuote: 'فكّر بمفردك في السؤال، ثم زاوج زميلك، وبعد ذلك شارك الفكرة مع الجميع.',
      timestamp: '00:12',
      confidence: 'high',
    }],
  };
}

describe('External assistant provider bridge', () => {
  it('offers the three free web-app handoff destinations', () => {
    assert.equal(EXTERNAL_ASSISTANTS.chatgpt.url, 'https://chatgpt.com/');
    assert.equal(EXTERNAL_ASSISTANTS.gemini.url, 'https://gemini.google.com/app');
    assert.equal(EXTERNAL_ASSISTANTS.claude.url, 'https://claude.ai/new');
  });

  it('builds one provider-neutral prompt with original transcript and fixed compass IDs', () => {
    const transcript = 'فكّر بمفردك في السؤال، ثم زاوج زميلك، وبعد ذلك شارك الفكرة مع الجميع.';
    const prompt = buildExternalAnalysisPrompt({
      transcript,
      titleHint: 'درس الجهاز الهضمي',
      subjectHint: 'الأحياء',
    });
    assert.ok(prompt.includes(transcript));
    assert.ok(prompt.includes('compassId'));
    assert.ok(prompt.includes('#001'));
    assert.ok(prompt.includes('JSON'));
  });

  it('canonicalizes names, rejects non-evidenced strategies and drops invented timestamps', () => {
    const transcript = 'فكّر بمفردك في السؤال، ثم زاوج زميلك، وبعد ذلك شارك الفكرة مع الجميع.';
    const result = normalizeExternalAnalysis({
      response: JSON.stringify(fixture()),
      transcript,
      provider: 'ChatGPT',
    });
    assert.equal(result.strategies.length, 1);
    assert.equal(result.strategies[0].compassId, 1);
    assert.equal(result.strategies[0].name, 'فكّر، زاوج، شارك');
    assert.equal(result.strategies[0].timestamp, '');
    assert.equal(result.segments[0].startTime, '');
  });

  it('does not keep a timestamp unless it appears in the supplied transcript', () => {
    const result = normalizeExternalAnalysis({
      response: fixture(),
      transcript: '[00:12] ما وظيفة المعدة؟',
      provider: 'Claude',
    });
    assert.equal(result.segments[0].startTime, '00:12');
    assert.equal(result.segments[0].endTime, '');
  });

  it('rejects assistant results when the original transcript is missing', () => {
    assert.throws(
      () => normalizeExternalAnalysis({ response: fixture(), transcript: '' }),
      /التفريغ الأصلي مطلوب/
    );
  });
});
