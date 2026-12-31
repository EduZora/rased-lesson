import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:rased_lesson/models/enums.dart';
import 'package:rased_lesson/services/gemini_service.dart';

void main() {
  const testKey = 'test-gemini-api-key';

  Map<String, dynamic> buildSampleAnalysisJson({
    String title = 'درس تجريبي في العلوم',
    String language = 'mixed',
  }) {
    return {
      'title': title,
      'classification': {
        'subject': 'العلوم',
        'grade': 'الصف الثامن',
        'topic': 'التمثيل الضوئي',
        'detectedLanguage': language,
        'objectives': ['توضيح دور الكلوروفيل'],
        'overallRating': 4.7,
        'evaluationSummary': 'حصة ممتازة ومتفاعلة.',
        'strengths': ['تنوع الأنشطة'],
        'improvements': ['تخصيص وقت أطول للتقويم'],
      },
      'summary': {
        'executiveSummary': 'شرح عملية التمثيل الضوئي ومراحلها.',
        'keyPoints': ['امتصاص الضوء عبر الكلوروفيل'],
        'keyTerms': [
          {
            'term': 'Photosynthesis',
            'arabicMeaning': 'التمثيل الضوئي',
            'definition': 'تحويل الطاقة الضوئية إلى كيميائية.',
          },
        ],
        'questionsAsked': ['ما دور الثغور؟'],
        'homeworkAndActions': ['رسم خريطة مفاهيم'],
      },
      'segments': [
        {
          'id': 'seg_1',
          'startTime': '00:00',
          'endTime': '02:30',
          'speaker': 'المعلمة',
          'sectionTitle': 'المقدمة',
          'detectedLanguage': language,
          'arabicText': 'فكروا بمفردكم، ثم زاوجوا مع زميلكم، وبعدها شاركوا أفكاركم مع الجميع.',
          'originalText': 'Think independently, pair with a classmate, then share your ideas with everyone.',
        },
      ],
      'strategies': [
        {
          'compassId': 1,
          'name': 'فكّر، زاوج، شارك',
          'category': 'التفكير والتحليل',
          'description': 'مناقشة ثنائية قبل المشاركة الجماعية.',
          'evidenceQuote': 'Think independently, pair with a classmate, then share your ideas with everyone.',
          'timestamp': '00:00',
          'confidence': 'high',
        },
      ],
    };
  }

  http.Response jsonResponse(Object body, [int statusCode = 200]) {
    return http.Response(
      body is String ? body : jsonEncode(body),
      statusCode,
      headers: const {'content-type': 'application/json; charset=utf-8'},
    );
  }

  Map<String, dynamic> wrapInSteps(String text) {
    return {
      'id': 'int_123',
      'status': 'completed',
      'steps': [
        {
          'type': 'user_input',
          'content': [
            {'type': 'text', 'text': 'USER_PROMPT_SHOULD_BE_IGNORED'},
          ],
        },
        {
          'type': 'model_output',
          'content': [
            {'type': 'text', 'text': text},
          ],
        },
      ],
    };
  }

  void assertNoDeprecatedFields(String body) {
    for (final forbidden in [
      'gemini-2.5',
      'gemini-2.0',
      'gemini-1.5',
      'response_mime_type',
      '"temperature"',
      '"top_p"',
      '"top_k"',
      '"thinking_budget"',
    ]) {
      expect(
        body.contains(forbidden),
        isFalse,
        reason: 'Payload must not contain deprecated field/model: $forbidden',
      );
    }
  }

  late Directory tempDir;
  late File audioFile;
  late File videoFile;

  setUp(() async {
    tempDir = await Directory.systemTemp.createTemp('rased_gemini_test_');
    audioFile = File('${tempDir.path}/lesson.m4a');
    await audioFile.writeAsBytes(List<int>.filled(128, 7));
    videoFile = File('${tempDir.path}/lesson.mp4');
    await videoFile.writeAsBytes(List<int>.filled(256, 9));
  });

  tearDown(() async {
    if (await tempDir.exists()) {
      await tempDir.delete(recursive: true);
    }
  });

  group('Response text extraction', () {
    test('extractModelText and extractLastModelText parse realistic steps JSON', () {
      final response = {
        'id': 'int_abc',
        'status': 'completed',
        'steps': [
          {
            'type': 'user_input',
            'content': [
              {'type': 'text', 'text': 'prompt text'},
            ],
          },
          {
            'type': 'model_output',
            'content': [
              {'type': 'thought', 'text': 'ignored thought'},
              {'type': 'text', 'text': 'الجزء الأول '},
              {'type': 'text', 'text': 'الجزء الثاني'},
            ],
          },
          {
            'type': 'model_output',
            'content': [
              {'type': 'text', 'text': '{"title":"النتيجة النهائية"}'},
            ],
          },
        ],
      };

      expect(
        GeminiService.extractModelText(response),
        'الجزء الأول الجزء الثاني{"title":"النتيجة النهائية"}',
      );
      expect(
        GeminiService.extractLastModelText(response),
        '{"title":"النتيجة النهائية"}',
      );
      expect(GeminiService.extractModelText({}), isEmpty);
      expect(GeminiService.extractLastModelText({'steps': []}), isEmpty);
    });
  });

  group('testApiKey', () {
    test('returns true on HTTP 200 and sends x-goog-api-key header', () async {
      http.Request? captured;
      final client = MockClient((request) async {
        captured = request;
        return http.Response('{"files":[]}', 200);
      });

      final service = GeminiService(
        client: client,
        retryDelays: const [Duration.zero],
      );
      final ok = await service.testApiKey(testKey);

      expect(ok, isTrue);
      expect(captured, isNotNull);
      expect(
        captured!.url.toString(),
        'https://generativelanguage.googleapis.com/v1beta/files?pageSize=1',
      );
      expect(captured!.headers['x-goog-api-key'], testKey);
    });

    test('throws GeminiApiException on empty key or HTTP 401', () async {
      final client = MockClient((request) async {
        return http.Response(
          jsonEncode({
            'error': {'code': 'authentication', 'message': 'Invalid key'},
          }),
          401,
        );
      });

      final service = GeminiService(
        client: client,
        retryDelays: const [Duration.zero],
      );

      await expectLater(
        service.testApiKey('   '),
        throwsA(
          isA<GeminiApiException>().having(
            (e) => e.code,
            'code',
            'missing_api_key',
          ),
        ),
      );

      await expectLater(
        service.testApiKey('bad-key'),
        throwsA(
          isA<GeminiApiException>()
              .having((e) => e.statusCode, 'statusCode', 401)
              .having((e) => e.code, 'code', 'authentication'),
        ),
      );
    });
  });

  group('Audio two-stage pipeline + resumable upload', () {
    test('uploads, polls PROCESSING->ACTIVE, runs transcribe-1 then helium, and deletes', () async {
      final calls = <String>[];
      int pollCount = 0;
      Map<String, dynamic>? transcribeBody;
      Map<String, dynamic>? heliumBody;
      Map<String, String>? transcribeHeaders;
      Map<String, String>? heliumHeaders;
      http.Request? uploadFinalizeRequest;
      bool deleted = false;

      final client = MockClient((request) async {
        final key = '${request.method} ${request.url.path}';
        calls.add(key);

        if (request.method == 'POST' &&
            request.url.path == '/upload/v1beta/files') {
          expect(request.headers['x-goog-api-key'], testKey);
          expect(request.headers['X-Goog-Upload-Protocol'], 'resumable');
          expect(request.headers['X-Goog-Upload-Command'], 'start');
          return http.Response(
            '',
            200,
            headers: {
              'x-goog-upload-url':
                  'https://generativelanguage.googleapis.com/upload/v1beta/files/session-1',
            },
          );
        }

        if (request.method == 'POST' &&
            request.url.path == '/upload/v1beta/files/session-1') {
          uploadFinalizeRequest = request;
          expect(request.headers['X-Goog-Upload-Command'], 'upload, finalize');
          expect(request.headers['X-Goog-Upload-Offset'], '0');
          return http.Response(
            jsonEncode({
              'file': {
                'name': 'files/abc123',
                'uri':
                    'https://generativelanguage.googleapis.com/v1beta/files/abc123',
                'mimeType': 'audio/m4a',
                'state': 'PROCESSING',
              },
            }),
            200,
          );
        }

        if (request.method == 'GET' &&
            request.url.path == '/v1beta/files/abc123') {
          expect(request.headers['x-goog-api-key'], testKey);
          pollCount++;
          return http.Response(
            jsonEncode({
              'name': 'files/abc123',
              'uri':
                  'https://generativelanguage.googleapis.com/v1beta/files/abc123',
              'mimeType': 'audio/m4a',
              'state': pollCount >= 2 ? 'ACTIVE' : 'PROCESSING',
            }),
            200,
          );
        }

        if (request.method == 'POST' &&
            request.url.path == '/v1beta/interactions') {
          transcribeHeaders = request.headers;
          assertNoDeprecatedFields(request.body);
          transcribeBody = jsonDecode(request.body) as Map<String, dynamic>;
          return http.Response(
            jsonEncode(wrapInSteps('Think independently, pair with a classmate, then share your ideas with everyone.')),
            200,
          );
        }

        if (request.method == 'POST' &&
            request.url.path == '/v1/interactions') {
          heliumHeaders = request.headers;
          assertNoDeprecatedFields(request.body);
          heliumBody = jsonDecode(request.body) as Map<String, dynamic>;
          return jsonResponse(
            wrapInSteps(jsonEncode(buildSampleAnalysisJson())),
            200,
          );
        }

        if (request.method == 'DELETE' &&
            request.url.path == '/v1beta/files/abc123') {
          expect(request.headers['x-goog-api-key'], testKey);
          deleted = true;
          return http.Response('', 200);
        }

        return http.Response('Unexpected request: $key', 500);
      });

      final service = GeminiService(
        client: client,
        uploadPollInterval: Duration.zero,
        interactionPollInterval: Duration.zero,
        retryDelays: const [Duration.zero],
      );

      final stages = <double>[];
      final lesson = await service.analyzeMediaFile(
        apiKey: testKey,
        filePath: audioFile.path,
        mimeType: 'audio/m4a',
        durationSeconds: 300,
        transcriptionMode: TranscriptionMode.smart,
        customVocabulary: const ['التمثيل الضوئي', 'Photosynthesis'],
        onProgress: (_, progress) => stages.add(progress),
      );

      // Allow unawaited best-effort DELETE microtask to run.
      await Future<void>.delayed(Duration.zero);

      expect(uploadFinalizeRequest, isNotNull);
      expect(pollCount, 2);
      expect(deleted, isTrue);
      expect(stages.last, 1.0);

      // Verify transcribe-1 call on v1beta
      expect(transcribeHeaders?['x-goog-api-key'], testKey);
      expect(transcribeHeaders?['Api-Revision'], isNot('2026-05-07'));
      expect(transcribeBody?['model'], 'gemini-transcribe-1');
      final txInput = (transcribeBody?['input'] as List).first as Map;
      expect(txInput['type'], 'audio');
      expect(txInput['mime_type'], 'audio/m4a');
      final txConfig =
          (transcribeBody?['generation_config'] as Map)['transcription_config']
              as Map;
      expect(txConfig['mode'], 'smart');
      expect(txConfig['language_codes'], isEmpty);
      expect(
        txConfig['custom_vocabulary'],
        ['التمثيل الضوئي', 'Photosynthesis'],
      );

      // Verify gemini-helium call on v1 with response_format & store: false
      expect(heliumHeaders?['x-goog-api-key'], testKey);
      expect(heliumHeaders?['Api-Revision'], isNot('2026-05-07'));
      expect(heliumBody?['model'], 'gemini-helium');
      expect(heliumBody?['store'], isFalse);
      final responseFormat = heliumBody?['response_format'] as Map;
      expect(responseFormat['type'], 'text');
      expect(responseFormat['mime_type'], 'application/json');
      expect(responseFormat['schema'], isA<Map<String, dynamic>>());

      expect(lesson.title, 'درس تجريبي في العلوم');
      expect(lesson.strategies, hasLength(1));
      expect(lesson.segments.single.hasOriginalDifference, isTrue);
      expect(
        calls.indexOf('POST /v1beta/interactions'),
        lessThan(calls.indexOf('POST /v1/interactions')),
      );
    });
  });

  group('Video pipeline', () {
    test('skips gemini-transcribe-1 and sends processing:auto to v1beta gemini-helium', () async {
      final requestedPaths = <String>[];
      Map<String, dynamic>? videoBody;

      final client = MockClient((request) async {
        requestedPaths.add('${request.method} ${request.url.path}');

        if (request.method == 'POST' &&
            request.url.path == '/upload/v1beta/files') {
          return http.Response(
            '',
            200,
            headers: {
              'x-goog-upload-url':
                  'https://generativelanguage.googleapis.com/upload/v1beta/files/video-session',
            },
          );
        }

        if (request.method == 'POST' &&
            request.url.path == '/upload/v1beta/files/video-session') {
          return http.Response(
            jsonEncode({
              'file': {
                'name': 'files/vid123',
                'uri':
                    'https://generativelanguage.googleapis.com/v1beta/files/vid123',
                'mimeType': 'video/mp4',
                'state': 'ACTIVE',
              },
            }),
            200,
          );
        }

        if (request.method == 'POST' &&
            request.url.path == '/v1beta/interactions') {
          assertNoDeprecatedFields(request.body);
          videoBody = jsonDecode(request.body) as Map<String, dynamic>;
          return jsonResponse(
            wrapInSteps(
              jsonEncode(buildSampleAnalysisJson(title: 'درس فيديو')),
            ),
            200,
          );
        }

        if (request.method == 'DELETE' &&
            request.url.path == '/v1beta/files/vid123') {
          return http.Response('', 200);
        }

        return http.Response('Unexpected: ${request.url}', 500);
      });

      final service = GeminiService(
        client: client,
        uploadPollInterval: Duration.zero,
        retryDelays: const [Duration.zero],
      );

      final lesson = await service.analyzeMediaFile(
        apiKey: testKey,
        filePath: videoFile.path,
        mimeType: 'video/mp4',
        durationSeconds: 420,
      );
      await Future<void>.delayed(Duration.zero);

      expect(lesson.title, 'درس فيديو');
      expect(lesson.sourceType, AudioSourceType.videoFile);
      expect(
        requestedPaths.where((p) => p == 'POST /v1beta/interactions'),
        hasLength(1),
      );
      expect(requestedPaths, isNot(contains('POST /v1/interactions')));
      expect(videoBody?['model'], 'gemini-helium');
      expect(videoBody?['store'], isFalse);

      final videoBlock = (videoBody?['input'] as List).first as Map;
      expect(videoBlock['type'], 'video');
      expect(videoBlock['mime_type'], 'video/mp4');
      expect(videoBlock['processing'], 'auto');
    });
  });

  group('Error handling & retries', () {
    test('401 does not retry and throws Arabic GeminiApiException', () async {
      var attempts = 0;
      final client = MockClient((request) async {
        attempts++;
        return http.Response(
          jsonEncode({
            'error': {'code': 'authentication', 'message': 'Unauthorized'},
          }),
          401,
        );
      });

      final service = GeminiService(
        client: client,
        retryDelays: const [Duration.zero, Duration.zero],
      );

      await expectLater(
        service.analyzeTextTranscript(
          apiKey: testKey,
          transcript: 'نص للاختبار',
        ),
        throwsA(
          isA<GeminiApiException>()
              .having((e) => e.statusCode, 'statusCode', 401)
              .having((e) => e.messageAr, 'messageAr', contains('غير صالح')),
        ),
      );
      expect(attempts, 1);
    });

    test('429 rate_limit_exceeded retries and succeeds on next attempt', () async {
      var attempts = 0;
      final client = MockClient((request) async {
        attempts++;
        if (attempts == 1) {
          return http.Response(
            jsonEncode({
              'error': {
                'code': 'rate_limit_exceeded',
                'message': 'Slow down',
              },
            }),
            429,
          );
        }
        return jsonResponse(
          wrapInSteps(jsonEncode(buildSampleAnalysisJson())),
          200,
        );
      });

      final service = GeminiService(
        client: client,
        retryDelays: const [Duration.zero, Duration.zero],
      );

      final lesson = await service.analyzeTextTranscript(
        apiKey: testKey,
        transcript: 'نص للاختبار',
      );
      expect(attempts, 2);
      expect(lesson.title, 'درس تجريبي في العلوم');
    });

    test('429 quota_exceeded does NOT retry', () async {
      var attempts = 0;
      final client = MockClient((request) async {
        attempts++;
        return http.Response(
          jsonEncode({
            'error': {
              'code': 'quota_exceeded',
              'message': 'Daily quota exceeded',
            },
          }),
          429,
        );
      });

      final service = GeminiService(
        client: client,
        retryDelays: const [Duration.zero, Duration.zero],
      );

      await expectLater(
        service.analyzeTextTranscript(
          apiKey: testKey,
          transcript: 'نص للاختبار',
        ),
        throwsA(
          isA<GeminiApiException>()
              .having((e) => e.statusCode, 'statusCode', 429)
              .having((e) => e.code, 'code', 'quota_exceeded')
              .having((e) => e.messageAr, 'messageAr', contains('الحصة اليومية')),
        ),
      );
      expect(attempts, 1);
    });

    test('handles HTTP 200 status:failed background interaction error', () async {
      final client = MockClient((request) async {
        return http.Response(
          jsonEncode({
            'id': 'int_failed',
            'status': 'failed',
            'errors': [
              {
                'code': 'RESOURCE_EXHAUSTED',
                'message': 'Model capacity exceeded',
              },
            ],
          }),
          200,
        );
      });

      final service = GeminiService(
        client: client,
        retryDelays: const [Duration.zero],
      );

      await expectLater(
        service.analyzeTextTranscript(
          apiKey: testKey,
          transcript: 'نص للاختبار',
        ),
        throwsA(
          isA<GeminiApiException>()
              .having((e) => e.code, 'code', 'RESOURCE_EXHAUSTED')
              .having(
                (e) => e.messageAr,
                'messageAr',
                contains('Model capacity exceeded'),
              ),
        ),
      );
    });
  });

  group('Annotated transcript & durationSeconds', () {
    test('extractAnnotatedTranscript handles word_info speakers, timestamps, and UTF-8 Arabic byte offsets', () {
      const sentence = 'مرحبا بالطلاب Hello';
      final bytes = utf8.encode(sentence);
      final w1End = utf8.encode('مرحبا').length;
      final w2Start = w1End + 1;
      final w2End = w2Start + utf8.encode('بالطلاب').length;
      final w3Start = w2End + 1;
      final w3End = bytes.length;

      final formatted = GeminiService.extractAnnotatedTranscript({
        'steps': [
          {
            'type': 'model_output',
            'content': [
              {
                'type': 'text',
                'text': sentence,
                'annotations': [
                  {
                    'type': 'word_info',
                    'start_offset': '0.2s',
                    'end_offset': '1.0s',
                    'speaker': 'spk:0',
                    'start_index': 0,
                    'end_index': w1End,
                  },
                  {
                    'type': 'word_info',
                    'start_offset': '1.1s',
                    'end_offset': '2.0s',
                    'speaker': 'spk:0',
                    'start_index': w2Start,
                    'end_index': w2End,
                  },
                  {
                    'type': 'word_info',
                    'start_offset': '3.0s',
                    'end_offset': '3.8s',
                    'speaker': 'spk:1',
                    'start_index': w3Start,
                    'end_index': w3End,
                  },
                ],
              },
            ],
          },
        ],
      });

      expect(formatted, contains('[00:00 - 00:02 | المتحدث 1] مرحبا بالطلاب'));
      expect(formatted, contains('[00:03 - 00:03 | المتحدث 2] Hello'));
    });

    test('does not manufacture a timestamp when word_info annotations have no source offsets', () {
      const formatted = GeminiService.extractAnnotatedTranscript({
        'steps': [
          {
            'type': 'model_output',
            'content': [
              {
                'type': 'text',
                'text': 'Students discuss their evidence.',
                'annotations': [
                  {
                    'type': 'word_info',
                    'text': 'Students discuss their evidence.',
                    'speaker': 'spk:0',
                  },
                ],
              },
            ],
          },
        ],
      });

      expect(formatted, '[المتحدث 1] Students discuss their evidence.');
      expect(RegExp(r'^\\[\\d{1,2}:\\d{2}').hasMatch(formatted), isFalse);
    });

    test('analyzeMediaFile passes durationSeconds constraint and annotated transcript to Stage 2', () async {
      final tempDir = await Directory.systemTemp.createTemp('rased_dur_test_');
      addTearDown(() async {
        if (await tempDir.exists()) {
          await tempDir.delete(recursive: true);
        }
      });
      final audioFile = File('${tempDir.path}/sample.m4a');
      await audioFile.writeAsBytes([1, 2, 3, 4]);

      String? stage2Prompt;
      final client = MockClient((request) async {
        if (request.method == 'POST' &&
            request.url.path == '/upload/v1beta/files') {
          return http.Response(
            '',
            200,
            headers: {
              'x-goog-upload-url':
                  'https://generativelanguage.googleapis.com/upload/v1beta/files/sess-dur',
            },
          );
        }
        if (request.method == 'POST' &&
            request.url.path == '/upload/v1beta/files/sess-dur') {
          return http.Response(
            jsonEncode({
              'file': {
                'name': 'files/dur123',
                'uri': 'https://generativelanguage.googleapis.com/v1beta/files/dur123',
                'mimeType': 'audio/m4a',
                'state': 'ACTIVE',
              },
            }),
            200,
          );
        }
        if (request.method == 'POST' &&
            request.url.path == '/v1beta/interactions') {
          return jsonResponse({
            'id': 'tx-1',
            'status': 'completed',
            'steps': [
              {
                'type': 'model_output',
                'content': [
                  {
                    'type': 'text',
                    'text': 'Welcome students',
                    'annotations': [
                      {
                        'type': 'word_info',
                        'text': 'Welcome',
                        'start_offset': '5.0s',
                        'end_offset': '6.0s',
                        'speaker': 'spk:0',
                      },
                      {
                        'type': 'word_info',
                        'text': 'students',
                        'start_offset': '6.2s',
                        'end_offset': '7.0s',
                        'speaker': 'spk:0',
                      },
                    ],
                  },
                ],
              },
            ],
          }, 200);
        }
        if (request.method == 'POST' && request.url.path == '/v1/interactions') {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          final input = body['input'] as List;
          stage2Prompt = (input.first as Map)['text']?.toString();
          return jsonResponse(
            wrapInSteps(jsonEncode(buildSampleAnalysisJson(title: 'حصة التوقيت'))),
            200,
          );
        }
        if (request.method == 'DELETE') {
          return http.Response('', 200);
        }
        return http.Response('Unexpected: ${request.url}', 500);
      });

      final service = GeminiService(
        client: client,
        uploadPollInterval: Duration.zero,
        interactionPollInterval: Duration.zero,
        retryDelays: const [Duration.zero],
      );

      final lesson = await service.analyzeMediaFile(
        apiKey: testKey,
        filePath: audioFile.path,
        mimeType: 'audio/m4a',
        durationSeconds: 325,
        transcriptionMode: TranscriptionMode.verbatim,
      );

      expect(stage2Prompt, isNotNull);
      expect(stage2Prompt, contains('05:25'));
      expect(stage2Prompt, contains('325 ثانية'));
      expect(stage2Prompt, contains('[00:05 - 00:07 | المتحدث 1] Welcome students'));
      expect(lesson.rawTranscript, 'Welcome students');
    });
  });
}
