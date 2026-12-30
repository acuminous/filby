import { describe, expect, it } from 'vitest';

import { actionFor, historyFor, isClearing, isFillDown, isTyping } from '../../../src/workbook/grid/editing';

const NONE = { shiftKey: false, metaKey: false, ctrlKey: false, altKey: false };
const pressed = (key: string, held: Partial<typeof NONE> = {}) => ({ key, ...NONE, ...held });
const typing = { mode: 'enter', offering: false } as const;
const editing = { mode: 'edit', offering: false } as const;

describe('a key that starts an edit', () => {
  it('is any key that types a character, with Shift or without', () => {
    for (const key of ['a', 'Z', '7', ' ', '-', 'é', '{']) expect(isTyping(pressed(key))).toBe(true);
    expect(isTyping(pressed('A', { shiftKey: true }))).toBe(true);
  });

  it('is a dead key or the start of a composition, so that an accent or an input method is not lost', () => {
    expect(isTyping(pressed('Dead', { altKey: true }))).toBe(true);
    expect(isTyping(pressed('Process'))).toBe(true);
  });

  it('is a character typed with Option on macOS or AltGr on Windows', () => {
    expect(isTyping(pressed('ø', { altKey: true }))).toBe(true);
    expect(isTyping(pressed('€', { altKey: true, ctrlKey: true }))).toBe(true);
  });

  it('is not a shortcut or a key that types nothing', () => {
    expect(isTyping(pressed('c', { metaKey: true }))).toBe(false);
    expect(isTyping(pressed('c', { ctrlKey: true }))).toBe(false);
    for (const key of ['Enter', 'Tab', 'Escape', 'F2', 'ArrowDown', 'Shift', 'Delete', 'Backspace']) expect(isTyping(pressed(key))).toBe(false);
  });
});

describe('a key that clears', () => {
  it('is Delete, or Backspace, which is the key marked delete on a Mac', () => {
    expect(isClearing(pressed('Delete'))).toBe(true);
    expect(isClearing(pressed('Backspace'))).toBe(true);
  });

  it('is neither of them with Cmd, Ctrl or Alt, which later issues use', () => {
    for (const held of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }]) expect(isClearing(pressed('Backspace', held))).toBe(false);
    expect(isClearing(pressed('x'))).toBe(false);
  });
});

describe('a key pressed during an edit', () => {
  it('finishes the edit and moves down for Return, and up with Shift', () => {
    expect(actionFor(pressed('Enter'), typing)).toEqual({ type: 'commit', rows: 1, columns: 0 });
    expect(actionFor(pressed('Enter', { shiftKey: true }), editing)).toEqual({ type: 'commit', rows: -1, columns: 0 });
  });

  it('finishes the edit and moves right for Tab, and left with Shift', () => {
    expect(actionFor(pressed('Tab'), editing)).toEqual({ type: 'commit', rows: 0, columns: 1 });
    expect(actionFor(pressed('Tab', { shiftKey: true }), typing)).toEqual({ type: 'commit', rows: 0, columns: -1 });
  });

  it('breaks the line for Return with Alt, which is Option on macOS', () => {
    expect(actionFor(pressed('Enter', { altKey: true }), typing)).toEqual({ type: 'break' });
    expect(actionFor(pressed('Enter', { altKey: true }), editing)).toEqual({ type: 'break' });
  });

  it('cancels for Escape', () => {
    expect(actionFor(pressed('Escape'), typing)).toEqual({ type: 'cancel' });
  });

  it('switches between typing over and editing for F2', () => {
    expect(actionFor(pressed('F2'), typing)).toEqual({ type: 'mode' });
    expect(actionFor(pressed('F2'), editing)).toEqual({ type: 'mode' });
  });

  it('finishes a typed edit and moves for an arrow', () => {
    expect(actionFor(pressed('ArrowDown'), typing)).toEqual({ type: 'commit', rows: 1, columns: 0 });
    expect(actionFor(pressed('ArrowUp'), typing)).toEqual({ type: 'commit', rows: -1, columns: 0 });
    expect(actionFor(pressed('ArrowLeft'), typing)).toEqual({ type: 'commit', rows: 0, columns: -1 });
    expect(actionFor(pressed('ArrowRight'), typing)).toEqual({ type: 'commit', rows: 0, columns: 1 });
  });

  it('leaves an arrow to the text when the value that was there is being edited', () => {
    for (const key of ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']) expect(actionFor(pressed(key), editing)).toBeUndefined();
  });

  it('leaves an arrow with Shift, Alt, Cmd or Ctrl to the text', () => {
    for (const held of [{ shiftKey: true }, { altKey: true }, { metaKey: true }, { ctrlKey: true }]) expect(actionFor(pressed('ArrowLeft', held), typing)).toBeUndefined();
  });

  it('moves through a list of values for the up and down arrows, however the edit began', () => {
    expect(actionFor(pressed('ArrowDown'), { mode: 'enter', offering: true })).toEqual({ type: 'pick', by: 1 });
    expect(actionFor(pressed('ArrowUp'), { mode: 'edit', offering: true })).toEqual({ type: 'pick', by: -1 });
    expect(actionFor(pressed('ArrowRight'), { mode: 'enter', offering: true })).toEqual({ type: 'commit', rows: 0, columns: 1 });
  });

  it('leaves every other key to the text', () => {
    for (const key of ['a', 'Home', 'End', 'Backspace', 'Delete', 'PageDown']) expect(actionFor(pressed(key), typing)).toBeUndefined();
  });
});

describe('the keys for undo and redo', () => {
  it('are Command with Z, and Shift with it or Command with Y to redo, on macOS', () => {
    expect(historyFor(pressed('z', { metaKey: true }), true)).toBe('undo');
    expect(historyFor(pressed('Z', { metaKey: true, shiftKey: true }), true)).toBe('redo');
    expect(historyFor(pressed('y', { metaKey: true }), true)).toBe('redo');
    expect(historyFor(pressed('z', { ctrlKey: true }), true)).toBeUndefined();
  });

  it('are Control with Z, and Shift with it or Control with Y to redo, elsewhere', () => {
    expect(historyFor(pressed('z', { ctrlKey: true }), false)).toBe('undo');
    expect(historyFor(pressed('Z', { ctrlKey: true, shiftKey: true }), false)).toBe('redo');
    expect(historyFor(pressed('y', { ctrlKey: true }), false)).toBe('redo');
    expect(historyFor(pressed('z', { metaKey: true }), false)).toBeUndefined();
  });

  it('are not a letter typed alone, with Alt, or with AltGr', () => {
    for (const mac of [true, false]) {
      expect(historyFor(pressed('z'), mac)).toBeUndefined();
      expect(historyFor(pressed('z', { altKey: true, metaKey: true, ctrlKey: true }), mac)).toBeUndefined();
      expect(historyFor(pressed('z', { altKey: true, ctrlKey: true }), mac)).toBeUndefined();
      expect(historyFor(pressed('a', { metaKey: true, ctrlKey: !mac }), mac)).toBeUndefined();
    }
  });
});

describe('the keys for fill down', () => {
  it('are Command with D on macOS and Control with D elsewhere', () => {
    expect(isFillDown(pressed('d', { metaKey: true }), true)).toBe(true);
    expect(isFillDown(pressed('D', { ctrlKey: true }), false)).toBe(true);
    expect(isFillDown(pressed('d', { ctrlKey: true }), true)).toBe(false);
    expect(isFillDown(pressed('d', { metaKey: true }), false)).toBe(false);
  });

  it('are not a letter typed alone, with Shift, or with Alt', () => {
    expect(isFillDown(pressed('d'), false)).toBe(false);
    expect(isFillDown(pressed('d', { ctrlKey: true, shiftKey: true }), false)).toBe(false);
    expect(isFillDown(pressed('d', { ctrlKey: true, altKey: true }), false)).toBe(false);
  });
});
