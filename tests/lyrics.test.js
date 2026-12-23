'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseLyrics } = require('../src/core/lyrics');

test('parseLyrics returns empty array for empty or non-string input', () => {
  assert.deepEqual(parseLyrics(''), []);
  assert.deepEqual(parseLyrics('   \n\n  '), []);
  assert.deepEqual(parseLyrics(null), []);
  assert.deepEqual(parseLyrics(undefined), []);
});

test('parseLyrics splits slides on blank lines and extracts labels', () => {
  const input = [
    'Verse 1',
    'Amazing grace how sweet the sound',
    'That saved a wretch like me',
    '',
    '[Chorus]',
    'I once was lost',
    'But now am found',
  ].join('\n');

  const slides = parseLyrics(input);
  assert.equal(slides.length, 2);
  assert.equal(slides[0].label, 'Verse 1');
  assert.deepEqual(slides[0].lines, [
    'Amazing grace how sweet the sound',
    'That saved a wretch like me',
  ]);
  assert.equal(slides[1].label, 'Chorus');
  assert.equal(slides[1].text, 'I once was lost\nBut now am found');
});

test('parseLyrics handles CRLF, Tagalog labels, and standalone labels', () => {
  const input = 'Talata 1\r\n\r\nLine one\r\nLine two\r\n\r\nKoro:\r\nChorus line';
  const slides = parseLyrics(input);
  assert.equal(slides.length, 2);
  assert.equal(slides[0].label, 'Talata 1');
  assert.equal(slides[0].text, 'Line one\nLine two');
  assert.equal(slides[1].label, 'Koro');
  assert.equal(slides[1].text, 'Chorus line');
});
