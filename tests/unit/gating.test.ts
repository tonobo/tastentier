import { describe, expect, it } from 'vitest';
import { LESSONS } from '../../src/shared/curriculum';
import {
  DRILL_GATES, DRILL_KINDS, completedLessonIds, drillStages, gateText, isDrillUnlocked, lessonStageCap, lockedStages, nextLockedStage, stageStatus, unlockedStageIds, unlockedStages,
} from '../../src/shared/gating';

const order = LESSONS.map((l) => l.id);
/** every lesson up to and including `id`, in curriculum order */
const upTo = (id: string) => order.slice(0, order.indexOf(id) + 1);

describe('trainer gating by lessons', () => {
  it('names an existing lesson for every stage (or null where no lesson exists yet)', () => {
    const ids = new Set(order);
    for (const kind of DRILL_KINDS) {
      const stages = drillStages(kind);
      expect(stages.length).toBeGreaterThan(0);
      expect(new Set(stages.map((s) => s.id)).size).toBe(stages.length);
      for (const s of stages) if (s.requires !== null) expect(ids.has(s.requires), `${kind}/${s.id} requires ${s.requires}`).toBe(true);
    }
    // since the path covers the whole first year, no stage waits for a lesson that does not exist
    expect(DRILL_KINDS.flatMap((k) => drillStages(k)).filter((s) => s.requires === null).map((s) => `${s.kind}/${s.id}`)).toEqual([]);
  });

  it('keeps linear trainers in curriculum order', () => {
    for (const kind of DRILL_KINDS.filter((k) => DRILL_GATES[k].linear)) {
      const idx = drillStages(kind).filter((s) => s.requires).map((s) => order.indexOf(s.requires!));
      expect(idx).toEqual([...idx].sort((a, b) => a - b));
    }
  });

  it('locks every trainer but none of the pages on day one', () => {
    for (const kind of DRILL_KINDS) {
      expect(isDrillUnlocked(kind, []), kind).toBe(false);
      expect(isDrillUnlocked(kind, new Set()), kind).toBe(false);
      expect(unlockedStages(kind, [])).toEqual([]);
      expect(nextLockedStage(kind, [])!.index).toBe(0);
    }
    expect(isDrillUnlocked('unbekannt', [])).toBe(true);
    expect(unlockedStages('unbekannt', [])).toEqual([]);
  });

  it('opens each trainer with its lesson', () => {
    expect(isDrillUnlocked('rhythmus', ['u1-puls'])).toBe(true);
    expect(isDrillUnlocked('noten', upTo('u1-puls'))).toBe(false);
    expect(isDrillUnlocked('noten', ['u2-violinschluessel'])).toBe(true);
    expect(isDrillUnlocked('gehoer', ['u2-schritte'])).toBe(true);
    expect(isDrillUnlocked('blattspiel', ['u2-schritte'])).toBe(true);
    expect(isDrillUnlocked('intervalle', upTo('u2-schritte'))).toBe(false);
    expect(isDrillUnlocked('intervalle', new Set(['u2-terzen']))).toBe(true);
  });

  it('follows the review: bass after u3-bassschluessel, accidentals after u5-fis, ledger lines with their lesson in unit 8', () => {
    const ids = (done: string[]) => unlockedStages('noten', done).map((s) => s.id);
    expect(ids(upTo('u2-stuecke'))).toEqual(['c-lage-violin']);
    expect(ids(upTo('u3-bassschluessel'))).toEqual(['c-lage-violin', 'c-lage-bass']);
    expect(ids(upTo('u5-g-lage'))).not.toContain('vorzeichen');
    expect(ids(upTo('u5-fis'))).toContain('vorzeichen');
    expect(ids(upTo('u7-pedal-klang'))).not.toContain('hilfslinien');
    expect(ids(upTo('u8-dur-aufbau'))).not.toContain('hilfslinien');
    expect(ids(upTo('u8-hilfslinien'))).toContain('hilfslinien');
    expect(ids(upTo('u8-a-moll'))).toContain('hilfslinien');
    // linear: a later lesson alone does not skip the stages before it
    expect(ids(['u3-bassschluessel'])).toEqual([]);
    expect(lessonStageCap('noten', ['u3-bassschluessel'])).toBe(-1);
    expect(lessonStageCap('noten', upTo('u3-bassschluessel'))).toBe(1);
  });

  it('holds rhythm back: eighths after u4-achtel, 3/4 after u4-dreiertakt, dotted quarters after u7-punktiert, sixteenths and syncopation in unit 14', () => {
    const ids = (done: string[]) => unlockedStages('rhythmus', done).map((s) => s.id);
    expect(ids(upTo('u1-puls'))).toEqual(['viertel-halbe', 'ganze']);
    expect(ids(upTo('u3-klaviersystem'))).toEqual(['viertel-halbe', 'ganze']);
    expect(ids(upTo('u4-achtel'))).toEqual(['viertel-halbe', 'ganze', 'achtel']);
    expect(ids(upTo('u4-pausen'))).toContain('pausen');
    expect(ids(upTo('u4-pausen'))).not.toContain('dreiertakt');
    expect(ids(upTo('u4-dreiertakt'))).toContain('dreiertakt');
    expect(ids(upTo('u4-dreiertakt'))).not.toContain('punktiert');
    expect(ids(upTo('u7-punktiert'))).toContain('punktiert');
    // the last level needs both lessons: sixteenths and syncopation
    expect(ids(upTo('u14-sechzehntel'))).not.toContain('synkopen-sechzehntel');
    expect(ids(upTo('u14-synkopen'))).toContain('synkopen-sechzehntel');
    expect(ids(order)).toHaveLength(7);
    expect(nextLockedStage('rhythmus', order)).toBeNull();
    expect(gateText(nextLockedStage('rhythmus', upTo('u7-punktiert'))!)).toBe('wird freigeschaltet mit Lektion „Synkope und Nachschlag“');
    expect(gateText({ requires: null })).toContain('sobald es dazu eine Lektion gibt');
  });

  it('treats intervals as independent building blocks', () => {
    expect([...unlockedStageIds('intervalle', upTo('u2-terzen'))]).toEqual(['sekunde-terz']);
    expect([...unlockedStageIds('intervalle', upTo('u3-bassschluessel'))]).toEqual(['sekunde-terz', 'bass']);
    expect(unlockedStageIds('intervalle', upTo('u5-quarte-quinte')).has('quarte-quinte')).toBe(true);
    expect(unlockedStageIds('intervalle', upTo('u5-stuecke')).has('akkorde')).toBe(false);
    expect(unlockedStageIds('intervalle', upTo('u6-symbole')).has('akkorde-moll')).toBe(true);
    expect([...unlockedStageIds('intervalle', ['u5-quarte-quinte'])]).toEqual(['quarte-quinte']);
    expect(lockedStages('intervalle', upTo('u2-terzen')).map((s) => s.id)).toEqual(['bass', 'quarte-quinte', 'akkorde', 'akkorde-moll', 'sexte-oktave']);
  });

  it('opens sight-reading with one hand in unit 2, both hands in unit 4, ear training with major/minor in unit 8', () => {
    expect([...unlockedStageIds('blattspiel', upTo('u2-stuecke'))]).toEqual(['rechts-schritte', 'terzen']);
    expect(unlockedStageIds('blattspiel', upTo('u3-c-lage-links')).has('links')).toBe(true);
    expect(unlockedStageIds('blattspiel', upTo('u3-klaviersystem')).has('beide')).toBe(false);
    expect(unlockedStageIds('blattspiel', upTo('u4-zusammen')).has('beide')).toBe(true);
    expect(unlockedStageIds('gehoer', upTo('u8-hilfslinien')).has('dur-moll')).toBe(false);
    expect(unlockedStageIds('gehoer', upTo('u8-a-moll')).has('dur-moll')).toBe(true);
  });

  it('combines the stage reached by practice with the lessons', () => {
    // practice is ahead of the lessons: wait for the lesson, never fall back below 0
    expect(stageStatus('noten', 1, upTo('u2-stuecke'))).toMatchObject({ stage: 0, locked: false, waiting: { id: 'c-lage-bass' } });
    expect(stageStatus('noten', 1, upTo('u3-bassschluessel'))).toMatchObject({ stage: 1, locked: false, waiting: null });
    expect(stageStatus('noten', 0, upTo('u8-a-moll'))).toMatchObject({ stage: 0, locked: false, waiting: null });
    expect(stageStatus('noten', 0, [])).toMatchObject({ stage: 0, locked: true, waiting: { id: 'c-lage-violin' } });
    // "Trotzdem öffnen"
    expect(stageStatus('noten', 2, [], true)).toEqual({ stage: 2, locked: false, waiting: null });
    expect(stageStatus('rhythmus', 99, upTo('u8-a-moll'))).toMatchObject({ stage: 5, waiting: { id: 'synkopen-sechzehntel' } });
    expect(stageStatus('rhythmus', 99, order)).toMatchObject({ stage: 6, waiting: null });
  });

  it('says which lesson opens a stage', () => {
    expect(gateText(drillStages('noten')[0])).toBe('wird freigeschaltet mit Lektion „Violinschlüssel und Leitnoten“');
    expect(gateText({ requires: 'gibt-es-nicht' })).toContain('gibt-es-nicht');
  });

  it('reads completed lessons from the app state', () => {
    expect([...completedLessonIds({ a: { completedAt: '2026-01-01T00:00:00Z' }, b: { completedAt: null } })]).toEqual(['a']);
  });
});
