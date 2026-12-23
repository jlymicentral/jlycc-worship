#!/usr/bin/env node
'use strict';

/**
 * Minimal MCP (Model Context Protocol) stdio server for My Worship.
 * Speaks JSON-RPC 2.0 (newline-delimited JSON) over stdin/stdout with zero external deps.
 *
 * Usage:
 *   JLYW_TOKEN=jlyw_... node src/mcp/server.js --api http://127.0.0.1:8790 --token-env JLYW_TOKEN
 *
 * shortcut: minimal JSON-RPC stdio implementation instead of @modelcontextprotocol/sdk so it works offline with zero extra npm deps.
 */

const readline = require('node:readline');

const PROTOCOL_VERSION = '2024-11-05';
const SERVER_INFO = { name: 'my-worship-mcp', version: '1.5.0' };

function parseArgs(argv) {
  let apiUrl = 'http://127.0.0.1:8790';
  let tokenEnv = 'JLYW_TOKEN';
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--api' && argv[i + 1]) {
      apiUrl = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--api=')) {
      apiUrl = arg.slice(6);
    } else if (arg === '--token-env' && argv[i + 1]) {
      tokenEnv = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--token-env=')) {
      tokenEnv = arg.slice(12);
    }
  }
  return { apiUrl: apiUrl.replace(/\/+$/, ''), tokenEnv };
}

const TOOLS = [
  {
    name: 'get_state',
    description: 'Get the current My Worship presentation state (schedule, preview, live, flags, alert, countdown).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_songs',
    description: 'List or search songs in the My Worship library.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Optional search query (title, author, or lyrics).' },
      },
    },
  },
  {
    name: 'add_song',
    description: 'Add a new song to the library.',
    inputSchema: {
      type: 'object',
      required: ['title'],
      properties: {
        title: { type: 'string' },
        author: { type: 'string' },
        lyrics: { type: 'string' },
      },
    },
  },
  {
    name: 'import_songs',
    description: 'Batch import songs from raw lyrics text (songs separated by ---) or an array of song objects.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Batch lyrics text separated by --- lines.' },
        songs: {
          type: 'array',
          items: {
            type: 'object',
            required: ['title'],
            properties: {
              title: { type: 'string' },
              author: { type: 'string' },
              lyrics: { type: 'string' },
            },
          },
        },
      },
    },
  },
  {
    name: 'lookup_scripture',
    description: 'Look up Bible verses and formatted slides (e.g. "John 3:16", "Juan 3:16", "Awit 23").',
    inputSchema: {
      type: 'object',
      required: ['ref'],
      properties: {
        ref: { type: 'string', description: 'Scripture reference.' },
        bible: { type: 'string', description: 'Bible ID (e.g. kjv, adb1905). Default kjv.' },
      },
    },
  },
  {
    name: 'add_scripture_to_schedule',
    description: 'Look up a scripture reference and append it to the current schedule.',
    inputSchema: {
      type: 'object',
      required: ['ref'],
      properties: {
        ref: { type: 'string' },
        bible: { type: 'string', description: 'Bible ID (default kjv).' },
      },
    },
  },
  {
    name: 'get_schedule',
    description: 'Get the current service schedule.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'build_schedule_from_text',
    description: 'Replace the schedule using a title and ordered items (songs and/or scripture refs).',
    inputSchema: {
      type: 'object',
      required: ['items'],
      properties: {
        title: { type: 'string' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            required: ['type'],
            properties: {
              type: { type: 'string', enum: ['song', 'scripture', 'media', 'presentation'] },
              title: { type: 'string' },
              lyrics: { type: 'string' },
              reference: { type: 'string' },
              bibleId: { type: 'string' },
              refId: { type: 'string' },
            },
          },
        },
      },
    },
  },
  {
    name: 'reorder_schedule',
    description: 'Move a schedule item from one index to another.',
    inputSchema: {
      type: 'object',
      required: ['fromIndex', 'toIndex'],
      properties: {
        fromIndex: { type: 'integer', minimum: 0 },
        toIndex: { type: 'integer', minimum: 0 },
      },
    },
  },
  {
    name: 'save_schedule',
    description: 'Save the current schedule to a .jlyw file path.',
    inputSchema: {
      type: 'object',
      properties: { filePath: { type: 'string' } },
    },
  },
  {
    name: 'open_schedule',
    description: 'Open a .jlyw schedule file from disk.',
    inputSchema: {
      type: 'object',
      required: ['filePath'],
      properties: { filePath: { type: 'string' } },
    },
  },
  {
    name: 'list_themes',
    description: 'List available visual themes.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'live_command',
    description: 'Run a live control command: next, prev, nextItem, prevItem, clear, logo, black.',
    inputSchema: {
      type: 'object',
      required: ['cmd'],
      properties: {
        cmd: { type: 'string', enum: ['next', 'prev', 'nextItem', 'prevItem', 'clear', 'logo', 'black'] },
      },
    },
  },
  {
    name: 'go_live',
    description: 'Jump live to a specific schedule itemIndex and slideIndex.',
    inputSchema: {
      type: 'object',
      required: ['itemIndex'],
      properties: {
        itemIndex: { type: 'integer', minimum: 0 },
        slideIndex: { type: 'integer', minimum: 0 },
      },
    },
  },
  {
    name: 'send_alert',
    description: 'Show an alert banner on the live output. Pass empty text to clear.',
    inputSchema: {
      type: 'object',
      required: ['text'],
      properties: { text: { type: 'string' } },
    },
  },
  {
    name: 'start_timer',
    description: 'Start a countdown timer on the live output. Pass 0 minutes to clear.',
    inputSchema: {
      type: 'object',
      required: ['minutes'],
      properties: {
        minutes: { type: 'number', minimum: 0, maximum: 240 },
        label: { type: 'string' },
      },
    },
  },
  {
    name: 'get_displays',
    description: 'List connected displays/monitors.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'set_output_display',
    description: 'Set the output window display by displayId.',
    inputSchema: {
      type: 'object',
      required: ['displayId'],
      properties: { displayId: { type: ['number', 'null'] } },
    },
  },
  {
    name: 'get_midi_map',
    description: 'Get the current MIDI action mapping.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'set_midi_map',
    description: 'Replace the MIDI action mapping.',
    inputSchema: {
      type: 'object',
      required: ['mappings'],
      properties: {
        channel: { type: ['integer', 'null'] },
        mappings: { type: 'object' },
        alertPresets: { type: 'object' },
        timerPresets: { type: 'object' },
      },
    },
  },
  {
    name: 'bootstrap',
    description: 'Idempotent auto-setup: ensure default theme, default MIDI map, pick output display, optionally import a songs folder.',
    inputSchema: {
      type: 'object',
      properties: {
        songsFolder: { type: 'string' },
        preferExternalDisplay: { type: 'boolean' },
      },
    },
  },
  {
    name: 'pull_jlycc_schedule',
    description: 'Pull a read-only service schedule from the configured app.jlycc.org connector.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD' },
        bibleId: { type: 'string' },
        replaceSchedule: { type: 'boolean' },
      },
    },
  },
  {
    name: 'list_marks',
    description: 'List cue-point marks and loop settings for a video (defaults to active live/preview video).',
    inputSchema: {
      type: 'object',
      properties: {
        videoId: { type: 'string', description: 'Media ID or file path.' },
      },
    },
  },
  {
    name: 'add_mark',
    description: 'Add a cue-point mark at a timestamp (seconds) for a video.',
    inputSchema: {
      type: 'object',
      required: ['time'],
      properties: {
        videoId: { type: 'string' },
        time: { type: 'number', minimum: 0 },
        name: { type: 'string', maxLength: 40 },
        duration: { type: 'number', minimum: 0 },
      },
    },
  },
  {
    name: 'jump_to_mark',
    description: 'Jump live or preview video playback to a mark ID.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        videoId: { type: 'string' },
        id: { type: 'string' },
        target: { type: 'string', enum: ['live', 'preview'] },
      },
    },
  },
  {
    name: 'set_loop',
    description: 'Set loop start/end (by mark ID or time in seconds), loopOn toggle, and optional startOffset.',
    inputSchema: {
      type: 'object',
      properties: {
        videoId: { type: 'string' },
        startId: { type: 'string' },
        endId: { type: 'string' },
        startTime: { type: ['number', 'null'], minimum: 0 },
        endTime: { type: ['number', 'null'], minimum: 0 },
        loopOn: { type: 'boolean' },
        startOffset: { type: ['number', 'null'], minimum: 0 },
        duration: { type: 'number', minimum: 0 },
      },
    },
  },
  {
    name: 'delete_mark',
    description: 'Delete a video mark by ID.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        videoId: { type: 'string' },
        id: { type: 'string' },
      },
    },
  },
  {
    name: 'create_share',
    description: 'Create a presenter share link for selected collections or schedule items (operator only).',
    inputSchema: {
      type: 'object',
      properties: {
        label: { type: 'string' },
        collectionIds: { type: 'array', items: { type: 'string' } },
        itemIds: { type: 'array', items: { type: 'string' } },
        requireRequest: { type: 'boolean' },
      },
    },
  },
  {
    name: 'list_shares',
    description: 'List active and expired presenter share links (operator only).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'revoke_share',
    description: 'Revoke a presenter share link immediately (operator only).',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'string' } },
    },
  },
  {
    name: 'handover_share',
    description: 'Hand over or take back live slide control for a presenter share link (operator only).',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string' },
        active: { type: 'boolean' },
      },
    },
  },
];

async function apiRequest({ apiUrl, token, method, path, body }) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${apiUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { ok: false, raw: text };
  }
  return { status: res.status, ok: res.ok, data: json };
}

async function callTool(name, args, cfg) {
  const a = args && typeof args === 'object' ? args : {};
  const token = process.env[cfg.tokenEnv] || '';
  const req = (method, path, body) => apiRequest({ apiUrl: cfg.apiUrl, token, method, path, body });

  switch (name) {
    case 'get_state':
      return req('GET', '/state');
    case 'list_songs': {
      const qs = a.q ? `?q=${encodeURIComponent(a.q)}` : '';
      return req('GET', `/songs${qs}`);
    }
    case 'add_song':
      return req('POST', '/songs', { title: a.title, author: a.author || '', lyrics: a.lyrics || '' });
    case 'import_songs':
      return req('POST', '/songs/import', a.text ? { text: a.text } : { songs: a.songs || [] });
    case 'lookup_scripture': {
      const qs = `?ref=${encodeURIComponent(a.ref || '')}&bible=${encodeURIComponent(a.bible || 'kjv')}`;
      return req('GET', `/scripture${qs}`);
    }
    case 'add_scripture_to_schedule':
      return req('POST', '/schedule/items', {
        type: 'scripture',
        reference: a.ref || '',
        bibleId: a.bible || 'kjv',
      });
    case 'get_schedule':
      return req('GET', '/schedule');
    case 'build_schedule_from_text':
      return req('PUT', '/schedule', { title: a.title || 'Sunday Service', items: a.items || [] });
    case 'reorder_schedule':
      return req('POST', '/schedule/reorder', { fromIndex: a.fromIndex, toIndex: a.toIndex });
    case 'save_schedule':
      return req('POST', '/schedule/save', { filePath: a.filePath || '' });
    case 'open_schedule':
      return req('POST', '/schedule/open', { filePath: a.filePath || '' });
    case 'list_themes':
      return req('GET', '/themes');
    case 'live_command': {
      const allowed = new Set(['next', 'prev', 'nextItem', 'prevItem', 'clear', 'logo', 'black']);
      if (!allowed.has(a.cmd)) {
        return { status: 400, ok: false, data: { ok: false, error: `Invalid live command: ${a.cmd}` } };
      }
      return req('POST', `/live/${a.cmd}`, {});
    }
    case 'go_live':
      return req('POST', '/live/goto', { itemIndex: a.itemIndex, slideIndex: a.slideIndex || 0 });
    case 'send_alert':
      return req('POST', '/alert', { text: a.text || '' });
    case 'start_timer':
      return req('POST', '/timer', { minutes: a.minutes, label: a.label || '' });
    case 'get_displays':
      return req('GET', '/settings/displays');
    case 'set_output_display':
      return req('PUT', '/settings/output-display', { displayId: a.displayId });
    case 'get_midi_map':
      return req('GET', '/midi/map');
    case 'set_midi_map':
      return req('PUT', '/midi/map', a);
    case 'bootstrap':
      return req('POST', '/setup/bootstrap', a);
    case 'pull_jlycc_schedule':
      return req('POST', '/connectors/jlycc/pull', a);
    case 'list_marks': {
      const qs = a.videoId ? `?videoId=${encodeURIComponent(a.videoId)}` : '';
      return req('GET', `/marks${qs}`);
    }
    case 'add_mark':
      return req('POST', '/marks', a);
    case 'jump_to_mark':
      return req('POST', '/marks/jump', { videoId: a.videoId || '', id: a.id, target: a.target || 'live' });
    case 'set_loop':
      return req('PUT', '/marks/loop', a);
    case 'delete_mark': {
      const qs = a.videoId ? `?videoId=${encodeURIComponent(a.videoId)}` : '';
      return req('DELETE', `/marks/${encodeURIComponent(a.id || '')}${qs}`);
    }
    case 'create_share':
      return req('POST', '/shares', {
        label: a.label || '',
        collectionIds: a.collectionIds || [],
        itemIds: a.itemIds || [],
        requireRequest: Boolean(a.requireRequest),
      });
    case 'list_shares':
      return req('GET', '/shares');
    case 'revoke_share':
      return req('DELETE', `/shares/${encodeURIComponent(a.id || '')}`);
    case 'handover_share':
      return req('POST', `/shares/${encodeURIComponent(a.id || '')}/handover`, {
        active: a.active !== undefined ? Boolean(a.active) : true,
      });
    default:
      return { status: 404, ok: false, data: { ok: false, error: `Unknown tool: ${name}` } };
  }
}

function writeMessage(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function startMcpServer(cfg) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      writeMessage({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }

    const { id, method, params } = msg;
    const isNotification = id === undefined || id === null;

    if (method === 'notifications/initialized' || method === 'initialized') {
      return;
    }

    try {
      if (method === 'initialize') {
        writeMessage({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: SERVER_INFO,
          },
        });
        return;
      }

      if (method === 'ping') {
        writeMessage({ jsonrpc: '2.0', id, result: {} });
        return;
      }

      if (method === 'tools/list') {
        writeMessage({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
        return;
      }

      if (method === 'tools/call') {
        const name = params && params.name;
        const args = (params && params.arguments) || {};
        const res = await callTool(name, args, cfg);
        writeMessage({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(res.data, null, 2) }],
            isError: !res.ok,
          },
        });
        return;
      }

      if (!isNotification) {
        writeMessage({
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${method}` },
        });
      }
    } catch (err) {
      if (!isNotification) {
        writeMessage({
          jsonrpc: '2.0',
          id,
          error: { code: -32603, message: err.message || 'Internal error' },
        });
      }
    }
  });
}

if (require.main === module) {
  startMcpServer(parseArgs(process.argv.slice(2)));
}

module.exports = { TOOLS, parseArgs, callTool };
