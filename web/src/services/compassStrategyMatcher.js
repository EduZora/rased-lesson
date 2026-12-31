import {
  COMPASS_STRATEGIES,
  getCompassStrategyById,
} from '../data/compassStrategies.js';

const CONFIDENCE = new Set(['high', 'medium', 'low']);

export function normalizeEvidenceText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[^\u0600-\u06FFa-z0-9]+/gi, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function parseStrategyTimestamp(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const match = raw.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1] || 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if (minutes > 59 || seconds > 59) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

function withinDuration(timestamp, durationSeconds) {
  const seconds = parseStrategyTimestamp(timestamp);
  if (seconds === null) return '';
  const duration = Math.max(0, Number(durationSeconds) || 0);
  return duration > 0 && seconds > duration ? '' : String(timestamp).trim();
}

/**
 * Accepts only catalogue IDs backed by a verbatim transcript quote.
 * Canonical names and category labels always come from the Bousla catalogue.
 */
export function validateCompassStrategies({
  strategies,
  transcript = '',
  segments = [],
  durationSeconds = 0,
}) {
  if (!Array.isArray(strategies)) return [];
  const transcriptText = normalizeEvidenceText(transcript);
  const normalizedSegments = (Array.isArray(segments) ? segments : []).map((segment) => ({
    source: normalizeEvidenceText(segment?.originalText || segment?.arabicText || ''),
    timestamp: String(segment?.startTime || '').trim(),
  }));
  const seen = new Set();
  const accepted = [];

  for (const raw of strategies) {
    if (!raw || typeof raw !== 'object') continue;
    const compass = getCompassStrategyById(raw.compassId);
    if (!compass) continue;

    const evidenceQuote = String(raw.evidenceQuote || '').trim();
    const normalizedQuote = normalizeEvidenceText(evidenceQuote);
    if (normalizedQuote.length < 8 || !transcriptText.includes(normalizedQuote)) continue;

    const segment = normalizedSegments.find((item) => item.source.includes(normalizedQuote));
    const timestamp =
      withinDuration(segment?.timestamp, durationSeconds) ||
      withinDuration(raw.timestamp, durationSeconds);
    const dedupeKey = `${compass.id}| ${normalizedQuote}|${timestamp}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    accepted.push({
      compassId: compass.id,
      name: compass.name,
      english: compass.english,
      categoryKey: compass.category,
      category: compass.categoryLabel,
      description: String(raw.description || compass.summary).trim(),
      evidenceQuote,
      timestamp,
      confidence: CONFIDENCE.has(raw.confidence) ? raw.confidence : 'low',
    });
  }

  return accepted.sort((a, b) => {
    const aTime = parseStrategyTimestamp(a.timestamp) ?? Number.MAX_SAFE_INTEGER;
    const bTime = parseStrategyTimestamp(b.timestamp) ?? Number.MAX_SAFE_INTEGER;
    return aTime - bTime || a.compassId - b.compassId;
  });
}

export function buildCompassSchemaIdEnum() {
  return COMPASS_STRATEGIES.map((strategy) => strategy.id);
}
