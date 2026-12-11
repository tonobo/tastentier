// The models the learner can choose for a chat thread (GET /teacher/models, PATCH /teacher/threads/:id).
// Background jobs do not use this: they stay on TEACHER_MODEL / TEACHER_MODEL_DEEP.

import type { ChatEffort, ChatModelInfo, ChatModelsResponse } from '../../shared/teacherChat.js';
import type { Config } from '../config.js';

export const DEFAULT_CHAT_MODELS = ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'];
export const CHAT_EFFORTS: ChatEffort[] = ['low', 'medium', 'high'];
export const DEFAULT_EFFORT: ChatEffort = 'medium';

const KNOWN: Record<string, Omit<ChatModelInfo, 'id'>> = {
  'claude-sonnet-5-5': { label: 'Sonnet 5.5', description: { de: 'Schnell und gründlich – für den Alltag', en: 'Fast and thorough – for every day' } },
  'claude-opus-5-5': { label: 'Opus 5.5', description: { de: 'Am gründlichsten – für knifflige Fragen und Pläne', en: 'The most thorough – for tricky questions and plans' } },
  'claude-haiku-5-5': { label: 'Haiku 5.5', description: { de: 'Am schnellsten – für kurze Fragen', en: 'The quickest – for short questions' } },
  'claude-fable-5-2': { label: 'Fable 5.2', description: { de: 'Erzählt anschaulich – für Erklärungen mit Bildern und Geschichten', en: 'Vivid storyteller – for explanations with images and stories' } },
};

/** "claude-foo-5-5" → "Foo 5.5" for a model the catalogue does not know. */
function guessLabel(id: string): string {
  const m = /^claude-([a-z]+)-(\d+)-(\d+)/.exec(id);
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}.${m[3]}` : id;
}

/** The allowed chat models: TEACHER_CHAT_MODELS (default: the list above), always including the default model. */
export function chatModels(config: Pick<Config, 'teacherModel'> & Partial<Pick<Config, 'teacherChatModels'>>): ChatModelsResponse {
  const ids = [...new Set([...(config.teacherChatModels?.length ? config.teacherChatModels : DEFAULT_CHAT_MODELS), config.teacherModel])];
  return {
    models: ids.map((id) => ({ id, ...(KNOWN[id] ?? { label: guessLabel(id), description: { de: id, en: id } }) })),
    default: config.teacherModel,
    efforts: CHAT_EFFORTS,
  };
}
