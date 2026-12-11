// Model and effort choice of a chat: what the picker shows for a thread's choice and the server's offer.

import type { ChatEffort, ChatModelsResponse } from '../../shared/teacherChat';
import type { Lang } from '../../shared/i18n/core';

/** The model that answers next: the thread's choice if the server still offers it, else the default. */
export function effectiveModel(models: ChatModelsResponse, chosen: string | null): string {
  return chosen && models.models.some((m) => m.id === chosen) ? chosen : models.default;
}

/** Readable name of a model id; unknown ids (an older answer, a model no longer offered) show as they are. */
export function modelLabel(models: ChatModelsResponse | null, id: string): string {
  return models?.models.find((m) => m.id === id)?.label ?? id;
}

export function modelDescription(models: ChatModelsResponse, id: string, lang: Lang): string {
  return models.models.find((m) => m.id === id)?.description[lang] ?? '';
}

/** The effort used when the thread has none chosen: medium if offered, else the first one. */
export function effectiveEffort(models: ChatModelsResponse, chosen: ChatEffort | null): ChatEffort | null {
  if (chosen && models.efforts.includes(chosen)) return chosen;
  return models.efforts.includes('medium') ? 'medium' : (models.efforts[0] ?? null);
}

/** Whether the picker is worth showing: more than one model or a choice of effort. */
export function hasChoice(models: ChatModelsResponse | null): models is ChatModelsResponse {
  return !!models && (models.models.length > 1 || models.efforts.length > 1);
}
