// What the adaptive layer hands the pages: generator bias for the trainers, the current tip per piece.

import { useEffect, useState } from 'react';
import { api, type Coach } from '../api';
import { useDataLang } from '../state';

/** Loaded once per page visit and language; pages work without it (null while loading or when the request fails). */
export function useCoach(): Coach | null {
  const [coach, setCoach] = useState<Coach | null>(null);
  const dataLang = useDataLang();
  useEffect(() => {
    let alive = true;
    api.coach().then((c) => alive && setCoach(c), () => {});
    return () => {
      alive = false;
    };
  }, [dataLang]);
  return coach;
}
