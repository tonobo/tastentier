// Images and model choice of the teacher chat: which files are taken, how they are scaled and encoded before
// the upload, and how the model picker reads the server's offer.

import { describe, expect, it } from 'vitest';
import type { ChatModelsResponse } from '../../src/shared/teacherChat';
import { acceptFiles, encodePlan, fitSize, isImageMime, MAX_ATTACHMENTS, MAX_EDGE, PNG_KEEP_BYTES, QUALITY, renameFor } from '../../src/web/teacher/attachments';
import { matchCommands } from '../../src/web/teacher/commands';
import { effectiveEffort, effectiveModel, hasChoice, modelDescription, modelLabel } from '../../src/web/teacher/models';

const f = (name: string, type: string) => ({ name, type });
const MB = 1024 * 1024;

describe('attachments: what is taken', () => {
  it('takes images only, up to four per message', () => {
    expect(MAX_ATTACHMENTS).toBe(4);
    const r = acceptFiles(0, [f('a.png', 'image/png'), f('b.pdf', 'application/pdf'), f('c.jpg', 'image/jpeg'), f('d.heic', 'image/heic')]);
    expect(r.accepted.map((x) => x.name)).toEqual(['a.png', 'c.jpg']);
    expect(r.rejected).toEqual([{ name: 'b.pdf', reason: 'type' }, { name: 'd.heic', reason: 'type' }]);
  });

  it('counts the images already waiting', () => {
    const r = acceptFiles(3, [f('a.png', 'image/png'), f('b.webp', 'image/webp'), f('c.gif', 'image/gif')]);
    expect(r.accepted.map((x) => x.name)).toEqual(['a.png']);
    expect(r.rejected).toEqual([{ name: 'b.webp', reason: 'limit' }, { name: 'c.gif', reason: 'limit' }]);
    expect(acceptFiles(4, [f('a.png', 'image/png')]).accepted).toEqual([]);
  });

  it('knows the four image types', () => {
    expect(['image/png', 'image/jpeg', 'image/webp', 'image/gif'].every(isImageMime)).toBe(true);
    expect(isImageMime('image/svg+xml')).toBe(false);
  });
});

describe('attachments: scaling', () => {
  it('scales the long edge down to 2000 px and never up', () => {
    expect(MAX_EDGE).toBe(2000);
    expect(fitSize(4000, 3000)).toEqual({ width: 2000, height: 1500, scaled: true });
    expect(fitSize(1080, 2400)).toEqual({ width: 900, height: 2000, scaled: true });
    expect(fitSize(2000, 1000)).toEqual({ width: 2000, height: 1000, scaled: false });
    expect(fitSize(800, 600)).toEqual({ width: 800, height: 600, scaled: false });
    expect(fitSize(100000, 1)).toEqual({ width: 2000, height: 1, scaled: true });
  });
});

describe('attachments: encoding', () => {
  it('keeps a screenshot as PNG up to the upload limit, scaled if needed', () => {
    expect(encodePlan({ mime: 'image/png', bytes: 800_000, width: 1920, height: 1080 })).toEqual({ keep: true });
    expect(encodePlan({ mime: 'image/png', bytes: 3 * MB, width: 2880, height: 1800 })).toEqual({ keep: false, mime: 'image/png' });
    expect(encodePlan({ mime: 'image/png', bytes: PNG_KEEP_BYTES, width: 1000, height: 1000 })).toEqual({ keep: true });
  });

  it('re-encodes a big PNG lossy: WebP, or JPEG where the browser cannot write WebP', () => {
    expect(encodePlan({ mime: 'image/png', bytes: 6 * MB, width: 1500, height: 1500 })).toEqual({ keep: false, mime: 'image/webp', quality: QUALITY });
    expect(encodePlan({ mime: 'image/png', bytes: 6 * MB, width: 1500, height: 1500 }, false)).toEqual({ keep: false, mime: 'image/jpeg', quality: 0.85 });
  });

  it('photos stay JPEG at 0.85 when they must shrink; small ones go as they are', () => {
    expect(encodePlan({ mime: 'image/jpeg', bytes: 4 * MB, width: 4032, height: 3024 })).toEqual({ keep: false, mime: 'image/jpeg', quality: 0.85 });
    expect(encodePlan({ mime: 'image/jpeg', bytes: 400_000, width: 1600, height: 1200 })).toEqual({ keep: true });
    expect(encodePlan({ mime: 'image/jpeg', bytes: 7 * MB, width: 1600, height: 1200 })).toEqual({ keep: false, mime: 'image/jpeg', quality: 0.85 });
    expect(encodePlan({ mime: 'image/webp', bytes: 1 * MB, width: 3000, height: 2000 })).toEqual({ keep: false, mime: 'image/webp', quality: 0.85 });
  });

  it('a GIF goes as it is (animation) unless it must shrink', () => {
    expect(encodePlan({ mime: 'image/gif', bytes: 300_000, width: 600, height: 400 })).toEqual({ keep: true });
    expect(encodePlan({ mime: 'image/gif', bytes: 300_000, width: 2400, height: 400 })).toEqual({ keep: false, mime: 'image/png' });
  });

  it('names the file after its encoding', () => {
    expect(renameFor('Bildschirmfoto 2026-12-11.png', 'image/webp')).toBe('Bildschirmfoto 2026-12-11.webp');
    expect(renameFor('IMG_0001.HEIC', 'image/jpeg')).toBe('IMG_0001.jpg');
    expect(renameFor('', 'image/png')).toBe('image.png');
  });
});

const MODELS: ChatModelsResponse = {
  models: [
    { id: 'claude-sonnet', label: 'Sonnet', description: { de: 'Ausgewogen', en: 'Balanced' } },
    { id: 'claude-opus', label: 'Opus', description: { de: 'Am gründlichsten', en: 'Most thorough' } },
  ],
  default: 'claude-sonnet',
  efforts: ['low', 'medium', 'high'],
};

describe('model choice', () => {
  it('the thread’s model if still offered, else the default', () => {
    expect(effectiveModel(MODELS, null)).toBe('claude-sonnet');
    expect(effectiveModel(MODELS, 'claude-opus')).toBe('claude-opus');
    expect(effectiveModel(MODELS, 'claude-retired')).toBe('claude-sonnet');
  });

  it('effort: the chosen one, else medium, else the first offered', () => {
    expect(effectiveEffort(MODELS, 'high')).toBe('high');
    expect(effectiveEffort(MODELS, null)).toBe('medium');
    expect(effectiveEffort({ ...MODELS, efforts: ['low', 'high'] }, null)).toBe('low');
    expect(effectiveEffort({ ...MODELS, efforts: [] }, 'high')).toBeNull();
  });

  it('labels and descriptions in the UI language; unknown ids as they are', () => {
    expect(modelLabel(MODELS, 'claude-opus')).toBe('Opus');
    expect(modelLabel(MODELS, 'claude-old')).toBe('claude-old');
    expect(modelLabel(null, 'x')).toBe('x');
    expect(modelDescription(MODELS, 'claude-opus', 'de')).toBe('Am gründlichsten');
    expect(modelDescription(MODELS, 'claude-opus', 'en')).toBe('Most thorough');
  });

  it('the picker shows only when there is something to choose', () => {
    expect(hasChoice(MODELS)).toBe(true);
    expect(hasChoice({ ...MODELS, models: MODELS.models.slice(0, 1) })).toBe(true);
    expect(hasChoice({ ...MODELS, models: MODELS.models.slice(0, 1), efforts: ['medium'] })).toBe(false);
    expect(hasChoice(null)).toBe(false);
  });

  it('/model is a slash command', () => {
    expect(matchCommands('/m')).toEqual(['model']);
  });
});
