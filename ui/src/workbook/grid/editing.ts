import { type Pressed, type ShortcutId, type State, shortcutFor } from './shortcuts';

export type Mode = 'enter' | 'edit';

export type Action = { type: 'commit'; rows: number; columns: number } | { type: 'cancel' } | { type: 'break' } | { type: 'pick'; by: 1 | -1 } | { type: 'mode' };

const ARROWS: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

export function isTyping({ key, metaKey, ctrlKey, altKey }: Pressed) {
  if (metaKey || (ctrlKey && !altKey)) return false;
  return key.length === 1 || key === 'Dead' || key === 'Process';
}

export function isClearing(event: Pressed, mac = false) {
  return shortcutFor('sheet', event, mac) === 'clear';
}

export function isReverting(event: Pressed, mac: boolean) {
  return shortcutFor('sheet', event, mac) === 'revert';
}

export function isEditing(event: Pressed, mac: boolean) {
  return shortcutFor('sheet', event, mac) === 'edit';
}

export function historyFor(event: Pressed, mac: boolean): 'undo' | 'redo' | undefined {
  const pressed = shortcutFor('sheet', event, mac);
  return pressed === 'undo' || pressed === 'redo' ? pressed : undefined;
}

export function isFillDown(event: Pressed, mac: boolean) {
  return shortcutFor('sheet', event, mac) === 'fillDown';
}

export function findingFor(event: Pressed, mac: boolean, state: State = 'sheet'): 'find' | 'replace' | undefined {
  const pressed = shortcutFor(state, event, mac);
  return pressed === 'find' || pressed === 'replace' ? pressed : undefined;
}

const ACTIONS: Partial<Record<ShortcutId, (key: string, mode: Mode) => Action | undefined>> = {
  finishDown: () => ({ type: 'commit', rows: 1, columns: 0 }),
  finishUp: () => ({ type: 'commit', rows: -1, columns: 0 }),
  finishRight: () => ({ type: 'commit', rows: 0, columns: 1 }),
  finishLeft: () => ({ type: 'commit', rows: 0, columns: -1 }),
  finish: (key, mode) => {
    const [rows, columns] = ARROWS[key] as [number, number];
    return mode === 'enter' ? { type: 'commit', rows, columns } : undefined;
  },
  newLine: () => ({ type: 'break' }),
  cancel: () => ({ type: 'cancel' }),
  arrows: () => ({ type: 'mode' }),
  nextValue: () => ({ type: 'pick', by: 1 }),
  previousValue: () => ({ type: 'pick', by: -1 }),
};

export function actionFor(event: Pressed, { mode, offering, mac = false }: { mode: Mode; offering: boolean; mac?: boolean }): Action | undefined {
  const pressed = (offering ? shortcutFor('choosing', event, mac) : undefined) ?? shortcutFor('editing', event, mac);
  return pressed && ACTIONS[pressed]?.(event.key, mode);
}
