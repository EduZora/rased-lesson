import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { buildLocalTranscriptLesson } from '../../src/services/localAnalysis.js';

describe('No-key local lesson analysis', () => {
  it('uses only the supplied transcript and never invents timing or a rating', () => {
    const transcript = 'شرح المعلم انتقال الماء عبر الغشاء. ما وظيفة الغشاء؟ ناقشوا الإجابة مع زملائكم.';
    const lesson = buildLocalTranscriptLesson({
      transcript,
      titleHint: 'النفاذية الاختيارية',
      subjectHint: 'الأحياء',
      durationSeconds: 420,
    });

    assert.equal(lesson.rawTranscript, transcript);
    assert.equal(lesson.title, 'النفاذية الاختيارية');
    assert.equal(lesson.classification.subject, 'الأحياء');
    assert.equal(lesson.classification.overallRating, null);
    assert.deepEqual(lesson.summary.questionsAsked, ['ما وظيفة الغشاء؟']);
    assert.equal(lesson.segments.map((item) => item.originalText).join(' '), 'شرح المعلم انتقال الماء عبر الغشاء. ما وظيفة الغشاء؟ ناقشوا الإجابة مع زملائكم.');
    assert.ok(lesson.segments.every((item) => item.startTime === '' && item.endTime === ''));
    assert.deepEqual(lesson.strategies, [], 'A generic mention of discussion is not enough to claim a named strategy.');
    assert.deepEqual(lesson.summary.keyTerms, []);
    assert.deepEqual(lesson.summary.homeworkAndActions, []);
  });

  it('reports a compass strategy only when at least two of its distinctive cues appear literally', () => {
    const transcript = 'فكّر بمفردك في السؤال، ثم زاوج زميلك، وبعد ذلك شارك الفكرة مع الجميع.';
    const lesson = buildLocalTranscriptLesson({ transcript });

    assert.equal(lesson.strategies.length, 1);
    assert.equal(lesson.strategies[0].compassId, 1);
    assert.equal(lesson.strategies[0].name, 'فكّر، زاوج، شارك');
    assert.equal(lesson.strategies[0].evidenceQuote, transcript);
    assert.equal(lesson.strategies[0].timestamp, '');
  });

  it('refuses to create a report from an empty or inadequate transcript', () => {
    assert.throws(
      () => buildLocalTranscriptLesson({ transcript: 'نعم' }),
      (error) => error.code === 'missing_transcript'
    );
  });
});
