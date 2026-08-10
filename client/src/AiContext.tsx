import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from './api';

interface AiState {
  available: boolean;
  loading: boolean;
}

const AiContext = createContext<AiState>({ available: false, loading: true });

/** Knows whether the server has an AI key configured (bonus feature), so the UI can
 *  hide the AI affordances entirely when they would fail. */
export function AiProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AiState>({ available: false, loading: true });

  useEffect(() => {
    api
      .aiStatus()
      .then((s) => setState({ available: s.available, loading: false }))
      .catch(() => setState({ available: false, loading: false }));
  }, []);

  return <AiContext.Provider value={state}>{children}</AiContext.Provider>;
}

export function useAi(): AiState {
  return useContext(AiContext);
}