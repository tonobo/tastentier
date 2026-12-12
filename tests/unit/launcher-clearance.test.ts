// The mascot button of the floating chat keeps clear of on-screen keyboards (src/web/teacher/launcherClearance.ts).

import { describe, expect, it } from 'vitest';
import { launcherLift } from '../../src/web/teacher/launcherClearance';

// a 60 px button in the bottom right corner of a 400 × 800 screen
const base = { left: 328, right: 388, top: 660, bottom: 720 };

describe('launcherLift', () => {
  it('stays in its corner when nothing is in the way', () => {
    expect(launcherLift(base, [])).toEqual({ lift: 0, fits: true });
    // a keyboard further up the page, and one left of the button
    expect(launcherLift(base, [{ left: 0, right: 400, top: 100, bottom: 300 }])).toEqual({ lift: 0, fits: true });
    expect(launcherLift(base, [{ left: 0, right: 300, top: 600, bottom: 800 }])).toEqual({ lift: 0, fits: true });
  });

  it('sits on top of a keyboard docked at the bottom', () => {
    const r = launcherLift(base, [{ left: 0, right: 400, top: 520, bottom: 740 }]);
    // its bottom edge ends 8 px above the keyboard
    expect(r).toEqual({ lift: 720 - (520 - 8), fits: true });
  });

  it('climbs over a second thing right above the first', () => {
    const r = launcherLift(base, [{ left: 0, right: 400, top: 520, bottom: 740 }, { left: 200, right: 400, top: 470, bottom: 515 }]);
    expect(r.lift).toBe(720 - (470 - 8));
    expect(r.fits).toBe(true);
  });

  it('keeps a small gap to a keyboard that only just misses it', () => {
    expect(launcherLift(base, [{ left: 0, right: 400, top: 724, bottom: 800 }]).lift).toBe(720 - (724 - 8));
  });

  it('says so when there is no room above (a keyboard that fills the screen)', () => {
    const r = launcherLift(base, [{ left: 0, right: 400, top: 40, bottom: 800 }]);
    expect(r.fits).toBe(false);
  });
});
