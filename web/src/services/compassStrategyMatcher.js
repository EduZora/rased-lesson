import { getCompassStrategyById } from '../data/compassStrategies.js';

const CONFIDENCE = new Set(['high', 'medium', 'low']);

export function normalizeEvidenceText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[،؛؟]/g, ' ')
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

function findVerifiedTimestamp(timestampSource, normalizedQuote, durationSeconds) {
  const headerPattern =
    /^\[((?:\d{1,2}:)?\d{1,2}:\d{2})\s*-\s*(?:\d{1,2}:)?\d{1,2}:\d{2}(?:\s*\|[^\]]*)?\]\s*(.*)$/;
  for (const line of String(timestampSource || '').split(/\r?\n/)) {
    const match = line.trim().match(headerPattern);
    if (!match) continue;
    if (!normalizeEvidenceText(match[2]).includes(normalizedQuote)) continue;
    const validated = withinDuration(match[1], durationSeconds);
    if (validated) return validated;
  }
  return '';
}

/**
 * Accepts only catalogue IDs backed by a verbatim transcript quote.
 * Canonical labels come from Bousla; timing is accepted only from word_info blocks.
 */
export function validateCompassStrategies({
  strategies,
  transcript = '',
  timestampSource = '',
  durationSeconds = 0,
}) {
  if (!Array.isArray(strategies)) return [];
  const transcriptText = normalizeEvidenceText(transcript);
  const seen = new Set();
  const accepted = [];

  for (const raw of strategies) {
    if (!raw || typeof raw !== 'object') continue;
    const compass = getCompassStrategyById(raw.compassId);
    if (!compass) continue;

    const evidenceQuote = String(raw.evidenceQuote || '').trim();
    const normalizedQuote = normalizeEvidenceText(evidenceQuote);
    if (normalizedQuote.length < 8 || !transcriptText.includes(normalizedQuote)) continue;

    const timestamp = findVerifiedTimestamp(
      timestampSource,
      normalizedQuote,
      durationSeconds
    );
    const dedupeKey = `${compass.id}|${normalizedQuote}|${timestamp}`;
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
