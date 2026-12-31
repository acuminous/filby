import { ArrowDown, ArrowUp, Plus, X } from 'lucide-preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

import { type Cell, type Item, formatList, readList } from '../values';
import { shortcutFor, written } from './shortcuts';

type Props = { heading: string; type: string; value: Cell; typed?: string; allowed: ReadonlySet<string> | null; mac: boolean; onSave?: (value: Cell) => string | undefined; onClose: () => void };

type Held = { id: number; text: Item };

type Wanted = { id: number } | 'add' | undefined;

const ICON = 14;

export function ListBox({ heading, type, value, typed = '', allowed, mac, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const left = useRef(false);
  const made = useRef(0);
  const wanted = useRef<Wanted>(onSave ? 'add' : undefined);
  const [items, setItems] = useState<Held[]>(() => (value === null ? [] : readList(value)).map((text) => ({ id: made.current++, text })));
  const [empty, setEmpty] = useState(value === null && (typed === '' || allowed !== null));
  const [adding, setAdding] = useState(allowed ? '' : typed);
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const options = allowed ? [...allowed] : [];

  useLayoutEffect(() => {
    const shown = dialog.current;
    shown?.showModal();
    return () => {
      left.current = true;
      shown?.close();
    };
  }, []);

  useLayoutEffect(() => {
    const to = wanted.current;
    wanted.current = undefined;
    if (!to) return;
    const sought = typed.toLowerCase();
    const offered = to === 'add' && allowed ? (options.findIndex((option) => sought !== '' && option.toLowerCase().startsWith(sought)) + 1 || 1) - 1 : 0;
    const found = to === 'add' ? dialog.current?.querySelectorAll<HTMLElement>('[data-add]')[offered] : dialog.current?.querySelector<HTMLElement>(`[data-item="${to.id}"]`);
    found?.focus();
    if (found instanceof HTMLTextAreaElement) found.setSelectionRange(found.value.length, found.value.length);
  });

  const change = (next: Held[], focus?: Wanted) => {
    wanted.current = focus;
    setItems(next);
    setEmpty(false);
    setRefusal(undefined);
  };

  const add = (text: string) => change([...items, { id: made.current++, text }], 'add');

  const addTyped = () => {
    if (adding === '') return;
    add(adding);
    setAdding('');
  };

  const set = (id: number, text: string) => change(items.map((item) => (item.id === id ? { id, text } : item)));

  const move = (at: number, by: 1 | -1) => {
    const [from, to] = [items[at], items[at + by]];
    if (!from || !to) return;
    const next = [...items];
    next[at] = to;
    next[at + by] = from;
    change(next, { id: from.id });
  };

  const remove = (at: number) => {
    const beside = items[at + 1] ?? items[at - 1];
    change(
      items.filter((_, index) => index !== at),
      beside ? { id: beside.id } : 'add',
    );
  };

  const cancel = (event: Event) => {
    event.preventDefault();
    onClose();
  };

  const save = () => {
    const held = adding === '' || allowed ? items : [...items, { id: -1, text: adding }];
    const refused = onSave?.(empty ? null : formatList(held.map(({ text }) => text)));
    if (refused === undefined) onClose();
    else setRefusal(refused);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!onSave || event.isComposing) return;
    const target = event.target instanceof HTMLElement ? event.target : undefined;
    const item = target?.dataset.item;
    const at = item === undefined ? -1 : items.findIndex(({ id }) => id === Number(item));
    const offers = target?.dataset.add !== undefined && allowed ? [...(dialog.current?.querySelectorAll<HTMLElement>('[data-add]') ?? [])] : [];
    const filled = target instanceof HTMLTextAreaElement && target.value !== '';
    const acts: Partial<Record<string, (() => void) | false>> = {
      saveList: save,
      addValue: target instanceof HTMLTextAreaElement && at === -1 ? addTyped : at !== -1 && (() => dialog.current?.querySelector<HTMLElement>('[data-add]')?.focus()),
      valueUp: at !== -1 && (() => move(at, -1)),
      valueDown: at !== -1 && (() => move(at, 1)),
      removeValue: at !== -1 && !filled && (() => remove(at)),
      nextOffer: offers.length > 0 && (() => offers[offers.indexOf(target as HTMLElement) + 1]?.focus()),
      previousOffer: offers.length > 0 && (() => offers[offers.indexOf(target as HTMLElement) - 1]?.focus()),
    };
    const act = acts[shortcutFor('list', event, mac) ?? ''];
    if (!act) return;
    event.preventDefault();
    act();
  };

  return (
    <dialog ref={dialog} class="confirm sheet-box sheet-list-box" aria-labelledby="sheet-list-heading" onCancel={cancel} onClose={() => !left.current && onClose()} onKeyDown={onKeyDown}>
      <h2 id="sheet-list-heading">
        {heading}
        <span class="type">{type}</span>
      </h2>
      <div class="kinds" role="radiogroup" aria-labelledby="sheet-list-heading">
        <label>
          <input type="radio" class="radio radio-xs" name="sheet-list-kind" checked={empty} disabled={!onSave} onChange={() => setEmpty(true)} />
          NULL
        </label>
        <label>
          <input type="radio" class="radio radio-xs" name="sheet-list-kind" checked={!empty} disabled={!onSave} onChange={() => setEmpty(false)} />
          List
          {!empty && <span class="count">{items.length}</span>}
        </label>
      </div>
      {!empty && items.length > 0 && (
        <ol class="values">
          {items.map(({ id, text }, at) => {
            const label = `Value ${at + 1}`;
            return (
              <li key={id}>
                {!onSave || text === null ? (
                  <span class={text === null ? 'value null' : text === '' ? 'value blank' : 'value'} data-item={id} tabIndex={onSave ? 0 : undefined}>
                    {text === null ? 'NULL' : text === '' ? '""' : text}
                  </span>
                ) : allowed ? (
                  <select class="value" data-item={id} aria-label={label} aria-invalid={allowed.has(text) ? undefined : 'true'} value={text} onChange={(event) => set(id, event.currentTarget.value)}>
                    {(allowed.has(text) ? options : [text, ...options]).map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                ) : (
                  <textarea class="value" data-item={id} aria-label={label} rows={text.split('\n').length} placeholder={'""'} spellcheck={false} autocomplete="off" value={text} onInput={(event) => set(id, event.currentTarget.value)} />
                )}
                {onSave && (
                  <span class="tools">
                    <button type="button" class="btn btn-xs btn-square btn-ghost" aria-label={`Move ${label.toLowerCase()} up`} title={`Move up (${written('valueUp', mac)})`} disabled={at === 0} onClick={() => move(at, -1)}>
                      <ArrowUp size={ICON} aria-hidden="true" />
                    </button>
                    <button type="button" class="btn btn-xs btn-square btn-ghost" aria-label={`Move ${label.toLowerCase()} down`} title={`Move down (${written('valueDown', mac)})`} disabled={at === items.length - 1} onClick={() => move(at, 1)}>
                      <ArrowDown size={ICON} aria-hidden="true" />
                    </button>
                    <button type="button" class="btn btn-xs btn-square btn-ghost" aria-label={`Remove ${label.toLowerCase()}`} title="Remove" onClick={() => remove(at)}>
                      <X size={ICON} aria-hidden="true" />
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {onSave && allowed && (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset would draw a frame round the values offered
        <div class="offers" role="group" aria-label="Add">
          {options.map((option) => (
            <button key={option} type="button" class="btn btn-xs" data-add="" onClick={() => add(option)}>
              <Plus size={12} aria-hidden="true" />
              {option}
            </button>
          ))}
        </div>
      )}
      {onSave && !allowed && (
        <div class="adding">
          <textarea
            class="value"
            data-add=""
            aria-label="New value"
            rows={adding.split('\n').length}
            spellcheck={false}
            autocomplete="off"
            value={adding}
            onInput={(event) => {
              setAdding(event.currentTarget.value);
              setEmpty(false);
              setRefusal(undefined);
            }}
          />
          <button type="button" class="btn btn-sm" title={`Add (${written('addValue', mac)})`} disabled={adding === ''} onClick={addTyped}>
            <Plus size={ICON} aria-hidden="true" />
            Add
          </button>
        </div>
      )}
      {refusal !== undefined && (
        <p class="refusal" role="alert">
          {refusal}
        </p>
      )}
      <div class="actions">
        <button type="button" class="btn btn-sm btn-ghost" autofocus={!onSave} onClick={onClose}>
          {onSave ? 'Cancel' : 'Close'}
        </button>
        {onSave && (
          <button type="button" class="btn btn-sm btn-primary" title={`Done (${written('saveList', mac)})`} onClick={save}>
            Done
          </button>
        )}
      </div>
    </dialog>
  );
}
