import { MOCK_QUESTION_COUNT, MOCK_SECTIONS } from "./interview-config.js";

// The mock interviewer's voice: how it sounds, and the words it says. Most of
// what it says is the same in every interview (the welcome's second half, the
// acknowledgements, the section changes, the sign-off), so those phrases are
// recorded once by scripts/record-interview-voice.mjs and served as static
// files. Only the parts particular to one interview, the greeting with the
// candidate's name and role and the questions themselves, are spoken by the
// speech model as the interview runs.
//
// Plain JavaScript with no Next or server imports, so that script can load it.

export const INTERVIEWER_NAME = "Maya";

// gpt-4o-mini-tts reads plain text naturally and takes a direction for
// delivery; the voice and model can be changed from the environment. A change
// to any of the three makes the recorded phrases stale: they stop being used
// until the script is run again.
export const TTS_MODEL = process.env.OPENAI_TTS_MODEL || "gpt-4o-mini-tts";
export const TTS_VOICE = process.env.OPENAI_TTS_VOICE || "coral";
export const TTS_DIRECTION =
  "You are a warm, professional job interviewer on a video call. Speak clearly and at a calm, measured pace, slightly slower than casual conversation, with natural pauses between sentences. Enunciate every word. Sound encouraging but neutral: never sarcastic, never overly excited.";

export const ACKNOWLEDGEMENTS = [
  "Thank you.",
  "Okay, thanks for that.",
  "Alright.",
  "Got it, thank you.",
  "Thanks.",
];

export const welcomeGreeting = ({ firstName, role, company }) =>
  `Hi${firstName ? ` ${firstName}` : ""}, I'm ${INTERVIEWER_NAME}, and I'll be interviewing you today for the ${role} role${
    company ? ` at ${company}` : ""
  }.`;

export const welcomePlan = (questionCount) =>
  [
    `I'll ask you ${questionCount} questions in ${MOCK_SECTIONS.length} short sections.`,
    "Take a moment to think before you answer, and speak as you would in a real interview. When you've finished an answer, press Done.",
  ].join(" ");

export const sectionIntro = (spoken, first) =>
  first ? `Let's start with ${spoken}.` : `Now let's move on to ${spoken}.`;

export const OUTRO_START = "That was the last question.";
export const outroThanks = (firstName) => `Thank you for your time${firstName ? `, ${firstName}` : ""}.`;
export const OUTRO_END = "Give me a moment while I review your answers.";

/**
 * Every phrase that comes out the same in any interview: what the script
 * records. An interview keeps 10 to 12 of its questions, so the welcome is
 * recorded for each count.
 */
export const sharedVoicePhrases = () => [
  ...[MOCK_QUESTION_COUNT - 2, MOCK_QUESTION_COUNT - 1, MOCK_QUESTION_COUNT].map(welcomePlan),
  ...MOCK_SECTIONS.flatMap(({ spoken }) => [sectionIntro(spoken, true), sectionIntro(spoken, false)]),
  ...ACKNOWLEDGEMENTS,
  OUTRO_START,
  outroThanks(""),
  OUTRO_END,
];
