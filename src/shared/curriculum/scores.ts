// All exercises and pieces of the built-in curriculum, written in the text format of ../parser.ts.
// Only self-written exercises and pieces (CC0) and public-domain melodies in own arrangements.
// The scores live in scores-a.ts (units 1–4), scores-b.ts (units 5–8) and scores-c.ts (units 9–16).

import './scores-a.js';
import './scores-b.js';
import './scores-c.js';
import { registry } from './registry.js';
import type { CurriculumScore } from './types.js';

export const CURRICULUM_SCORES: ReadonlyMap<string, CurriculumScore> = registry;
