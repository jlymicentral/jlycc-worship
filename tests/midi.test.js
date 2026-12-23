'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_MIDI_MAP,
  cloneDefaultMidiMap,
  resolveMidi,
  validateMidiMap,
  formatMidiBinding,
} = require('../src/core/midi');

test('resolveMidi resolves default Note-On messages starting at C3', () => {
  assert.equal(resolveMidi(DEFAULT_MIDI_MAP, [0x90, 48, 100]), 'prev');
  assert.equal(resolveMidi(DEFAULT_MIDI_MAP, [0x90, 50, 127]), 'next');
  assert.equal(resolveMidi(DEFAULT_MIDI_MAP, [0x90, 52, 64]), 'prevItem');
  assert.equal(resolveMidi(DEFAULT_MIDI_MAP, [0x90, 53, 64]), 'nextItem');
  assert.equal(resolveMidi(DEFAULT_MIDI_MAP, [0x90, 55, 64]), 'clear');
  assert.equal(resolveMidi(DEFAULT_MIDI_MAP, [0x90, 57, 64]), 'logo');
  assert.equal(resolveMidi(DEFAULT_MIDI_MAP, [0x90, 59, 64]), 'black');
  assert.equal(resolveMidi(DEFAULT_MIDI_MAP, [0x90, 60, 64]), 'alert(1)');
  assert.equal(resolveMidi(DEFAULT_MIDI_MAP, [0x90, 62, 64]), 'timer(1)');
});

test('resolveMidi ignores note-off, velocity 0, wrong channel, and unbound notes', () => {
  assert.equal(resolveMidi(DEFAULT_MIDI_MAP, [0x90, 50, 0]), null); // velocity 0 = note off
  assert.equal(resolveMidi(DEFAULT_MIDI_MAP, [0x80, 50, 64]), null); // note off
  assert.equal(resolveMidi(DEFAULT_MIDI_MAP, [0x91, 50, 100]), null); // channel 2 vs channel 1
  assert.equal(resolveMidi(DEFAULT_MIDI_MAP, [0x90, 99, 100]), null); // unmapped note
  assert.equal(resolveMidi(DEFAULT_MIDI_MAP, null), null);
  assert.equal(resolveMidi(DEFAULT_MIDI_MAP, [0x90]), null);
});

test('resolveMidi supports CC bindings and omni channel', () => {
  const customMap = {
    channel: null,
    mappings: {
      next: { type: 'cc', number: 64, channel: null },
      'alert(2)': { type: 'noteon', number: 70, channel: 2 },
    },
  };
  assert.equal(resolveMidi(customMap, [0xb5, 64, 127]), 'next');
  assert.equal(resolveMidi(customMap, [0xb0, 64, 0]), null);
  assert.equal(resolveMidi(customMap, { type: 'noteon', number: 70, channel: 2, value: 90 }), 'alert(2)');
  assert.equal(resolveMidi(customMap, { type: 'noteon', number: 70, channel: 0, value: 90 }), null);
});

test('validateMidiMap validates and rejects invalid bindings', () => {
  const ok = validateMidiMap(cloneDefaultMidiMap());
  assert.equal(ok.ok, true);
  assert.equal(ok.value.mappings.next.number, 50);

  const badAction = validateMidiMap({ channel: 0, mappings: { explode: { type: 'noteon', number: 60 } } });
  assert.equal(badAction.ok, false);

  const badNum = validateMidiMap({ channel: 0, mappings: { next: { type: 'noteon', number: 200 } } });
  assert.equal(badNum.ok, false);

  const badChan = validateMidiMap({ channel: 99, mappings: {} });
  assert.equal(badChan.ok, false);

  assert.match(formatMidiBinding({ type: 'noteon', number: 48, channel: 0 }), /C3/);
  assert.match(formatMidiBinding({ type: 'cc', number: 64, channel: null }), /CC 64 \(Omni\)/);
  assert.equal(formatMidiBinding(null), 'Unbound');
});
