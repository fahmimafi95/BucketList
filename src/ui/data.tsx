import { createContext, useContext } from 'react';
import type { AppData } from '../hooks';

/** Holds the single `useAppData()` result for the whole tree (one live query instead of one per component). */
export const DataContext = createContext<AppData | null>(null);

export function useData(): AppData {
  const d = useContext(DataContext);
  if (!d) throw new Error('useData() used outside <DataContext.Provider>');
  return d;
}
