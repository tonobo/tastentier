// Lesson texts and structure of the curriculum: 16 units for the first year.
// Units 1–8 (units-a.ts, units-b.ts) cover the first four months, units 9–16 (units-c.ts) months 5–12.
//
// German is the reference language; the English texts live in units-a.en.ts, units-b.en.ts and units-c.en.ts
// (keyed by lesson id) and units.en.ts (unit titles).
//
// Rules for authors (checked by tests/unit/curriculum-order.test.ts):
// - A score may only show notation elements that a lesson up to and including its own has listed in
//   `introduces` (unit 1 may also list `preview`: on screen, not read yet, the text says so).
// - A lesson that introduces something shows it in a figure (```noten / ```tastatur) and uses it at once.

import type { Unit } from './types.js';
import { UNITS_A } from './units-a.js';
import { UNITS_B } from './units-b.js';
import { UNITS_C } from './units-c.js';

import { resolveLessonEn } from './build.js';
import { LESSONS_EN, UNITS_EN } from './units.en.js';

export const UNITS: Unit[] = [...UNITS_A, ...UNITS_B, ...UNITS_C];

// English texts (units-*.en.ts) are attached to the same unit and lesson objects: ids, scores and order are shared.
for (const u of UNITS) {
  if (UNITS_EN[u.id]) u.en = UNITS_EN[u.id];
  for (const l of u.lessons) if (LESSONS_EN[l.id]) l.en = resolveLessonEn(l, LESSONS_EN[l.id]);
}
