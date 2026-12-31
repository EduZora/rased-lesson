/**
 * «راصد الحصة» — Live Microphone Recorder Controller
 * Uses MediaRecorder + AudioContext/AnalyserNode (60fps frequency bins & normalized level)
 * + optional Web Speech API live draft captions.
 */

import { stripMimeCodecs } from './mediaInfo.js';

const PREFERRED_MIME_TYPES = Object.freeze([
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
]);

function mapMediaError(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    const wrapped = new Error(
      'تم رفض إذن الوصول إلى الميكروفون. يرجى السماح باستخدام الميكروفون من إعدادات المتصفح.'
    );
    wrapped.code = 'permission_denied';
    return wrapped;
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    const wrapped = new Error('لم يتم العثور على ميكروفون متصل بهذا الجهاز.');
    wrapped.code = 'device_not_found';
    return wrapped;
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    const wrapped = new Error(
      'الميكروفون مستخدم حالياً من قِبل تطبيق آخر أو تعذّر تشغيله.'
    );
    wrapped.code = 'device_busy';
    return wrapped;
  }
  if (name === 'OverconstrainedError') {
    const wrapped = new Error('الميكروفون المحدد غير متاح. جرّب اختيار الميكروفون الافتراضي.');
    wrapped.code = 'device_overconstrained';
    return wrapped;
  }
  const wrapped = new Error(err?.message || 'تعذّر بدء التسجيل الصوتي.');
  wrapped.code = name || 'recorder_error';
  return wrapped;
}

export class RecorderController {
  constructor() {
    this._state = 'idle'; // 'idle' | 'recording' | 'paused' | 'stopping'
    this._stream = null;
    this._recorder = null;
    this._audioCtx = null;
    this._analyser = null;
    this._sourceNode = null;
    this._freqBins = null;
    this._rafId = null;
    this._chunks = [];
    this._mimeType = 'audio/webm';
    this._elapsedMs = 0;
    this._segmentStartMs = 0;
    this._recognition = null;
    this._speechEnabled = false;
    this._finalTranscript = '';
    this._levelListeners = new Set();
    this._captionListeners = new Set();
    this._stateListeners = new Set();
  }

  static isSupported() {
    return (
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof globalThis.MediaRecorder !== 'undefined'
    );
  }

  static selectBestMimeType() {
    if (
      typeof globalThis.MediaRecorder === 'undefined' ||
      typeof globalThis.MediaRecorder.isTypeSupported !== 'function'
    ) {
      return '';
    }
    for (const mime of PREFERRED_MIME_TYPES) {
      try {
        if (globalThis.MediaRecorder.isTypeSupported(mime)) {
          return mime;
        }
      } catch (_ignore) {
        // Continue probing
      }
    }
    return '';
  }

  static async listMicrophones() {
    if (
      typeof navigator === 'undefined' ||
      typeof navigator.mediaDevices?.enumerateDevices !== 'function'
    ) {
      return [];
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `ميكروفون ${idx + 1}`,
        }));
    } catch (_err) {
      return [];
    }
  }

  getState() {
    return this._state;
  }

  getElapsedSeconds() {
    let totalMs = this._elapsedMs;
    if (this._state === 'recording' && this._segmentStartMs > 0) {
      totalMs += Math.max(0, Date.now() - this._segmentStartMs);
    }
    return Math.floor(totalMs / 1000);
  }

  onLevel(cb) {
    if (typeof cb !== 'function') return () => {};
    this._levelListeners.add(cb);
    return () => this._levelListeners.delete(cb);
  }

  onDraftCaption(cb) {
    if (typeof cb !== 'function') return () => {};
    this._captionListeners.add(cb);
    return () => this._captionListeners.delete(cb);
  }

  onStateChange(cb) {
    if (typeof cb !== 'function') return () => {};
    this._stateListeners.add(cb);
    return () => this._stateListeners.delete(cb);
  }

  _setState(next) {
    if (this._state === next) return;
    this._state = next;
    for (const cb of this._stateListeners) {
      try {
        cb(next);
      } catch (_ignore) {
        // Isolate listener error
      }
    }
  }

  _emitLevel(level, bins) {
    for (const cb of this._levelListeners) {
      try {
        cb(level, bins);
      } catch (_ignore) {
        // Isolate listener error
      }
    }
  }

  _emitCaption(payload) {
    for (const cb of this._captionListeners) {
      try {
        cb(payload);
      } catch (_ignore) {
        // Isolate listener error
      }
    }
  }

  _startMeter() {
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx || !this._stream) return;

    try {
      this._audioCtx = new AudioCtx();
      if (this._audioCtx.state === 'suspended' && typeof this._audioCtx.resume === 'function') {
        this._audioCtx.resume().catch(() => {});
      }
      this._analyser = this._audioCtx.createAnalyser();
      this._analyser.fftSize = 256;
      this._analyser.smoothingTimeConstant = 0.78;
      this._sourceNode = this._audioCtx.createMediaStreamSource(this._stream);
      this._sourceNode.connect(this._analyser);
      this._freqBins = new Uint8Array(this._analyser.frequencyBinCount);
    } catch (_err) {
      this._analyser = null;
      return;
    }

    const tick = () => {
      if (this._state === 'idle' || this._state === 'stopping') return;
      if (this._analyser && this._freqBins && this._state === 'recording') {
        this._analyser.getByteFrequencyData(this._freqBins);
        let sumSq = 0;
        for (let i = 0; i < this._freqBins.length; i += 1) {
          const norm = this._freqBins[i] / 255;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / this._freqBins.length);
        const level = Math.min(1, Math.max(0, rms * 1.8));
        this._emitLevel(level, this._freqBins);
      } else if (this._state === 'paused') {
        this._emitLevel(0, this._freqBins);
      }
      if (typeof globalThis.requestAnimationFrame === 'function') {
        this._rafId = globalThis.requestAnimationFrame(tick);
      }
    };

    if (typeof globalThis.requestAnimationFrame === 'function') {
      this._rafId = globalThis.requestAnimationFrame(tick);
    }
  }

  _startDraftCaptions(lang = 'ar-SA') {
    const SpeechRec = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    if (!SpeechRec) return;

    this._finalTranscript = '';
    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = lang || 'ar-SA';

      rec.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result?.[0]?.transcript || '';
          if (result.isFinal) {
            this._finalTranscript = `${this._finalTranscript} ${text}`.trim();
          } else {
            interim += text;
          }
        }
        const combined = `${this._finalTranscript} ${interim}`.trim();
        this._emitCaption({
          text: combined,
          finalText: this._finalTranscript,
          interimText: interim.trim(),
        });
      };

      rec.onerror = () => {
        // Non-fatal: live captions are strictly optional
      };

      rec.onend = () => {
        if (this._speechEnabled && this._state === 'recording') {
          try {
            rec.start();
          } catch (_ignore) {
            // Browser may block rapid restart
          }
        }
      };

      rec.start();
      this._recognition = rec;
    } catch (_ignore) {
      this._recognition = null;
    }
  }

  _stopDraftCaptions() {
    this._speechEnabled = false;
    if (this._recognition) {
      try {
        this._recognition.onend = null;
        this._recognition.stop();
      } catch (_ignore) {
        // Ignore stop errors
      }
      this._recognition = null;
    }
  }

  _cleanupResources() {
    if (this._rafId != null && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }

    this._stopDraftCaptions();

    if (this._sourceNode) {
      try {
        this._sourceNode.disconnect();
      } catch (_ignore) {
        // Ignore
      }
      this._sourceNode = null;
    }

    this._analyser = null;
    this._freqBins = null;

    if (this._audioCtx) {
      const ctx = this._audioCtx;
      this._audioCtx = null;
      if (ctx.state !== 'closed' && typeof ctx.close === 'function') {
        ctx.close().catch(() => {});
      }
    }

    if (this._stream) {
      for (const track of this._stream.getTracks()) {
        try {
          track.stop();
        } catch (_ignore) {
          // Ignore
        }
      }
      this._stream = null;
    }

    this._recorder = null;
  }

  async start({ deviceId = '', enableDraftCaptions = false, lang = 'ar-SA' } = {}) {
    if (!RecorderController.isSupported()) {
      const err = new Error('المتصفح الحالي لا يدعم التسجيل المباشر من الميكروفون.');
      err.code = 'unsupported';
      throw err;
    }

    if (this._state === 'recording' || this._state === 'paused') {
      return;
    }

    const audioConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
    if (deviceId) {
      audioConstraints.deviceId = { exact: deviceId };
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    } catch (err) {
      throw mapMediaError(err);
    }

    this._stream = stream;
    this._chunks = [];
    this._elapsedMs = 0;
    this._segmentStartMs = Date.now();

    const preferredMime = RecorderController.selectBestMimeType();
    const options = preferredMime ? { mimeType: preferredMime } : undefined;
    try {
      this._recorder = options
        ? new globalThis.MediaRecorder(stream, options)
        : new globalThis.MediaRecorder(stream);
    } catch (err) {
      this._cleanupResources();
      throw mapMediaError(err);
    }

    this._mimeType = this._recorder.mimeType || preferredMime || 'audio/webm';

    this._recorder.ondataavailable = (event) => {
      if (event?.data && event.data.size > 0) {
        this._chunks.push(event.data);
      }
    };

    this._recorder.start(250);
    this._setState('recording');
    this._startMeter();

    if (enableDraftCaptions) {
      this._speechEnabled = true;
      this._startDraftCaptions(lang);
    }
  }

  pause() {
    if (this._state !== 'recording' || !this._recorder) return;
    try {
      if (this._recorder.state === 'recording') {
        this._recorder.pause();
      }
    } catch (_ignore) {
      // Ignore pause errors
    }
    this._elapsedMs += Math.max(0, Date.now() - this._segmentStartMs);
    this._segmentStartMs = 0;
    if (this._recognition) {
      try {
        this._recognition.stop();
      } catch (_ignore) {
        // Ignore
      }
    }
    this._setState('paused');
  }

  resume() {
    if (this._state !== 'paused' || !this._recorder) return;
    try {
      if (this._recorder.state === 'paused') {
        this._recorder.resume();
      }
    } catch (_ignore) {
      // Ignore resume errors
    }
    this._segmentStartMs = Date.now();
    this._setState('recording');
    if (this._speechEnabled && this._recognition) {
      try {
        this._recognition.start();
      } catch (_ignore) {
        // Ignore
      }
    }
  }

  stop() {
    if (!this._recorder || (this._state !== 'recording' && this._state !== 'paused')) {
      this._cleanupResources();
      this._setState('idle');
      return Promise.resolve({
        blob: new Blob([], { type: 'audio/webm' }),
        mimeType: 'audio/webm',
        cleanMimeType: 'audio/webm',
        durationSeconds: 0,
      });
    }

    if (this._state === 'recording' && this._segmentStartMs > 0) {
      this._elapsedMs += Math.max(0, Date.now() - this._segmentStartMs);
      this._segmentStartMs = 0;
    }

    const durationSeconds = Math.max(0, Math.round(this._elapsedMs / 1000));
    const recorder = this._recorder;
    const resolvedMime = recorder.mimeType || this._mimeType || 'audio/webm';
    this._setState('stopping');

    return new Promise((resolve) => {
      let finished = false;
      const finalize = () => {
        if (finished) return;
        finished = true;
        const blob = new Blob(this._chunks, { type: resolvedMime });
        const cleanMimeType = stripMimeCodecs(resolvedMime) || 'audio/webm';
        this._chunks = [];
        this._elapsedMs = 0;
        this._cleanupResources();
        this._emitLevel(0, null);
        this._setState('idle');
        resolve({
          blob,
          mimeType: resolvedMime,
          cleanMimeType,
          durationSeconds,
        });
      };

      recorder.onstop = finalize;
      recorder.onerror = finalize;

      try {
        if (recorder.state !== 'inactive') {
          recorder.stop();
        } else {
          finalize();
        }
      } catch (_ignore) {
        finalize();
      }
    });
  }

  cancel() {
    const recorder = this._recorder;
    this._chunks = [];
    this._elapsedMs = 0;
    this._segmentStartMs = 0;
    this._setState('stopping');

    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.stop();
      } catch (_ignore) {
        // Ignore
      }
    }

    this._cleanupResources();
    this._emitLevel(0, null);
    this._setState('idle');
  }
}
