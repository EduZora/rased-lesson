import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  V1_BASE,
  V1BETA_BASE,
  UPLOAD_BASE,
  TRANSCRIBE_MODEL,
  ANALYSIS_MODEL,
  GeminiApiError,
  extractModelText,
  extractLastModelText,
  extractAnnotatedTranscript,
  stripCodeFences,
  testApiKey,
  uploadFile,
  deleteRemoteFile,
  analyzeMedia,
  transcribeMedia,
  analyzeTranscriptText,
} from '../../src/services/geminiClient.js';

const MOCK_KEY = 'unit-mock-key-value';

function buildAnalysisObject(overrides = {}) {
  return {
    title: 'درس التمثيل الضوئي التجريبي',
    classification: {
      subject: 'العلوم',
      grade: 'الصف الثامن',
      topic: 'التمثيل الضوئي',
      detectedLanguage: 'mixed',
      objectives: ['توضيح دور البلاستيدات الخضراء'],
      overallRating: 4.5,
      evaluationSummary: 'حصة متفاعلة ومنظمة.',
      strengths: ['استخدام الخرائط المفاهيمية'],
      improvements: ['زيادة وقت المناقشة'],
    },
    summary: {
      executiveSummary: 'شرح آلية التمثيل الضوئي.',
      keyPoints: ['امتصاص الضوء'],
      keyTerms: [
        {
          term: 'Photosynthesis',
          arabicMeaning: 'التمثيل الضوئي',
          definition: 'تحويل الطاقة الضوئية إلى كيميائية.',
        },
      ],
      questionsAsked: ['ما دور الثغور؟'],
      homeworkAndActions: ['رسم خريطة مفاهيم'],
    },
    segments: [
      {
        id: 'seg-1',
        startTime: '00:00',
        endTime: '02:00',
        speaker: 'المعلمة',
        sectionTitle: 'المقدمة',
        detectedLanguage: 'mixed',
        arabicText: 'اليوم نشرح التمثيل الضوئي.',
        originalText: 'Think independently, pair with a classmate, then share your ideas with everyone.',
      },
    ],
    strategies: [
      {
        compassId: 1,
        name: 'فكّر، زاوج، شارك',
        category: 'التفكير والتحليل',
        description: 'مناقشة ثنائية قبل المشاركة.',
        evidenceQuote: 'Think independently, pair with a classmate, then share your ideas with everyone.',
        timestamp: '00:00',
        confidence: 'high',
      },
    ],
    ...overrides,
  };
}

function wrapSteps(text, { status = 'completed', id = 'int-1' } = {}) {
  return {
    id,
    status,
    steps: [
      { type: 'user_input', content: [{ type: 'text', text: 'IGNORED_USER_TEXT' }] },
      {
        type: 'model_output',
        content: [
          { type: 'thought', text: 'IGNORED_THOUGHT' },
          { type: 'text', text },
        ],
      },
    ],
  };
}

function jsonRes(body, status = 200, headers = {}) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

function assertCleanRequestHeadersAndPayload(url, init) {
  const headers = new Headers(init?.headers || {});
  assert.equal(
    headers.has('api-revision'),
    false,
    `FORBIDDEN header Api-Revision sent to ${url}`
  );
  assert.equal(
    headers.has('content-length'),
    false,
    `FORBIDDEN header Content-Length sent to ${url}`
  );

  if (typeof init?.body === 'string') {
    for (const forbidden of [
      'gemini-2.5',
      'gemini-2.0',
      'gemini-1.5',
      'response_mime_type',
      '"temperature"',
      '"top_p"',
      '"top_k"',
      '"thinking_budget"',
    ]) {
      assert.equal(
        init.body.includes(forbidden),
        false,
        `FORBIDDEN deprecated model/param "${forbidden}" found in request to ${url}`
      );
    }
  }
}

describe('Text extraction & code fence stripping', () => {
  it('extractModelText concatenates only model_output text items', () => {
    const json = {
      steps: [
        { type: 'user_input', content: [{ type: 'text', text: 'skip' }] },
        {
          type: 'model_output',
          content: [
            { type: 'thought', text: 'skip thought' },
            { type: 'text', text: 'الجزء الأول ' },
          ],
        },
        {
          type: 'model_output',
          content: [{ type: 'text', text: 'والثاني' }],
        },
      ],
    };
    assert.equal(extractModelText(json), 'الجزء الأول والثاني');
    assert.equal(extractLastModelText(json), 'والثاني');
  });

  it('stripCodeFences removes ```json wrappers cleanly including leading/trailing Arabic prose', () => {
    assert.equal(stripCodeFences('```json\n{"a":1}\n```'), '{"a":1}');
    assert.equal(stripCodeFences('```\n{"b":2}\n```'), '{"b":2}');
    assert.equal(stripCodeFences('  {"c":3}  '), '{"c":3}');
    assert.deepEqual(
      JSON.parse(stripCodeFences('إليك التحليل الكامل للحصة:\n```json\n{"title":"درس تجريبي"}\n```\nشكراً لك')),
      { title: 'درس تجريبي' }
    );
    assert.deepEqual(
      JSON.parse(stripCodeFences('```json\n{"a":1}\n```\nشكراً لك')),
      { a: 1 }
    );
  });
});

describe('testApiKey', () => {
  it('returns clean failure on empty key without calling fetch', async () => {
    let called = false;
    const res = await testApiKey('   ', {
      fetchImpl: async () => {
        called = true;
        return jsonRes({});
      },
    });
    assert.equal(res.ok, false);
    assert.equal(called, false);
  });

  it('succeeds on 200 and returns clear Arabic error on 401', async () => {
    const okRes = await testApiKey(MOCK_KEY, {
      fetchImpl: async (url, init) => {
        assertCleanRequestHeadersAndPayload(url, init);
        assert.equal(url, `${V1BETA_BASE}/files?pageSize=1`);
        return jsonRes({ files: [] }, 200);
      },
    });
    assert.equal(okRes.ok, true);
    assert.ok(okRes.latencyMs >= 0);

    const errRes = await testApiKey(MOCK_KEY, {
      fetchImpl: async (url, init) => {
        assertCleanRequestHeadersAndPayload(url, init);
        return jsonRes({ error: { code: 'UNAUTHENTICATED', message: 'bad key' } }, 401);
      },
    });
    assert.equal(errRes.ok, false);
    assert.equal(errRes.statusCode, 401);
    assert.ok(errRes.message.includes('AI Studio'));

    const forbiddenRes = await testApiKey(MOCK_KEY, {
      fetchImpl: async (url, init) => {
        assertCleanRequestHeadersAndPayload(url, init);
        return jsonRes({ error: { code: 'PERMISSION_DENIED', message: 'API key is not permitted.' } }, 403);
      },
    });
    assert.equal(forbiddenRes.ok, false);
    assert.equal(forbiddenRes.statusCode, 403);
    assert.ok(forbiddenRes.message.length > 0);
  });
});

describe('uploadFile (resumable + multipart CORS fallback)', () => {
  it('uses resumable upload when x-goog-upload-url is exposed and polls PROCESSING -> ACTIVE', async () => {
    const calls = [];
    let pollCount = 0;

    const info = await uploadFile({
      apiKey: MOCK_KEY,
      blob: new Blob(['audio-bytes'], { type: 'audio/webm;codecs=opus' }),
      fileName: 'rec.webm',
      mimeType: 'audio/webm;codecs=opus',
      pollIntervalMs: 1,
      retryBaseDelayMs: 1,
      fetchImpl: async (url, init) => {
        assertCleanRequestHeadersAndPayload(url, init);
        calls.push({ url, method: init.method, headers: new Headers(init.headers) });
        if (url === UPLOAD_BASE && init.method === 'POST') {
          return jsonRes({}, 200, {
            'x-goog-upload-url': 'https://example.invalid/upload-session-1',
          });
        }
        if (url === 'https://example.invalid/upload-session-1') {
          return jsonRes({
            file: {
              name: 'files/abc123',
              uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc123',
              mimeType: 'audio/webm',
              state: 'PROCESSING',
            },
          });
        }
        if (url === `${V1BETA_BASE}/files/abc123`) {
          pollCount += 1;
          return jsonRes({
            name: 'files/abc123',
            uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc123',
            mimeType: 'audio/webm',
            state: pollCount >= 2 ? 'ACTIVE' : 'PROCESSING',
          });
        }
        throw new Error(`Unexpected call: ${url}`);
      },
    });

    assert.equal(info.state, 'ACTIVE');
    assert.equal(info.mimeType, 'audio/webm');
    assert.equal(pollCount, 2);
    assert.equal(calls.length, 4);
  });

  it('automatically falls back to uploadType=multipart when x-goog-upload-url header is absent', async () => {
    const urls = [];
    const info = await uploadFile({
      apiKey: MOCK_KEY,
      blob: new Blob(['bytes'], { type: 'audio/mp3' }),
      fileName: 'lesson.mp3',
      mimeType: 'audio/mp3',
      pollIntervalMs: 1,
      retryBaseDelayMs: 1,
      fetchImpl: async (url, init) => {
        assertCleanRequestHeadersAndPayload(url, init);
        urls.push(url);
        if (url === UPLOAD_BASE) {
          // Simulate browser CORS hiding x-goog-upload-url
          return jsonRes({}, 200, {});
        }
        if (url === `${UPLOAD_BASE}?uploadType=multipart`) {
          const ct = new Headers(init.headers).get('content-type') || '';
          assert.ok(ct.startsWith('multipart/related; boundary='));
          return jsonRes({
            file: {
              name: 'files/mp1',
              uri: 'https://generativelanguage.googleapis.com/v1beta/files/mp1',
              mimeType: 'audio/mp3',
              state: 'ACTIVE',
            },
          });
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    });

    assert.deepEqual(urls, [UPLOAD_BASE, `${UPLOAD_BASE}?uploadType=multipart`]);
    assert.equal(info.name, 'files/mp1');
  });

  it('throws GeminiApiError when uploaded file enters FAILED state', async () => {
    await assert.rejects(
      () =>
        uploadFile({
          apiKey: MOCK_KEY,
          blob: new Blob(['bad'], { type: 'audio/mp3' }),
          fileName: 'bad.mp3',
          mimeType: 'audio/mp3',
          pollIntervalMs: 1,
          retryBaseDelayMs: 1,
          fetchImpl: async (url, init) => {
            assertCleanRequestHeadersAndPayload(url, init);
            if (url === UPLOAD_BASE) return jsonRes({}, 200);
            if (url === `${UPLOAD_BASE}?uploadType=multipart`) {
              return jsonRes({
                file: { name: 'files/f1', uri: 'u1', mimeType: 'audio/mp3', state: 'PROCESSING' },
              });
            }
            return jsonRes({ name: 'files/f1', uri: 'u1', state: 'FAILED' });
          },
        }),
      (err) => err instanceof GeminiApiError && err.code === 'file_processing_failed'
    );
  });
});

describe('analyzeMedia pipelines', () => {
  it('runs audio 2-stage pipeline (transcribe-1 v1beta -> helium v1), injects vocab, cleans MIME, and deletes file', async () => {
    const requests = [];
    const lesson = await analyzeMedia({
      apiKey: MOCK_KEY,
      blob: new Blob(['abc'], { type: 'audio/webm;codecs=opus' }),
      fileName: 'class.webm',
      mimeType: 'audio/webm;codecs=opus',
      durationSeconds: 600,
      mode: 'verbatim',
      translateToArabic: true,
      customVocabulary: ['Chloroplast', 'ATP'],
      titleHint: 'عنوان مخصص',
      subjectHint: 'الأحياء',
      sourceType: 'recording',
      pollIntervalMs: 1,
      interactionPollIntervalMs: 1,
      retryBaseDelayMs: 1,
      fetchImpl: async (url, init) => {
        assertCleanRequestHeadersAndPayload(url, init);
        requests.push({ url, method: init.method, body: init.body });

        if (url === UPLOAD_BASE) {
          return jsonRes({}, 200, { 'x-goog-upload-url': 'https://example.invalid/up' });
        }
        if (url === 'https://example.invalid/up') {
          return jsonRes({
            file: { name: 'files/aud1', uri: 'files-uri/aud1', mimeType: 'audio/webm', state: 'ACTIVE' },
          });
        }
        if (url === `${V1BETA_BASE}/interactions`) {
          const parsed = JSON.parse(init.body);
          assert.equal(parsed.model, TRANSCRIBE_MODEL);
          assert.equal(parsed.store, false);
          assert.equal(parsed.input[0].mime_type, 'audio/webm');
          assert.equal(parsed.generation_config.transcription_config.mode.type, 'verbatim');
          assert.equal(parsed.generation_config.transcription_config.mode.diarization_mode, 'speaker');
          assert.deepEqual(parsed.generation_config.transcription_config.custom_vocabulary, [
            'Chloroplast',
            'ATP',
          ]);
          return jsonRes(wrapSteps('Think independently, pair with a classmate, then share your ideas with everyone.'));
        }
        if (url === `${V1_BASE}/interactions`) {
          const parsed = JSON.parse(init.body);
          assert.equal(parsed.model, ANALYSIS_MODEL);
          assert.equal(parsed.store, false);
          assert.equal('background' in parsed, false);
          assert.ok(parsed.input[0].text.includes('Chloroplast'));
          assert.ok(parsed.input[0].text.includes('عنوان مخصص'));
          assert.ok(parsed.input[0].text.includes('الأحياء'));
          return jsonRes(wrapSteps('```json\n' + JSON.stringify(buildAnalysisObject()) + '\n```'));
        }
        if (url === `${V1BETA_BASE}/files/aud1` && init.method === 'DELETE') {
          return jsonRes({}, 200);
        }
        throw new Error(`Unexpected: ${init.method} ${url}`);
      },
    });

    assert.equal(lesson.sourceType, 'recording');
    assert.equal(lesson.title, 'عنوان مخصص');
    assert.equal(lesson.mediaMimeType, 'audio/webm');
    assert.ok(
      requests.some((r) => r.method === 'DELETE' && r.url === `${V1BETA_BASE}/files/aud1`),
      'Must DELETE uploaded file in finally'
    );
  });

  it('omits diarization_mode when verbatim audio duration > 900s AND still deletes remote file when Stage 2 fails', async () => {
    let deleted = false;
    await assert.rejects(
      () =>
        analyzeMedia({
          apiKey: MOCK_KEY,
          blob: new Blob(['abc'], { type: 'audio/mp3' }),
          fileName: 'long.mp3',
          mimeType: 'audio/mp3',
          durationSeconds: 1200, // > 900s
          mode: 'verbatim',
          pollIntervalMs: 1,
          interactionPollIntervalMs: 1,
          retryBaseDelayMs: 1,
          fetchImpl: async (url, init) => {
            assertCleanRequestHeadersAndPayload(url, init);
            if (url === UPLOAD_BASE) return jsonRes({}, 200);
            if (url === `${UPLOAD_BASE}?uploadType=multipart`) {
              return jsonRes({
                file: { name: 'files/long1', uri: 'uri/long1', mimeType: 'audio/mp3', state: 'ACTIVE' },
              });
            }
            if (url === `${V1BETA_BASE}/interactions`) {
              const parsed = JSON.parse(init.body);
              assert.equal(
                'diarization_mode' in parsed.generation_config.transcription_config.mode,
                false
              );
              return jsonRes(wrapSteps('نص مفرّغ طويل'));
            }
            if (url === `${V1_BASE}/interactions`) {
              return jsonRes({ error: { code: 'UNAUTHORIZED', message: 'fail' } }, 401);
            }
            if (url === `${V1BETA_BASE}/files/long1` && init.method === 'DELETE') {
              deleted = true;
              return jsonRes({}, 200);
            }
            throw new Error(`Unexpected: ${init.method} ${url}`);
          },
        }),
      (err) => err instanceof GeminiApiError && err.statusCode === 401
    );
    assert.equal(deleted, true, 'Remote file must be cleaned up even when Stage 2 throws');
  });

  it('routes video directly to gemini-helium on v1beta with processing:auto (skips transcribe-1)', async () => {
    let sawTranscribe = false;
    let sawVideoAuto = false;
    let deleted = false;

    const lesson = await analyzeMedia({
      apiKey: MOCK_KEY,
      blob: new Blob(['vid'], { type: 'video/mp4' }),
      fileName: 'lesson.mp4',
      mimeType: 'video/mp4',
      durationSeconds: 300,
      pollIntervalMs: 1,
      interactionPollIntervalMs: 1,
      retryBaseDelayMs: 1,
      fetchImpl: async (url, init) => {
        assertCleanRequestHeadersAndPayload(url, init);
        if (url === UPLOAD_BASE) return jsonRes({}, 200);
        if (url === `${UPLOAD_BASE}?uploadType=multipart`) {
          return jsonRes({
            file: { name: 'files/v1', uri: 'uri/v1', mimeType: 'video/mp4', state: 'ACTIVE' },
          });
        }
        if (url === `${V1BETA_BASE}/interactions`) {
          const parsed = JSON.parse(init.body);
          if (parsed.model === TRANSCRIBE_MODEL) sawTranscribe = true;
          if (parsed.model === ANALYSIS_MODEL && parsed.input[0].processing === 'auto') {
            sawVideoAuto = true;
          }
          assert.equal(parsed.store, false);
          return jsonRes(wrapSteps(JSON.stringify(buildAnalysisObject())));
        }
        if (url === `${V1BETA_BASE}/files/v1` && init.method === 'DELETE') {
          deleted = true;
          return jsonRes({}, 200);
        }
        throw new Error(`Unexpected: ${url}`);
      },
    });

    assert.equal(sawTranscribe, false);
    assert.equal(sawVideoAuto, true);
    assert.equal(deleted, true);
    assert.equal(lesson.sourceType, 'videoFile');
  });
});

describe('Reviewable audio transcription', () => {
  it('returns a transcript for review without running the analysis model and deletes the remote upload', async () => {
    const requests = [];
    const result = await transcribeMedia({
      apiKey: MOCK_KEY,
      blob: new Blob(['audio-bytes'], { type: 'audio/webm' }),
      fileName: 'review-first.webm',
      mimeType: 'audio/webm',
      durationSeconds: 300,
      mode: 'verbatim',
      pollIntervalMs: 1,
      interactionPollIntervalMs: 1,
      retryBaseDelayMs: 1,
      fetchImpl: async (url, init) => {
        assertCleanRequestHeadersAndPayload(url, init);
        requests.push({ url, method: init.method, body: init.body });
        if (url === UPLOAD_BASE) {
          return jsonRes({}, 200, { 'x-goog-upload-url': 'https://example.invalid/transcribe' });
        }
        if (url === 'https://example.invalid/transcribe') {
          return jsonRes({
            file: { name: 'files/review1', uri: 'uri/review1', mimeType: 'audio/webm', state: 'ACTIVE' },
          });
        }
        if (url === `${V1BETA_BASE}/interactions`) {
          const body = JSON.parse(init.body);
          assert.equal(body.model, TRANSCRIBE_MODEL);
          assert.equal(body.generation_config.transcription_config.mode.type, 'verbatim');
          assert.equal(body.generation_config.transcription_config.mode.diarization_mode, 'speaker');
          return jsonRes(wrapSteps('النص الفعلي من التسجيل قابل للمراجعة.'));
        }
        if (url === `${V1BETA_BASE}/files/review1` && init.method === 'DELETE') {
          return jsonRes({}, 200);
        }
        throw new Error(`Unexpected: ${init.method} ${url}`);
      },
    });

    assert.equal(result.rawTranscript, 'النص الفعلي من التسجيل قابل للمراجعة.');
    assert.equal(result.annotatedTranscript, result.rawTranscript);
    assert.equal(result.fileName, 'review-first.webm');
    assert.equal(
      requests.some((request) => request.method === 'POST' && request.url === `${V1_BASE}/interactions`),
      false,
      'Transcription step must not run lesson analysis.'
    );
    assert.ok(requests.some((request) => request.method === 'DELETE' && request.url === `${V1BETA_BASE}/files/review1`));
  });
});

describe('Background polling base matching, store:false omission, retries & abort', () => {
  it('polls v1 background interactions on v1 (NOT v1beta) and omits store:false when background:true', async () => {
    const polledUrls = [];
    const lesson = await analyzeTranscriptText({
      apiKey: MOCK_KEY,
      text: 'Long lecture transcript text',
      durationSeconds: 8000, // > 7200s triggers background: true on v1
      pollIntervalMs: 1,
      retryBaseDelayMs: 1,
      fetchImpl: async (url, init) => {
        assertCleanRequestHeadersAndPayload(url, init);
        if (url === `${V1_BASE}/interactions` && init.method === 'POST') {
          const parsed = JSON.parse(init.body);
          assert.equal(parsed.background, true);
          assert.equal('store' in parsed, false, 'store MUST be omitted when background:true');
          return jsonRes({ id: 'bg-v1-42', status: 'in_progress' });
        }
        if (init.method === 'GET') {
          polledUrls.push(url);
          return jsonRes(wrapSteps(JSON.stringify(buildAnalysisObject())));
        }
        throw new Error(`Unexpected: ${init.method} ${url}`);
      },
    });

    assert.deepEqual(polledUrls, [`${V1_BASE}/interactions/bg-v1-42`]);
    assert.equal(lesson.sourceType, 'pastedText');
    assert.equal(lesson.segments.length, 1);
    assert.equal(lesson.segments[0].originalText, 'Long lecture transcript text');
    assert.equal(lesson.segments[0].startTime, '');
    assert.equal(lesson.segments[0].endTime, '');
  });

  it('passes original timestamp annotations separately while analyzing the reviewed transcript text', async () => {
    const timestampSource = '[00:10 - 00:18] ما وظيفة الغشاء؟';
    const reviewedText = 'ما وظيفة الغشاء؟';
    const lesson = await analyzeTranscriptText({
      apiKey: MOCK_KEY,
      text: reviewedText,
      timestampSource,
      fetchImpl: async (url, init) => {
        assertCleanRequestHeadersAndPayload(url, init);
        if (url === `${V1_BASE}/interactions`) {
          const body = JSON.parse(init.body);
          assert.ok(body.input[0].text.includes(timestampSource));
          assert.ok(body.input[0].text.includes(reviewedText));
          assert.ok(body.input[0].text.includes('النص المعتمد بعد مراجعة المستخدم'));
          return jsonRes(wrapSteps(JSON.stringify(buildAnalysisObject({
            segments: [{
              id: 'reviewed-seg',
              startTime: '99:99',
              endTime: '99:99',
              arabicText: reviewedText,
              originalText: reviewedText,
            }],
            strategies: [],
          }))));
        }
        throw new Error(`Unexpected: ${url}`);
      },
    });
    assert.equal(lesson.rawTranscript, reviewedText);
    assert.equal(lesson.segments.length, 1);
    assert.equal(lesson.segments[0].originalText, reviewedText);
    assert.equal(lesson.segments[0].startTime, '00:10');
    assert.equal(lesson.segments[0].endTime, '00:18');
  });

  it('retries 503 and 429 rate_limit, does NOT retry 429 quota_exceeded or 401, handles HTTP 200 failed', async () => {
    // 503 -> 429 rate_limit -> 200
    let attempts = 0;
    const lesson = await analyzeTranscriptText({
      apiKey: MOCK_KEY,
      text: 'retry me',
      retryBaseDelayMs: 1,
      fetchImpl: async (url, init) => {
        assertCleanRequestHeadersAndPayload(url, init);
        attempts += 1;
        if (attempts === 1) return jsonRes({ error: { message: 'busy' } }, 503);
        if (attempts === 2) {
          return jsonRes({ error: { code: 'rate_limit', message: 'slow down' } }, 429);
        }
        return jsonRes(wrapSteps(JSON.stringify(buildAnalysisObject())));
      },
    });
    assert.equal(attempts, 3);
    assert.equal(lesson.sourceType, 'pastedText');

    // 429 quota_exceeded must NOT retry
    let quotaCalls = 0;
    await assert.rejects(
      () =>
        analyzeTranscriptText({
          apiKey: MOCK_KEY,
          text: 'quota test',
          retryBaseDelayMs: 1,
          fetchImpl: async () => {
            quotaCalls += 1;
            return jsonRes({ error: { code: 'quota_exceeded', message: 'daily limit' } }, 429);
          },
        }),
      (err) => err instanceof GeminiApiError && err.code === 'quota_exceeded' && !err.retryable
    );
    assert.equal(quotaCalls, 1);

    // 401 must NOT retry
    let authCalls = 0;
    await assert.rejects(
      () =>
        analyzeTranscriptText({
          apiKey: MOCK_KEY,
          text: 'auth test',
          retryBaseDelayMs: 1,
          fetchImpl: async () => {
            authCalls += 1;
            return jsonRes({ error: { code: 'UNAUTHENTICATED' } }, 401);
          },
        }),
      (err) => err instanceof GeminiApiError && err.statusCode === 401 && !err.retryable
    );
    assert.equal(authCalls, 1);

    // HTTP 200 status: 'failed' throws GeminiApiError
    await assert.rejects(
      () =>
        analyzeTranscriptText({
          apiKey: MOCK_KEY,
          text: 'failed status',
          retryBaseDelayMs: 1,
          fetchImpl: async () =>
            jsonRes({
              status: 'failed',
              errors: [{ code: 'safety_block', message: 'blocked content' }],
            }),
        }),
      (err) => err instanceof GeminiApiError && err.code === 'safety_block'
    );
  });

  it('aborts cleanly via AbortSignal during polling', async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 15);

    await assert.rejects(
      () =>
        analyzeTranscriptText({
          apiKey: MOCK_KEY,
          text: 'abort me',
          durationSeconds: 9000,
          signal: controller.signal,
          pollIntervalMs: 200,
          retryBaseDelayMs: 1,
          fetchImpl: async (url, init) => {
            if (init.method === 'POST') {
              return jsonRes({ id: 'bg-abort', status: 'in_progress' });
            }
            return jsonRes({ id: 'bg-abort', status: 'in_progress' });
          },
        }),
      (err) => err instanceof GeminiApiError && err.code === 'aborted'
    );
  });
});

describe('uploadFile remote cleanup & path traversal hardening', () => {
  it('calls DELETE /v1beta/files/<name> on immediate FAILED, PROCESSING->FAILED, timeout, and mid-poll abort', async () => {
    // 1. Immediate FAILED
    const immediateDeletes = [];
    let uploadedHookInfo = null;
    await assert.rejects(
      () =>
        uploadFile({
          apiKey: MOCK_KEY,
          blob: new Blob(['x'], { type: 'audio/mp3' }),
          fileName: 'imm.mp3',
          mimeType: 'audio/mp3',
          onUploaded: (info) => {
            uploadedHookInfo = info;
          },
          pollIntervalMs: 1,
          retryBaseDelayMs: 1,
          fetchImpl: async (url, init) => {
            assertCleanRequestHeadersAndPayload(url, init);
            if (url === UPLOAD_BASE) return jsonRes({}, 200);
            if (url === `${UPLOAD_BASE}?uploadType=multipart`) {
              return jsonRes({
                file: { name: 'files/imm1', uri: 'u/imm1', mimeType: 'audio/mp3', state: 'FAILED' },
              });
            }
            if (init.method === 'DELETE') {
              immediateDeletes.push(url);
              return jsonRes({}, 200);
            }
            throw new Error(`Unexpected: ${init.method} ${url}`);
          },
        }),
      (err) => err instanceof GeminiApiError && err.code === 'file_processing_failed'
    );
    assert.equal(uploadedHookInfo?.name, 'files/imm1');
    assert.deepEqual(immediateDeletes, [`${V1BETA_BASE}/files/imm1`]);

    // 2. PROCESSING -> FAILED
    const failDeletes = [];
    await assert.rejects(
      () =>
        uploadFile({
          apiKey: MOCK_KEY,
          blob: new Blob(['x'], { type: 'audio/mp3' }),
          fileName: 'pf.mp3',
          mimeType: 'audio/mp3',
          pollIntervalMs: 1,
          retryBaseDelayMs: 1,
          fetchImpl: async (url, init) => {
            assertCleanRequestHeadersAndPayload(url, init);
            if (url === UPLOAD_BASE) return jsonRes({}, 200);
            if (url === `${UPLOAD_BASE}?uploadType=multipart`) {
              return jsonRes({
                file: { name: 'files/pf1', uri: 'u/pf1', mimeType: 'audio/mp3', state: 'PROCESSING' },
              });
            }
            if (init.method === 'GET') {
              return jsonRes({ name: 'files/pf1', uri: 'u/pf1', state: 'FAILED' });
            }
            if (init.method === 'DELETE') {
              failDeletes.push(url);
              return jsonRes({}, 200);
            }
            throw new Error(`Unexpected: ${init.method} ${url}`);
          },
        }),
      (err) => err instanceof GeminiApiError && err.code === 'file_processing_failed'
    );
    assert.deepEqual(failDeletes, [`${V1BETA_BASE}/files/pf1`]);

    // 3. Timeout (maxPollAttempts exceeded)
    const timeoutDeletes = [];
    await assert.rejects(
      () =>
        uploadFile({
          apiKey: MOCK_KEY,
          blob: new Blob(['x'], { type: 'audio/mp3' }),
          fileName: 'to.mp3',
          mimeType: 'audio/mp3',
          pollIntervalMs: 1,
          maxPollAttempts: 2,
          retryBaseDelayMs: 1,
          fetchImpl: async (url, init) => {
            assertCleanRequestHeadersAndPayload(url, init);
            if (url === UPLOAD_BASE) return jsonRes({}, 200);
            if (url === `${UPLOAD_BASE}?uploadType=multipart`) {
              return jsonRes({
                file: { name: 'files/to1', uri: 'u/to1', mimeType: 'audio/mp3', state: 'PROCESSING' },
              });
            }
            if (init.method === 'GET') {
              return jsonRes({ name: 'files/to1', uri: 'u/to1', state: 'PROCESSING' });
            }
            if (init.method === 'DELETE') {
              timeoutDeletes.push(url);
              return jsonRes({}, 200);
            }
            throw new Error(`Unexpected: ${init.method} ${url}`);
          },
        }),
      (err) => err instanceof GeminiApiError && err.code === 'file_processing_timeout'
    );
    assert.deepEqual(timeoutDeletes, [`${V1BETA_BASE}/files/to1`]);

    // 4. Mid-poll AbortController abort
    const abortDeletes = [];
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 15);
    await assert.rejects(
      () =>
        uploadFile({
          apiKey: MOCK_KEY,
          blob: new Blob(['x'], { type: 'audio/mp3' }),
          fileName: 'ab.mp3',
          mimeType: 'audio/mp3',
          signal: controller.signal,
          pollIntervalMs: 200,
          maxPollAttempts: 5,
          retryBaseDelayMs: 1,
          fetchImpl: async (url, init) => {
            assertCleanRequestHeadersAndPayload(url, init);
            if (url === UPLOAD_BASE) return jsonRes({}, 200);
            if (url === `${UPLOAD_BASE}?uploadType=multipart`) {
              return jsonRes({
                file: { name: 'files/ab1', uri: 'u/ab1', mimeType: 'audio/mp3', state: 'PROCESSING' },
              });
            }
            if (init.method === 'DELETE') {
              abortDeletes.push(url);
              return jsonRes({}, 200);
            }
            throw new Error(`Unexpected: ${init.method} ${url}`);
          },
        }),
      (err) => err instanceof GeminiApiError && err.code === 'aborted'
    );
    assert.deepEqual(abortDeletes, [`${V1BETA_BASE}/files/ab1`]);
  });

  it('rejects path traversal in fileName and interactionId before calling fetch', async () => {
    let deleteFetchCalled = false;
    await assert.rejects(
      () =>
        deleteRemoteFile({
          apiKey: MOCK_KEY,
          fileName: '../../other/resource',
          fetchImpl: async () => {
            deleteFetchCalled = true;
            return jsonRes({}, 200);
          },
        }),
      (err) => err instanceof GeminiApiError && err.code === 'invalid_file_name'
    );
    assert.equal(deleteFetchCalled, false);

    let uploadPollCalled = false;
    await assert.rejects(
      () =>
        uploadFile({
          apiKey: MOCK_KEY,
          blob: new Blob(['x'], { type: 'audio/mp3' }),
          fileName: 'trav.mp3',
          mimeType: 'audio/mp3',
          pollIntervalMs: 1,
          retryBaseDelayMs: 1,
          fetchImpl: async (url, init) => {
            if (url === UPLOAD_BASE) return jsonRes({}, 200);
            if (url === `${UPLOAD_BASE}?uploadType=multipart`) {
              return jsonRes({
                file: { name: 'files/../secret', uri: 'u/bad', mimeType: 'audio/mp3', state: 'PROCESSING' },
              });
            }
            uploadPollCalled = true;
            return jsonRes({}, 200);
          },
        }),
      (err) => err instanceof GeminiApiError && err.code === 'invalid_file_name'
    );
    assert.equal(uploadPollCalled, false);

    let pollCalled = false;
    await assert.rejects(
      () =>
        analyzeTranscriptText({
          apiKey: MOCK_KEY,
          text: 'bad interaction id test',
          durationSeconds: 9000,
          pollIntervalMs: 1,
          retryBaseDelayMs: 1,
          fetchImpl: async (url, init) => {
            if (init.method === 'POST') {
              return jsonRes({ id: '../evil', status: 'in_progress' });
            }
            pollCalled = true;
            return jsonRes({}, 200);
          },
        }),
      (err) => err instanceof GeminiApiError && err.code === 'invalid_interaction_id'
    );
    assert.equal(pollCalled, false);
  });

  it('analyzeTranscriptText succeeds when Gemini wraps fenced JSON in leading/trailing Arabic prose', async () => {
    const lesson = await analyzeTranscriptText({
      apiKey: MOCK_KEY,
      text: 'شرح التمثيل الضوئي',
      retryBaseDelayMs: 1,
      fetchImpl: async () =>
        jsonRes(
          wrapSteps(
            `إليك التحليل الكامل للحصة:\n\`\`\`json\n${JSON.stringify(buildAnalysisObject())}\n\`\`\`\nبالتوفيق!`
          )
        ),
    });
    assert.equal(lesson.title, 'درس التمثيل الضوئي التجريبي');
  });

  it('stripCodeFences preserves raw/fenced JSON with triple backticks, prose backticks, 4-backtick fences, and multiple blocks', () => {
    // 1. Raw JSON containing triple backticks inside a string value
    const rawWithTicks = '{"a":8,"note":"example ```code``` here"}';
    assert.equal(stripCodeFences(rawWithTicks), rawWithTicks);
    assert.deepEqual(JSON.parse(stripCodeFences(rawWithTicks)), {
      a: 8,
      note: 'example ```code``` here',
    });

    // 2. Raw JSON array containing triple backticks
    const rawArrayWithTicks = '[1, "```js```"]';
    assert.equal(stripCodeFences(rawArrayWithTicks), rawArrayWithTicks);

    // 3. Fenced JSON containing triple backticks inside a string value
    const fencedWithTicks = '```json\n{"a":9,"note":"use ``` inside json"}\n```';
    assert.deepEqual(JSON.parse(stripCodeFences(fencedWithTicks)), {
      a: 9,
      note: 'use ``` inside json',
    });

    // 4. Prose mentioning triple backticks BEFORE the real JSON fence block
    const proseSingleTicks = 'ملاحظة: تجاهل علامات ``` حول الكود:\n```json\n{"a":6}\n```';
    assert.deepEqual(JSON.parse(stripCodeFences(proseSingleTicks)), { a: 6 });

    const prosePairTicks = 'لا تستخدم ```abc``` في النص.\n```json\n{"a":7}\n```';
    assert.deepEqual(JSON.parse(stripCodeFences(prosePairTicks)), { a: 7 });

    // 5. 4-backtick outer fence wrapping JSON
    const fourTickFence = '````json\n{"a":3}\n````';
    assert.deepEqual(JSON.parse(stripCodeFences(fourTickFence)), { a: 3 });

    // 6. Multiple fenced blocks: non-JSON block before real ```json block
    const multiBlock = 'مثال خاطئ:\n```\nnot json\n```\nالناتج الصحيح:\n```json\n{"a":9}\n```';
    assert.deepEqual(JSON.parse(stripCodeFences(multiBlock)), { a: 9 });

    // 7. Malformed JSON inside fences falls back cleanly (fails JSON.parse)
    const malformed = '```json\n{not valid json}\n```';
    assert.equal(stripCodeFences(malformed), malformed);
    assert.throws(() => JSON.parse(stripCodeFences(malformed)));
  });

  it('analyzeTranscriptText succeeds when raw JSON string values contain triple backticks', async () => {
    const payload = buildAnalysisObject({
      summary: {
        ...buildAnalysisObject().summary,
        executiveSummary: 'استخدم ```js``` للمثال البرمجي.',
      },
    });
    const lesson = await analyzeTranscriptText({
      apiKey: MOCK_KEY,
      text: 'شرح برمجة',
      retryBaseDelayMs: 1,
      fetchImpl: async () => jsonRes(wrapSteps(JSON.stringify(payload))),
    });
    assert.equal(lesson.summary.executiveSummary, 'استخدم ```js``` للمثال البرمجي.');
  });

  it('waitForFileActive ignores invalid decoded.name so analyzeMedia deletes the original valid file and returns Lesson', async () => {
    const deletedUrls = [];
    const lesson = await analyzeMedia({
      apiKey: MOCK_KEY,
      blob: new Blob(['audio'], { type: 'audio/mp3' }),
      fileName: 'poll-name.mp3',
      mimeType: 'audio/mp3',
      durationSeconds: 120,
      pollIntervalMs: 1,
      interactionPollIntervalMs: 1,
      retryBaseDelayMs: 1,
      fetchImpl: async (url, init) => {
        assertCleanRequestHeadersAndPayload(url, init);
        if (url === UPLOAD_BASE) return jsonRes({}, 200);
        if (url === `${UPLOAD_BASE}?uploadType=multipart`) {
          return jsonRes({
            file: {
              name: 'files/valid_7',
              uri: 'https://generativelanguage.googleapis.com/v1beta/files/valid_7',
              mimeType: 'audio/mp3',
              state: 'PROCESSING',
            },
          });
        }
        if (url === `${V1BETA_BASE}/files/valid_7` && init.method === 'GET') {
          return jsonRes({
            name: '../../other',
            uri: 'https://generativelanguage.googleapis.com/v1beta/files/valid_7',
            mimeType: 'audio/mp3',
            state: 'ACTIVE',
          });
        }
        if (url === `${V1BETA_BASE}/interactions`) {
          return jsonRes(wrapSteps('نص تجريبي بعد التفعيل.'));
        }
        if (url === `${V1_BASE}/interactions`) {
          return jsonRes(wrapSteps(JSON.stringify(buildAnalysisObject())));
        }
        if (init.method === 'DELETE') {
          deletedUrls.push(url);
          return jsonRes({}, 200);
        }
        throw new Error(`Unexpected: ${init.method} ${url}`);
      },
    });
    assert.equal(lesson.title, 'درس التمثيل الضوئي التجريبي');
    assert.deepEqual(deletedUrls, [`${V1BETA_BASE}/files/valid_7`]);
  });

  it('uploadFile deletes the remote file if onUploaded callback throws synchronously', async () => {
    const deletedUrls = [];
    await assert.rejects(
      () =>
        uploadFile({
          apiKey: MOCK_KEY,
          blob: new Blob(['x'], { type: 'audio/mp3' }),
          fileName: 'cb.mp3',
          mimeType: 'audio/mp3',
          onUploaded: () => {
            throw new Error('callback boom');
          },
          pollIntervalMs: 1,
          retryBaseDelayMs: 1,
          fetchImpl: async (url, init) => {
            assertCleanRequestHeadersAndPayload(url, init);
            if (url === UPLOAD_BASE) return jsonRes({}, 200);
            if (url === `${UPLOAD_BASE}?uploadType=multipart`) {
              return jsonRes({
                file: { name: 'files/cb_leak_1', uri: 'u/cb1', mimeType: 'audio/mp3', state: 'PROCESSING' },
              });
            }
            if (init.method === 'DELETE') {
              deletedUrls.push(url);
              return jsonRes({}, 200);
            }
            throw new Error(`Unexpected: ${init.method} ${url}`);
          },
        }),
      /callback boom/
    );
    assert.deepEqual(deletedUrls, [`${V1BETA_BASE}/files/cb_leak_1`]);
  });
});

describe('extractAnnotatedTranscript & Stage 2 durationSeconds hints', () => {
  it('groups word_info annotations by speaker, timestamps, and UTF-8 byte offsets for Arabic', () => {
    const encoder = new TextEncoder();
    const sentence = 'مرحبا بالطلاب Hello';
    const w1End = encoder.encode('مرحبا').length;
    const w2Start = w1End + 1;
    const w2End = w2Start + encoder.encode('بالطلاب').length;
    const w3Start = w2End + 1;
    const w3End = encoder.encode(sentence).length;

    const annotated = extractAnnotatedTranscript({
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: sentence,
              annotations: [
                {
                  type: 'word_info',
                  start_offset: '0.2s',
                  end_offset: '1.0s',
                  speaker: 'spk:0',
                  start_index: 0,
                  end_index: w1End,
                },
                {
                  type: 'word_info',
                  start_offset: '1.2s',
                  end_offset: '2.1s',
                  speaker: 'spk:0',
                  start_index: w2Start,
                  end_index: w2End,
                },
                {
                  type: 'word_info',
                  start_offset: '3.0s',
                  end_offset: '3.9s',
                  speaker: 'spk:1',
                  start_index: w3Start,
                  end_index: w3End,
                },
              ],
            },
          ],
        },
      ],
    });

    assert.ok(annotated.includes('[00:00 - 00:02 | المتحدث 1] مرحبا بالطلاب'));
    assert.ok(annotated.includes('[00:03 - 00:03 | المتحدث 2] Hello'));
  });

  it('does not manufacture a timestamp when word_info annotations have no source offsets', () => {
    const sentence = 'Students discuss their evidence.';
    const annotated = extractAnnotatedTranscript({
      steps: [{
        type: 'model_output',
        content: [{
          type: 'text',
          text: sentence,
          annotations: [{
            type: 'word_info',
            text: sentence,
            speaker: 'spk:0',
          }],
        }],
      }],
    });
    assert.equal(annotated, '[المتحدث 1] Students discuss their evidence.');
    assert.equal(/^\[\d{1,2}:\d{2}/.test(annotated), false);
  });

  it('passes annotated word_info transcript and durationSeconds into Stage 2 prompt', async () => {
    let stage2Prompt = '';
    const lesson = await analyzeMedia({
      apiKey: MOCK_KEY,
      blob: new Blob(['audio-data'], { type: 'audio/m4a' }),
      fileName: 'lesson.m4a',
      mimeType: 'audio/m4a',
      durationSeconds: 325,
      mode: 'verbatim',
      pollIntervalMs: 1,
      retryBaseDelayMs: 1,
      fetchImpl: async (url, init) => {
        assertCleanRequestHeadersAndPayload(url, init);
        if (url === UPLOAD_BASE) {
          return jsonRes({}, 200, {
            'x-goog-upload-url': `${UPLOAD_BASE}/sess-dur`,
          });
        }
        if (url === `${UPLOAD_BASE}/sess-dur`) {
          return jsonRes({
            file: { name: 'files/dur1', uri: 'u/dur1', mimeType: 'audio/m4a', state: 'ACTIVE' },
          });
        }
        if (url === `${V1BETA_BASE}/interactions`) {
          return jsonRes({
            id: 'tx-1',
            status: 'completed',
            steps: [
              {
                type: 'model_output',
                content: [
                  {
                    type: 'text',
                    text: 'Welcome students',
                    annotations: [
                      { type: 'word_info', text: 'Welcome', start_offset: '5.0s', end_offset: '6.0s', speaker: 'spk:0' },
                      { type: 'word_info', text: 'students', start_offset: '6.1s', end_offset: '7.0s', speaker: 'spk:0' },
                    ],
                  },
                ],
              },
            ],
          });
        }
        if (url === `${V1_BASE}/interactions`) {
          const parsed = JSON.parse(init.body);
          stage2Prompt = parsed.input[0].text;
          return jsonRes(wrapSteps(JSON.stringify(buildAnalysisObject())));
        }
        if (init.method === 'DELETE') {
          return jsonRes({}, 200);
        }
        throw new Error(`Unexpected: ${init.method} ${url}`);
      },
    });

    assert.ok(stage2Prompt.includes('05:25'));
    assert.ok(stage2Prompt.includes('325 ثانية'));
    assert.ok(stage2Prompt.includes('[00:05 - 00:07 | المتحدث 1] Welcome students'));
    assert.equal(lesson.rawTranscript, 'Welcome students');
  });
});

