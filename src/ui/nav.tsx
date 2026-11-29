// Tiny state-based router that also cooperates with the browser/Android back button via the History API.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'goal'; id: string }
  | { name: 'addGoal' }
  | { name: 'history' }
  | { name: 'achieved' }
  | { name: 'settings' };

export interface Nav {
  route: Route;
  /** Navigate forward (adds a history step). */
  go: (r: Route) => void;
  /** Replace the current screen (no new history step). */
  replace: (r: Route) => void;
  /** Go back, or to the dashboard if there is nowhere to go back to. */
  back: () => void;
}

const HOME: Route = { name: 'home' };
const NAMES = new Set(['home', 'goal', 'addGoal', 'history', 'achieved', 'settings']);

interface HistState {
  bl: Route;
  d: number;
}

function readState(s: unknown): HistState | null {
  const st = s as Partial<HistState> | null;
  if (!st || typeof st !== 'object' || !st.bl || !NAMES.has(st.bl.name)) return null;
  if (st.bl.name === 'goal' && typeof (st.bl as { id?: unknown }).id !== 'string') return null;
  return { bl: st.bl, d: typeof st.d === 'number' ? st.d : 0 };
}

export function useRouter(): Nav {
  const initial = readState(window.history.state);
  const [route, setRoute] = useState<Route>(initial?.bl ?? HOME);
  const depth = useRef(initial?.d ?? 0);

  useEffect(() => {
    if (!readState(window.history.state)) window.history.replaceState({ bl: HOME, d: 0 } satisfies HistState, '');
    const onPop = (e: PopStateEvent) => {
      const st = readState(e.state);
      depth.current = st?.d ?? 0;
      setRoute(st?.bl ?? HOME);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const go = useCallback((r: Route) => {
    depth.current += 1;
    window.history.pushState({ bl: r, d: depth.current } satisfies HistState, '');
    setRoute(r);
    window.scrollTo(0, 0);
  }, []);

  const replace = useCallback((r: Route) => {
    window.history.replaceState({ bl: r, d: depth.current } satisfies HistState, '');
    setRoute(r);
    window.scrollTo(0, 0);
  }, []);

  const back = useCallback(() => {
    if (depth.current > 0) {
      window.history.back();
    } else {
      window.history.replaceState({ bl: HOME, d: 0 } satisfies HistState, '');
      setRoute(HOME);
    }
  }, []);

  return { route, go, replace, back };
}

export const NavContext = createContext<Nav | null>(null);

export function useNav(): Nav {
  const n = useContext(NavContext);
  if (!n) throw new Error('useNav() used outside <NavContext.Provider>');
  return n;
}
