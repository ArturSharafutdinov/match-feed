import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

interface ShellState {
  /** The subscriptions drawer is open (phones only). */
  sideOpen: boolean;
  setSideOpen: (open: boolean) => void;
  /** The new-subscription form in the sidebar is expanded. */
  composing: boolean;
  setComposing: (open: boolean) => void;
}

const ShellContext = createContext<ShellState | null>(null);

export function ShellProvider({ children }: { children: ReactNode }): JSX.Element {
  const [sideOpen, setSideOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const value = useMemo(
    () => ({ sideOpen, setSideOpen, composing, setComposing }),
    [sideOpen, composing],
  );
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

export function useShell(): ShellState {
  const value = useContext(ShellContext);
  if (!value) throw new Error('useShell must be used inside ShellProvider');
  return value;
}
