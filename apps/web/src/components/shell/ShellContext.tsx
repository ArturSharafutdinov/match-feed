import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

interface ShellState {
  /** Выдвижной ящик с подписками открыт (только на телефоне). */
  sideOpen: boolean;
  setSideOpen: (open: boolean) => void;
  /** Форма новой подписки в боковой колонке раскрыта. */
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
  if (!value) throw new Error('useShell используется вне ShellProvider');
  return value;
}
