'use strict';

const fs = require('node:fs');
const path = require('node:path');

const songSlides = require('./song-slides/handler');
const scriptureFinder = require('./scripture-finder/handler');
const announcementWriter = require('./announcement-writer/handler');
const lyricTranslate = require('./lyric-translate/handler');
const servicePlanner = require('./service-planner/handler');

const SKILL_DEFS = [
  { id: 'song-slides', label: 'Song Slides Formatter', mod: songSlides },
  { id: 'scripture-finder', label: 'Scripture Finder', mod: scriptureFinder },
  { id: 'announcement-writer', label: 'Announcement Writer', mod: announcementWriter },
  { id: 'lyric-translate', label: 'Lyric Translator', mod: lyricTranslate },
  { id: 'service-planner', label: 'Service Planner', mod: servicePlanner },
];

const SKILLS = new Map(
  SKILL_DEFS.map((def) => [
    def.id,
    {
      id: def.id,
      label: def.label,
      promptPath: path.join(__dirname, def.id, 'SKILL.md'),
      ...def.mod,
    },
  ])
);

function parseModelJson(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: 'Model returned empty output.' };
  }
  let cleaned = rawText.trim();
  const fence = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) cleaned = fence[1].trim();
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return { ok: false, error: 'Model output is not valid JSON.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Model output must be a JSON object.' };
  }
  return { ok: true, value: parsed };
}

function getSkill(skillId) {
  return SKILLS.get(String(skillId || '').trim()) || null;
}

function listSkills() {
  return SKILL_DEFS.map((d) => ({ id: d.id, label: d.label }));
}

function loadSkillPrompt(skill) {
  return fs.readFileSync(skill.promptPath, 'utf8');
}

const MAX_SKILL_INPUT_CHARS = 16000;

async function runSkill({ skillId, input, aiClient, commands }) {
  const skill = getSkill(skillId);
  if (!skill) return { ok: false, error: `Unknown AI skill: "${skillId}".` };
  if (!aiClient || !aiClient.getStatus().connected) {
    return { ok: false, error: 'AI is not connected. Add a service-account JSON in Settings > AI Quick Connect.' };
  }

  const rawText = typeof input === 'string' ? input : (input && typeof input === 'object' && typeof input.text === 'string' ? input.text : '');
  if (rawText.length > MAX_SKILL_INPUT_CHARS) {
    return { ok: false, error: `Input exceeds ${MAX_SKILL_INPUT_CHARS} character limit.` };
  }

  const userPrompt = skill.buildPrompt(input, commands);
  if (!userPrompt || typeof userPrompt !== 'string' || !userPrompt.trim()) {
    return { ok: false, error: 'Input is required for this skill.' };
  }

  const systemInstruction = loadSkillPrompt(skill);
  const res = await aiClient.generateContent({
    prompt: userPrompt,
    systemInstruction,
    temperature: 0.2,
    responseMimeType: 'application/json',
  });

  const parsed = parseModelJson(res.text);
  if (!parsed.ok) return parsed;

  const validated = skill.validate(parsed.value, { input, commands });
  if (!validated.ok) return validated;

  return {
    ok: true,
    skillId: skill.id,
    label: skill.label,
    preview: validated.preview,
  };
}

function applySkillPreview({ skillId, preview, commands }) {
  const skill = getSkill(skillId);
  if (!skill) return { ok: false, error: `Unknown AI skill: "${skillId}".` };
  const validated = skill.validate(preview, { commands });
  if (!validated.ok) return validated;
  return skill.apply(validated.preview, commands);
}

module.exports = {
  parseModelJson,
  getSkill,
  listSkills,
  runSkill,
  applySkillPreview,
};
