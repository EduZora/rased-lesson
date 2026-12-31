import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  validateCompassStrategies,
  normalizeEvidenceText,
  parseStrategyTimestamp,
} from '../../src/services/compassStrategyMatcher.js';
import { getCompassStrategyById } from '../../src/data/compassStrategies.js';

describe('Bousla compass strategy catalogue and evidence validation', () => {
  it('keeps the canonical catalogue IDs continuous from 1 to 122', async () => {
    const catalogModule = await import('../../src/data/compassStrategies.js');
    assert.equal(catalogModule.COMPASS_STRATEGIES.length, 122);
    assert.deepEqual(
      catalogModule.COMPASS_STRATEGIES.map((item) => item.id),
      Array.from({ length: 122 }, (_, index) => index + 1)
    );
    assert.equal(getCompassStrategyById(1).name, 'فكّر، زاوج، شارك');
    assert.equal(getCompassStrategyById(122).name, 'نص التغيير المفاهيمي التفنيدي');
    assert.equal(getCompassStrategyById(0), null);
    assert.equal(getCompassStrategyById(123), null);
  });

  it('accepts a numbered strategy only when its verbatim quote exists in the transcript', () => {
    const transcript = 'Think independently, pair with a classmate, then share your ideas with everyone.';
    const accepted = validateCompassStrategies({
      transcript,
      durationSeconds: 90,
      segments: [{
        startTime: '00:12',
        endTime: '00:25',
        originalText: transcript,
        arabicText: 'فكروا بمفردكم، ثم زاوجوا مع زميلكم، وبعدها شاركوا أفكاركم مع الجميع.',
      }],
      strategies: [{
        compassId: 1,
        name: 'اسم غير موثوق من النموذج',
        category: 'تصنيف غير موثوق',
        description: 'وصف من النموذج',
        evidenceQuote: transcript,
        timestamp: '00:00',
        confidence: 'high',
      }],
    });

    assert.equal(accepted.length, 1);
    assert.equal(accepted[0].compassId, 1);
    assert.equal(accepted[0].name, 'فكّر، زاوج، شارك');
    assert.equal(accepted[0].category, 'التفكير والتحليل');
    assert.equal(accepted[0].timestamp, '00:12', 'Use the evidence segment timestamp, not a guessed timestamp.');
  });

  it('rejects unknown IDs, absent quotes, and quotes too short to verify', () => {
    const accepted = validateCompassStrategies({
      transcript: 'The teacher explains the water cycle.',
      strategies: [
        { compassId: 999, evidenceQuote: 'The teacher explains the water cycle.' },
        { compassId: 1, evidenceQuote: 'Students discussed this strategy with their partner.' },
        { compassId: 1, evidenceQuote: 'yes' },
      ],
    });
    assert.deepEqual(accepted, []);
  });

  it('does not invent a timestamp when neither evidence segment nor model time is valid', () => {
    const accepted = validateCompassStrategies({
      transcript: 'Think independently, pair with a classmate, then share your ideas with everyone.',
      strategies: [{
        compassId: 1,
        evidenceQuote: 'Think independently, pair with a classmate, then share your ideas with everyone.',
        timestamp: 'not-a-time',
        confidence: 'medium',
      }],
    });
    assert.equal(accepted.length, 1);
    assert.equal(accepted[0].timestamp, '');
  });

  it('normalizes Arabic diacritics and punctuation for evidence comparison', () => {
    assert.equal(
      normalizeEvidenceText('فَكِّرُوا، زَاوِجُوا، وَشَارِكُوا!'),
      normalizeEvidenceText('فكروا زاوجوا وشاركوا')
    );
    assert.equal(parseStrategyTimestamp('01:02:03'), 3723);
    assert.equal(parseStrategyTimestamp('00:70'), null);
  });
});
