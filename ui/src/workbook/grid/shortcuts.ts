export type Pressed = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'metaKey' | 'ctrlKey' | 'altKey'>;

export type State = 'sheet' | 'editing' | 'choosing' | 'bar' | 'find' | 'replace' | 'box' | 'list';

export type Held = boolean | 'any';

export type Chord = { key: string; shift: Held; alt: Held; mod: Held; other: Held; shown: boolean };

export type Keys = readonly Chord[] | { mac: readonly Chord[]; other: readonly Chord[] };

export type Shortcut = { id: string; does: string; group: string; states: readonly State[]; keys: Keys };

export type Listed = { name: string; rows: { id: ShortcutId; does: string; keys: string[][] }[] };

const ANY = 'any';
const LOOSE = { shift: ANY, alt: ANY, mod: ANY, other: ANY } as const;
const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const EVERYWHERE = ['sheet', 'editing', 'bar', 'find', 'replace'] as const;

function key(key: string, held: Partial<Omit<Chord, 'key'>> = {}): Chord {
  return { key, shift: false, alt: false, mod: false, other: false, shown: true, ...held };
}

function arrows(held: Partial<Omit<Chord, 'key'>> = {}) {
  return ARROWS.map((arrow) => key(arrow, held));
}

function deleting(held: Partial<Omit<Chord, 'key'>>) {
  return { mac: [key('Backspace', held), key('Delete', held)], other: [key('Delete', held), key('Backspace', held)] };
}

export const SHORTCUTS = [
  { id: 'move', does: 'Move', group: 'Moving', states: ['sheet'], keys: arrows() },
  { id: 'edge', does: 'Edge of the data', group: 'Moving', states: ['sheet'], keys: arrows({ mod: true }) },
  { id: 'right', does: 'Right', group: 'Moving', states: ['sheet'], keys: [key('Tab')] },
  { id: 'left', does: 'Left', group: 'Moving', states: ['sheet'], keys: [key('Tab', { shift: true })] },
  { id: 'down', does: 'Down', group: 'Moving', states: ['sheet'], keys: [key('Enter')] },
  { id: 'up', does: 'Up', group: 'Moving', states: ['sheet'], keys: [key('Enter', { shift: true })] },
  { id: 'rowStart', does: 'Start of the row', group: 'Moving', states: ['sheet'], keys: [key('Home')] },
  { id: 'rowEnd', does: 'End of the row', group: 'Moving', states: ['sheet'], keys: [key('End')] },
  { id: 'first', does: 'First cell', group: 'Moving', states: ['sheet'], keys: [key('Home', { mod: true })] },
  { id: 'last', does: 'Last cell', group: 'Moving', states: ['sheet'], keys: [key('End', { mod: true })] },
  { id: 'pageDown', does: 'Page down', group: 'Moving', states: ['sheet'], keys: [key('PageDown')] },
  { id: 'pageUp', does: 'Page up', group: 'Moving', states: ['sheet'], keys: [key('PageUp')] },

  { id: 'extend', does: 'Extend', group: 'Selecting', states: ['sheet'], keys: arrows({ shift: true }) },
  { id: 'extendEdge', does: 'Extend to the edge', group: 'Selecting', states: ['sheet'], keys: arrows({ shift: true, mod: true }) },
  { id: 'extendRowStart', does: 'Extend to row start', group: 'Selecting', states: ['sheet'], keys: [key('Home', { shift: true })] },
  { id: 'extendRowEnd', does: 'Extend to row end', group: 'Selecting', states: ['sheet'], keys: [key('End', { shift: true })] },
  { id: 'extendFirst', does: 'Extend to first cell', group: 'Selecting', states: ['sheet'], keys: [key('Home', { shift: true, mod: true })] },
  { id: 'extendLast', does: 'Extend to last cell', group: 'Selecting', states: ['sheet'], keys: [key('End', { shift: true, mod: true })] },
  { id: 'extendPageDown', does: 'Extend a page down', group: 'Selecting', states: ['sheet'], keys: [key('PageDown', { shift: true })] },
  { id: 'extendPageUp', does: 'Extend a page up', group: 'Selecting', states: ['sheet'], keys: [key('PageUp', { shift: true })] },
  { id: 'all', does: 'Select all', group: 'Selecting', states: ['sheet'], keys: [key('a', { mod: true })] },

  { id: 'edit', does: 'Edit', group: 'Editing', states: ['sheet'], keys: [key('F2', LOOSE)] },
  { id: 'clear', does: 'Clear', group: 'Editing', states: ['sheet'], keys: deleting({ shift: ANY }) },
  { id: 'revert', does: 'Revert', group: 'Editing', states: ['sheet'], keys: deleting({ alt: true }) },
  { id: 'undo', does: 'Undo', group: 'Editing', states: ['sheet'], keys: [key('z', { mod: true })] },
  { id: 'redo', does: 'Redo', group: 'Editing', states: ['sheet'], keys: { mac: [key('z', { mod: true, shift: true }), key('y', { mod: true })], other: [key('y', { mod: true }), key('z', { mod: true, shift: true })] } },
  { id: 'fillDown', does: 'Fill down', group: 'Editing', states: ['sheet'], keys: [key('d', { mod: true })] },
  { id: 'copy', does: 'Copy', group: 'Editing', states: [], keys: [key('c', { mod: true })] },
  { id: 'cut', does: 'Cut', group: 'Editing', states: [], keys: [key('x', { mod: true })] },
  { id: 'paste', does: 'Paste', group: 'Editing', states: [], keys: [key('v', { mod: true })] },

  { id: 'finishDown', does: 'Finish and move down', group: 'Typing in a cell', states: ['editing'], keys: [key('Enter', { mod: ANY, other: ANY })] },
  { id: 'finishUp', does: 'Finish and move up', group: 'Typing in a cell', states: ['editing'], keys: [key('Enter', { shift: true, mod: ANY, other: ANY })] },
  { id: 'finishRight', does: 'Finish and move right', group: 'Typing in a cell', states: ['editing'], keys: [key('Tab', { alt: ANY, mod: ANY, other: ANY })] },
  { id: 'finishLeft', does: 'Finish and move left', group: 'Typing in a cell', states: ['editing'], keys: [key('Tab', { shift: true, alt: ANY, mod: ANY, other: ANY })] },
  { id: 'finish', does: 'Finish and move', group: 'Typing in a cell', states: ['editing'], keys: arrows() },
  { id: 'arrows', does: 'Arrows in the text', group: 'Typing in a cell', states: ['editing'], keys: [key('F2', LOOSE)] },
  { id: 'nextValue', does: 'Next value offered', group: 'Typing in a cell', states: ['choosing'], keys: [key('ArrowDown')] },
  { id: 'previousValue', does: 'Previous value offered', group: 'Typing in a cell', states: ['choosing'], keys: [key('ArrowUp')] },
  { id: 'newLine', does: 'New line', group: 'Typing in a cell', states: ['editing'], keys: [key('Enter', { ...LOOSE, alt: true })] },
  { id: 'cancel', does: 'Cancel', group: 'Typing in a cell', states: ['editing'], keys: [key('Escape', LOOSE)] },

  { id: 'find', does: 'Find', group: 'Find and replace', states: EVERYWHERE, keys: [key('f', { mod: true })] },
  { id: 'replace', does: 'Replace with', group: 'Find and replace', states: EVERYWHERE, keys: { mac: [key('h', { mod: true, shift: true })], other: [key('h', { mod: true })] } },
  { id: 'nextMatch', does: 'Next match', group: 'Find and replace', states: ['find'], keys: [key('Enter', { alt: ANY, mod: ANY, other: ANY })] },
  { id: 'previousMatch', does: 'Previous match', group: 'Find and replace', states: ['find', 'replace'], keys: [key('Enter', { ...LOOSE, shift: true })] },
  { id: 'replaceOne', does: 'Replace', group: 'Find and replace', states: ['replace'], keys: [key('Enter', { alt: ANY, mod: ANY, other: ANY })] },
  { id: 'lookIn', does: 'Columns', group: 'Find and replace', states: ['bar'], keys: [key('ArrowDown', { alt: true })] },
  { id: 'matchCase', does: 'Match case', group: 'Find and replace', states: ['bar'], keys: { mac: [key('c', { other: true })], other: [key('c', { alt: true })] } },
  { id: 'regex', does: 'Regular expression', group: 'Find and replace', states: ['bar'], keys: { mac: [key('r', { other: true })], other: [key('r', { alt: true })] } },
  { id: 'closeFind', does: 'Close find', group: 'Find and replace', states: ['bar', 'find', 'replace'], keys: [key('Escape', LOOSE)] },

  { id: 'save', does: 'Done', group: 'JSON box', states: ['box'], keys: [key('Enter', { ...LOOSE, mod: true }), key('Enter', { ...LOOSE, other: true, shown: false })] },
  { id: 'cancelBox', does: 'Cancel', group: 'JSON box', states: [], keys: [key('Escape')] },

  { id: 'addValue', does: 'Add the value', group: 'List box', states: ['list'], keys: [key('Enter')] },
  { id: 'nextOffer', does: 'Next value offered', group: 'List box', states: ['list'], keys: [key('ArrowRight'), key('ArrowDown')] },
  { id: 'previousOffer', does: 'Previous value offered', group: 'List box', states: ['list'], keys: [key('ArrowLeft'), key('ArrowUp')] },
  { id: 'valueUp', does: 'Move the value up', group: 'List box', states: ['list'], keys: [key('ArrowUp', { alt: true })] },
  { id: 'valueDown', does: 'Move the value down', group: 'List box', states: ['list'], keys: [key('ArrowDown', { alt: true })] },
  { id: 'removeValue', does: 'Remove a value with no text', group: 'List box', states: ['list'], keys: deleting({}) },
  { id: 'saveList', does: 'Done', group: 'List box', states: ['list'], keys: [key('Enter', { ...LOOSE, mod: true }), key('Enter', { ...LOOSE, other: true, shown: false })] },
  { id: 'cancelList', does: 'Cancel', group: 'List box', states: [], keys: [key('Escape')] },

  { id: 'shortcuts', does: 'Keyboard shortcuts', group: 'Help', states: EVERYWHERE, keys: [key('/', { mod: true, shift: ANY }), key('?', { mod: true, shift: ANY, shown: false })] },
] as const satisfies readonly Shortcut[];

export type ShortcutId = (typeof SHORTCUTS)[number]['id'];

const MODIFIERS: { held: 'shift' | 'alt' | 'mod' | 'other'; mac: string; other: string }[] = [
  { held: 'other', mac: '⌃', other: 'Win' },
  { held: 'mod', mac: '', other: 'Ctrl' },
  { held: 'alt', mac: '⌥', other: 'Alt' },
  { held: 'shift', mac: '⇧', other: 'Shift' },
  { held: 'mod', mac: '⌘', other: '' },
];

type Names = { mac: Record<string, string>; other: Record<string, string> };

const NAMED: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', PageDown: 'Page Down', PageUp: 'Page Up', Escape: 'Esc' };
const CAPS: Names = { mac: { Enter: 'Return', Backspace: 'Delete' }, other: { Delete: 'Del' } };
const TIPS: Names = { mac: { Enter: 'Return', Backspace: '⌫' }, other: {} };

function chordsOf({ keys }: Shortcut, mac: boolean): readonly Chord[] {
  if ('mac' in keys) return mac ? keys.mac : keys.other;
  return keys;
}

function fits(held: Held, down: boolean) {
  return held === ANY || held === down;
}

function takes(chord: Chord, event: Pressed, mac: boolean) {
  const named = chord.key.length === 1 ? event.key.toLowerCase() === chord.key : event.key === chord.key;
  return named && fits(chord.shift, event.shiftKey) && fits(chord.alt, event.altKey) && fits(chord.mod, mac ? event.metaKey : event.ctrlKey) && fits(chord.other, mac ? event.ctrlKey : event.metaKey);
}

export function shortcutsFor(state: State, event: Pressed, mac: boolean): ShortcutId[] {
  return SHORTCUTS.filter((shortcut) => (shortcut.states as readonly State[]).includes(state) && chordsOf(shortcut, mac).some((chord) => takes(chord, event, mac))).map(({ id }) => id);
}

export function shortcutFor(state: State, event: Pressed, mac: boolean): ShortcutId | undefined {
  return shortcutsFor(state, event, mac)[0];
}

function capsOf(chord: Chord, mac: boolean, names: Names) {
  const platform = mac ? 'mac' : 'other';
  const held = MODIFIERS.flatMap((modifier) => (chord[modifier.held] === true && modifier[platform] ? [modifier[platform]] : []));
  const named = names[platform][chord.key] ?? NAMED[chord.key] ?? (chord.key.length === 1 ? chord.key.toUpperCase() : chord.key);
  return [...held, named];
}

function drawn(shortcut: Shortcut, mac: boolean, names: Names) {
  const shown = chordsOf(shortcut, mac).filter((chord) => chord.shown);
  const caps = shown.map((chord) => capsOf(chord, mac, names));
  const [first] = caps;
  if (first && shown.length === ARROWS.length && shown.every((chord, index) => chord.key === ARROWS[index])) return [[...first.slice(0, -1), ...caps.map((each) => each.at(-1) as string)]];
  return caps.filter((each, index) => caps.findIndex((other) => other.join(' ') === each.join(' ')) === index);
}

export function listed(mac: boolean): Listed[] {
  const groups: Listed[] = [];
  for (const shortcut of SHORTCUTS) {
    const group = groups.find(({ name }) => name === shortcut.group) ?? groups[groups.push({ name: shortcut.group, rows: [] }) - 1];
    group?.rows.push({ id: shortcut.id, does: shortcut.does, keys: drawn(shortcut, mac, CAPS) });
  }
  return groups;
}

export function written(id: ShortcutId, mac: boolean) {
  const shortcut = SHORTCUTS.find((each) => each.id === id) as Shortcut;
  return (drawn(shortcut, mac, TIPS)[0] ?? []).join(mac ? '' : '+');
}
