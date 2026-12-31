import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { parseYouTubeUrl } from '../../src/services/youtube.js';

describe('YouTube URL parser', () => {
  it('accepts common YouTube URL formats', () => {
    const id = 'abcdefghijk';
    for (const url of [
      `https://www.youtube.com/watch?v=${id}`,
      `https://youtu.be/${id}?feature=shared`,
      `https://www.youtube.com/shorts/${id}`,
      `https://youtube.com/live/${id}`,
      `https://www.youtube.com/embed/${id}`,
    ]) {
      const result = parseYouTubeUrl(url);
      assert.equal(result.videoId, id);
      assert.equal(result.canonicalUrl, `https://www.youtube.com/watch?v=${id}`);
      assert.equal(result.embedUrl, `https://www.youtube-nocookie.com/embed/${id}`);
    }
  });

  it('rejects invalid IDs, non-YouTube hosts and non-URLs', () => {
    assert.equal(parseYouTubeUrl('not a url'), null);
    assert.equal(parseYouTubeUrl('https://example.com/watch?v=abcdefghijk'), null);
    assert.equal(parseYouTubeUrl('https://youtube.com/watch?v=short'), null);
    assert.equal(parseYouTubeUrl('https://youtube.com/watch'), null);
  });
});
