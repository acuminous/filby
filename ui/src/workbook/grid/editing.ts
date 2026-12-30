import type { Pressed } from './selection';

export type Mode = 'enter' | 'edit';

export type Action = { type: 'commit'; rows: number; columns: number } | { type: 'cancel' } | { type: 'break' } | { type: 'pick'; by: 1 | -1 } | { type: 'mode' };

const ARROWS: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

export function isTyping({ key, metaKey, ctrlKey, altKey }: Pressed) {
  if (metaKey || (ctrlKey && !altKey)) return false;
  return key.length === 1 || key === 'Dead' || key === 'Process';
}

export function isClearing({ key, metaKey, ctrlKey, altKey }: Pressed) {
  return (key === 'Delete' || key === 'Backspace') && !metaKey && !ctrlKey && !altKey;
}

export function historyFor({ key, shiftKey, metaKey, ctrlKey, altKey }: Pressed, mac: boolean): 'undo' | 'redo' | undefined {
  if (altKey || (mac ? ctrlKey || !metaKey : metaKey || !ctrlKey)) return undefined;
  const letter = key.toLowerCase();
  if (letter === 'z') return shiftKey ? 'redo' : 'undo';
  return letter === 'y' && !shiftKey ? 'redo' : undefined;
}

export function isFillDown({ key, shiftKey, metaKey, ctrlKey, altKey }: Pressed, mac: boolean) {
  return key.toLowerCase() === 'd' && !shiftKey && !altKey && (mac ? metaKey && !ctrlKey : ctrlKey && !metaKey);
}

export function findingFor({ key, shiftKey, metaKey, ctrlKey, altKey }: Pressed, mac: boolean): 'find' | 'replace' | undefined {
  if (altKey || (mac ? ctrlKey || !metaKey : metaKey || !ctrlKey)) return undefined;
  const letter = key.toLowerCase();
  if (letter === 'f' && !shiftKey) return 'find';
  return letter === 'h' && shiftKey === mac ? 'replace' : undefined;
}

export function actionFor(event: Pressed, { mode, offering }: { mode: Mode; offering: boolean }): Action | undefined {
  const { key, shiftKey, altKey, metaKey, ctrlKey } = event;
  if (key === 'Enter') return altKey ? { type: 'break' } : { type: 'commit', rows: shiftKey ? -1 : 1, columns: 0 };
  if (key === 'Tab') return { type: 'commit', rows: 0, columns: shiftKey ? -1 : 1 };
  if (key === 'Escape') return { type: 'cancel' };
  if (key === 'F2') return { type: 'mode' };
  const arrow = ARROWS[key];
  if (!arrow || shiftKey || altKey || metaKey || ctrlKey) return undefined;
  if (offering && arrow[0] !== 0) return { type: 'pick', by: arrow[0] === 1 ? 1 : -1 };
  return mode === 'enter' ? { type: 'commit', rows: arrow[0], columns: arrow[1] } : undefined;
}
