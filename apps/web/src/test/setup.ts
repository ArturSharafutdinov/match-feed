import { vi } from 'vitest';

// The tests cover plain logic and run without a DOM. The language module touches
// these three as soon as it is imported.
vi.stubGlobal('document', { documentElement: { lang: '' } });
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
vi.stubGlobal('navigator', { language: 'en-US' });
