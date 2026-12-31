import { describe, expect, it } from 'vitest';

import { actionFor, findingFor, historyFor, isClearing, isEditing, isFillDown, isReverting } from '../../../src/workbook/grid/editing';
import { moveFor } from '../../../src/workbook/grid/selection';
import { type Chord, type Pressed, SHORTCUTS, type Shortcut, type State, listed, shortcutFor, shortcutsFor, written } from '../../../src/workbook/grid/shortcuts';

const PLATFORMS = [true, false];
const STATES: State[] = ['sheet', 'editing', 'choosing', 'bar', 'find', 'replace', 'box', 'list'];
const TABLE: readonly Shortcut[] = SHORTCUTS;
const HANDLED = TABLE.filter(({ states }) => states.length > 0);

const chordsOf = ({ keys }: Shortcut, mac: boolean) => ('mac' in keys ? (mac ? keys.mac : keys.other) : keys);
const pressed = (key: string, held: Partial<Pressed> = {}): Pressed => ({ key, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...held });

function presses(chord: Chord, mac: boolean, ignored: boolean): Pressed {
  const down = (held: Chord['shift']) => (held === 'any' ? ignored : held);
  const [mod, other] = [down(chord.mod), down(chord.other)];
  return { key: chord.key, shiftKey: down(chord.shift), altKey: down(chord.alt), metaKey: mac ? mod : other, ctrlKey: mac ? other : mod };
}

function everyPress() {
  const keys = new Set(TABLE.flatMap((shortcut) => PLATFORMS.flatMap((mac) => chordsOf(shortcut, mac).flatMap(({ key }) => [key, key.toUpperCase()]))));
  return [...keys].flatMap((key) => Array.from({ length: 16 }, (_, mask) => pressed(key, { shiftKey: (mask & 1) > 0, metaKey: (mask & 2) > 0, ctrlKey: (mask & 4) > 0, altKey: (mask & 8) > 0 })));
}

const told = ({ key, shiftKey, metaKey, ctrlKey, altKey }: Pressed) => [shiftKey && 'Shift', metaKey && 'Meta', ctrlKey && 'Ctrl', altKey && 'Alt', key].filter(Boolean).join('+');

describe('the table of shortcuts', () => {
  it('finds every shortcut that has a handler by each of its own keys, on both platforms and in each of its states', () => {
    for (const shortcut of HANDLED) {
      for (const mac of PLATFORMS) {
        for (const chord of chordsOf(shortcut, mac)) {
          for (const ignored of [false, true]) {
            for (const state of shortcut.states) expect(shortcutFor(state, presses(chord, mac, ignored), mac), `${shortcut.id} in ${state} with ${told(presses(chord, mac, ignored))}`).toBe(shortcut.id);
          }
        }
      }
    }
  });

  it('has no two shortcuts in the same state that one press of the keys could mean', () => {
    for (const state of STATES) {
      for (const mac of PLATFORMS) {
        for (const event of everyPress()) expect(shortcutsFor(state, event, mac).length, `${told(event)} in ${state} on ${mac ? 'a Mac' : 'Windows'}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('gives every shortcut its own id and a key to show on both platforms', () => {
    expect(new Set(TABLE.map(({ id }) => id)).size).toBe(TABLE.length);
    for (const mac of PLATFORMS) for (const { rows } of listed(mac)) for (const { id, keys } of rows) expect(keys.flat().length, id).toBeGreaterThan(0);
  });

  it('lists copy, cut and paste, and Escape in the JSON box and the list box, without matching them, because the browser acts on those keys', () => {
    expect(TABLE.filter(({ states }) => states.length === 0).map(({ id }) => id)).toEqual(['copy', 'cut', 'paste', 'cancelBox', 'cancelList']);
    for (const mac of PLATFORMS) for (const state of STATES) expect(shortcutFor(state, pressed('c', { metaKey: mac, ctrlKey: !mac }), mac)).toBeUndefined();
  });
});

describe('the handlers', () => {
  it('act on every shortcut of the sheet, each through one handler', () => {
    for (const shortcut of HANDLED.filter(({ states }) => states.includes('sheet'))) {
      for (const mac of PLATFORMS) {
        for (const chord of chordsOf(shortcut, mac)) {
          const event = presses(chord, mac, false);
          const claims = [moveFor(event, mac), historyFor(event, mac), findingFor(event, mac), isFillDown(event, mac), isClearing(event, mac), isReverting(event, mac), isEditing(event, mac), shortcutFor('sheet', event, mac) === 'shortcuts'];
          expect(claims.filter(Boolean), `${shortcut.id} with ${told(event)}`).toHaveLength(1);
        }
      }
    }
  });

  it('act on every shortcut of a cell being typed in', () => {
    const own = HANDLED.filter(({ states }) => states.includes('editing') || states.includes('choosing')).filter(({ states }) => !states.includes('sheet'));
    expect(own.length).toBeGreaterThan(0);
    for (const shortcut of own) {
      for (const mac of PLATFORMS) {
        for (const chord of chordsOf(shortcut, mac)) expect(actionFor(presses(chord, mac, false), { mode: 'enter', offering: shortcut.states.includes('choosing'), mac }), shortcut.id).toBeDefined();
      }
    }
  });

  it('keep Revert apart from Clear, which the same keys do without Alt', () => {
    for (const mac of PLATFORMS) {
      for (const key of ['Delete', 'Backspace']) {
        expect(isReverting(pressed(key, { altKey: true }), mac)).toBe(true);
        expect(isClearing(pressed(key, { altKey: true }), mac)).toBe(false);
        expect(isReverting(pressed(key), mac)).toBe(false);
        expect(isClearing(pressed(key), mac)).toBe(true);
        expect(isReverting(pressed(key, { altKey: true, ctrlKey: true }), mac)).toBe(false);
        expect(isReverting(pressed(key, { altKey: true, metaKey: true }), mac)).toBe(false);
      }
    }
  });

  it('open the list with the platform key and a slash, however the keyboard types the slash', () => {
    expect(shortcutFor('sheet', pressed('/', { metaKey: true }), true)).toBe('shortcuts');
    expect(shortcutFor('sheet', pressed('/', { ctrlKey: true }), false)).toBe('shortcuts');
    expect(shortcutFor('sheet', pressed('/', { ctrlKey: true, shiftKey: true }), false)).toBe('shortcuts');
    expect(shortcutFor('sheet', pressed('?', { metaKey: true, shiftKey: true }), true)).toBe('shortcuts');
    expect(shortcutFor('sheet', pressed('/', { ctrlKey: true }), true)).toBeUndefined();
    expect(shortcutFor('sheet', pressed('/', { metaKey: true }), false)).toBeUndefined();
    expect(shortcutFor('sheet', pressed('/', { ctrlKey: true, altKey: true }), false)).toBeUndefined();
    expect(shortcutFor('sheet', pressed('/'), false)).toBeUndefined();
    for (const state of ['editing', 'bar', 'find', 'replace'] as const) expect(shortcutFor(state, pressed('/', { ctrlKey: true }), false)).toBe('shortcuts');
    expect(shortcutFor('box', pressed('/', { ctrlKey: true }), false)).toBeUndefined();
  });
});

describe('the keys as written', () => {
  const keysOf = (mac: boolean) => Object.fromEntries(listed(mac).flatMap(({ rows }) => rows.map(({ id, keys }) => [id, keys.map((caps) => caps.join(' ')).join(' or ')])));

  it('are symbols and Mac names on a Mac', () => {
    expect(keysOf(true)).toMatchObject({
      move: '↑ ↓ ← →',
      extendEdge: '⇧ ⌘ ↑ ↓ ← →',
      down: 'Return',
      first: '⌘ Home',
      pageDown: 'Page Down',
      all: '⌘ A',
      clear: 'Delete',
      revert: '⌥ Delete',
      undo: '⌘ Z',
      redo: '⇧ ⌘ Z or ⌘ Y',
      copy: '⌘ C',
      newLine: '⌥ Return',
      cancel: 'Esc',
      replace: '⇧ ⌘ H',
      previousMatch: '⇧ Return',
      save: '⌘ Return',
      cancelBox: 'Esc',
      shortcuts: '⌘ /',
    });
  });

  it('are words on Windows and Linux', () => {
    expect(keysOf(false)).toMatchObject({
      move: '↑ ↓ ← →',
      extendEdge: 'Ctrl Shift ↑ ↓ ← →',
      down: 'Enter',
      first: 'Ctrl Home',
      all: 'Ctrl A',
      clear: 'Del or Backspace',
      revert: 'Alt Del or Alt Backspace',
      undo: 'Ctrl Z',
      redo: 'Ctrl Y or Ctrl Shift Z',
      copy: 'Ctrl C',
      newLine: 'Alt Enter',
      cancel: 'Esc',
      replace: 'Ctrl H',
      previousMatch: 'Shift Enter',
      save: 'Ctrl Enter',
      shortcuts: 'Ctrl /',
    });
  });

  it('are grouped under the state they belong to', () => {
    expect(listed(true).map(({ name }) => name)).toEqual(['Moving', 'Selecting', 'Editing', 'Typing in a cell', 'Find and replace', 'JSON box', 'List box', 'Help']);
  });

  it('are written in one piece for a tooltip', () => {
    expect(written('redo', true)).toBe('⇧⌘Z');
    expect(written('redo', false)).toBe('Ctrl+Y');
    expect(written('revert', true)).toBe('⌥⌫');
    expect(written('clear', true)).toBe('⌫');
    expect(written('clear', false)).toBe('Delete');
    expect(written('revert', false)).toBe('Alt+Delete');
    expect(written('save', true)).toBe('⌘Return');
    expect(written('save', false)).toBe('Ctrl+Enter');
  });
});
