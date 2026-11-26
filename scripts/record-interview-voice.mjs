#!/usr/bin/env node
/**
 * Records the phrases every mock interview shares (sharedVoicePhrases in
 * lib/interview-voice.js) as MP3s in public/interview-voice/, and writes
 * lib/interview-voice-clips.json, which maps each phrase to its file. The
 * interview plays these instead of paying the speech model for them every
 * time.
 *
 *   node scripts/record-interview-voice.mjs
 *
 * Run it again after changing a shared phrase, or the interviewer's voice,
 * model or direction; until then the changed phrases are spoken live, as
 * before. Run it with the same OPENAI_TTS_VOICE and OPENAI_TTS_MODEL as
 * production (neither is set by default), since the server only plays
 * recordings made with its own settings. Phrases already recorded with the
 * current settings are kept, and recordings nothing uses any more are deleted.
 *
 * Needs OPENAI_API_KEY, from the environment or .env.local. A full run costs
 * about a cent and is not logged to llm_usage.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CLIP_DIR = join(ROOT, "public", "interview-voice");
const CLIP_URL = "/interview-voice";
const MANIFEST = join(ROOT, "lib", "interview-voice-clips.json");

// .env.local only fills in what the environment doesn't already set.
const envFile = join(ROOT, ".env.local");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!match || process.env[match[1]] !== undefined) continue;
    process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, "$2");
  }
}

// Imported after the environment is loaded: it reads the voice settings.
const { sharedVoicePhrases, TTS_DIRECTION, TTS_MODEL, TTS_VOICE } = await import(
  "../lib/interview-voice.js"
);

const apiKey = process.env.OPENAI_API_KEY;
if (!apiKey) {
  console.error("OPENAI_API_KEY is not set.");
  process.exit(1);
}

// Named after the words and the settings, so a phrase is only recorded again
// when one of them changes.
const fileFor = (text) =>
  `${createHash("sha256")
    .update([TTS_MODEL, TTS_VOICE, TTS_DIRECTION, text].join("\n"))
    .digest("hex")
    .slice(0, 16)}.mp3`;

const speak = async (text) => {
  const response = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: TTS_MODEL,
      voice: TTS_VOICE,
      input: text,
      response_format: "mp3",
      ...(/^tts-1/.test(TTS_MODEL) ? {} : { instructions: TTS_DIRECTION }),
    }),
  });
  if (!response.ok) {
    throw new Error(`Speech request failed: ${response.status} ${await response.text()}`);
  }
  const audio = Buffer.from(await response.arrayBuffer());
  if (!audio.length) throw new Error(`No audio came back for "${text}".`);
  return audio;
};

mkdirSync(CLIP_DIR, { recursive: true });
const clips = {};
let recorded = 0;
for (const text of new Set(sharedVoicePhrases())) {
  const file = fileFor(text);
  if (!existsSync(join(CLIP_DIR, file))) {
    writeFileSync(join(CLIP_DIR, file), await speak(text));
    recorded += 1;
    console.log(`recorded ${file}  ${text}`);
  }
  clips[text] = `${CLIP_URL}/${file}`;
}

const used = new Set(Object.values(clips).map((url) => url.slice(CLIP_URL.length + 1)));
let removed = 0;
for (const file of readdirSync(CLIP_DIR)) {
  if (file.endsWith(".mp3") && !used.has(file)) {
    unlinkSync(join(CLIP_DIR, file));
    removed += 1;
  }
}

writeFileSync(
  MANIFEST,
  `${JSON.stringify({ model: TTS_MODEL, voice: TTS_VOICE, direction: TTS_DIRECTION, clips }, null, 2)}\n`
);
console.log(
  `${Object.keys(clips).length} phrases (${TTS_MODEL}, ${TTS_VOICE}): ${recorded} recorded, ${
    Object.keys(clips).length - recorded
  } already there, ${removed} unused recordings removed.`
);
