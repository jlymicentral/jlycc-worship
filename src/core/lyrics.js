'use strict';

const SECTION_LABEL_RE =
  /^(?:\[?\s*((?:verse|chorus|pre-?chorus|bridge|intro|outro|tag|refrain|ending|interlude|hook|talata|koro|tulay|pangwakas|pambungad)(?:\s+\d+[a-z]?)?)\s*\]?:?)$/i;

/**
 * Parse raw lyrics text into slide objects split by blank lines.
 * Pure function: no side effects, no I/O.
 *
 * @param {string} text
 * @returns {Array<{ label: string, text: string, lines: string[] }>}
 */
function parseLyrics(text) {
  if (typeof text !== 'string') return [];

  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];

  const rawBlocks = normalized.split(/\n[ \t]*\n+/);
  const slides = [];
  let pendingLabel = '';

  for (const block of rawBlocks) {
    const rawLines = block
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    if (rawLines.length === 0) continue;

    let label = pendingLabel;
    pendingLabel = '';
    let bodyLines = rawLines;

    const firstMatch = rawLines[0].match(SECTION_LABEL_RE);
    if (firstMatch) {
      label = normalizeLabel(firstMatch[1]);
      bodyLines = rawLines.slice(1);
    }

    if (bodyLines.length === 0) {
      // Standalone label line before a blank line attaches to next block.
      pendingLabel = label;
      continue;
    }

    slides.push({
      label,
      text: bodyLines.join('\n'),
      lines: bodyLines,
    });
  }

  return slides;
}

function normalizeLabel(raw) {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

module.exports = { parseLyrics };
