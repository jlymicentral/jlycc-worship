'use strict';

const DEFAULT_THEMES = [
  {
    id: 'classic-dark',
    name: 'Classic Dark',
    bgColor: '#0b1020',
    bgImage: '',
    fontFamily: 'Segoe UI, Inter, Arial, sans-serif',
    fontSize: 56,
    fontColor: '#ffffff',
    textShadow: true,
    align: 'center',
  },
  {
    id: 'royal-blue',
    name: 'Royal Blue',
    bgColor: '#102a5c',
    bgImage: '',
    fontFamily: 'Georgia, Cambria, serif',
    fontSize: 52,
    fontColor: '#f8fafc',
    textShadow: true,
    align: 'center',
  },
  {
    id: 'warm-sanctuary',
    name: 'Warm Sanctuary',
    bgColor: '#2d1b14',
    bgImage: '',
    fontFamily: 'Georgia, serif',
    fontSize: 54,
    fontColor: '#fef3c7',
    textShadow: true,
    align: 'center',
  },
  {
    id: 'clean-light',
    name: 'Clean Light',
    bgColor: '#f8fafc',
    bgImage: '',
    fontFamily: 'Segoe UI, Arial, sans-serif',
    fontSize: 52,
    fontColor: '#0f172a',
    textShadow: false,
    align: 'center',
  },
];

// Both starter hymns are unmistakably public domain.
const STARTER_SONGS = [
  {
    id: 'song-amazing-grace',
    title: 'Amazing Grace',
    author: 'John Newton (1779, Public Domain)',
    lyrics: [
      'Verse 1',
      'Amazing grace! how sweet the sound,',
      'That saved a wretch like me!',
      'I once was lost, but now am found,',
      'Was blind, but now I see.',
      '',
      'Verse 2',
      "'Twas grace that taught my heart to fear,",
      'And grace my fears relieved;',
      'How precious did that grace appear',
      'The hour I first believed!',
      '',
      'Verse 3',
      'Through many dangers, toils and snares,',
      'I have already come;',
      "'Tis grace hath brought me safe thus far,",
      'And grace will lead me home.',
      '',
      'Verse 4',
      "When we've been there ten thousand years,",
      'Bright shining as the sun,',
      "We've no less days to sing God's praise",
      "Than when we've first begun.",
    ].join('\n'),
  },
  {
    id: 'song-doxology',
    title: 'Doxology (Old 100th)',
    author: 'Thomas Ken (1674, Public Domain)',
    lyrics: [
      'Verse 1',
      'Praise God, from whom all blessings flow;',
      'Praise Him, all creatures here below;',
      'Praise Him above, ye heavenly host;',
      'Praise Father, Son, and Holy Ghost. Amen.',
    ].join('\n'),
  },
];

const { cloneDefaultMidiMap } = require('./midi');

const DEFAULT_SETTINGS = {
  themeMode: 'dark',
  layoutMode: 'split',
  accentColor: '#3b82f6',
  activeThemeId: 'classic-dark',
  outputDisplayId: null,
  logoPath: '',
  wsPort: 8780,
  wsEnabled: false,
  wsAllowLan: false,
  wsPreferredInterface: '',
  pairingCode: '',
  recentFiles: [],
  // Phase 1.5 REST API (off by default, localhost only unless allowLan is true)
  apiEnabled: false,
  apiPort: 8790,
  apiAllowLan: false,
  // Phase 1.5 MIDI map
  midiEnabled: true,
  midiMap: cloneDefaultMidiMap(),
  // Phase 1.5 app.jlycc.org read-only connector
  jlyccBaseUrl: '',
  jlyccToken: '',
};

module.exports = { DEFAULT_THEMES, STARTER_SONGS, DEFAULT_SETTINGS };
