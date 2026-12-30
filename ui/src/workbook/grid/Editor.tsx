import type { Signal } from '@preact/signals';
import type { RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';

import type { Suggest } from '../suggestions';
import { type Column, choicesFor } from '../values';
import type { Box } from './columns';

type Props = {
  area: RefObject<HTMLTextAreaElement | null>;
  on: boolean;
  box: Box;
  column: Column | undefined;
  suggest: Suggest | undefined;
  draft: Signal<string>;
  pick: Signal<number | undefined>;
  refused: Signal<boolean>;
  onKeyDown: (event: KeyboardEvent) => void;
  onInput: () => void;
  onBlur: () => void;
  onMouseDown: () => void;
  onChoose: (option: string) => void;
};

const ROOM = 6;
const SHORTEST = 60;
const BREAKS = /\s+/g;
const STAY = { onMouseDown: (event: MouseEvent) => event.preventDefault() };

export function stretch(area: HTMLTextAreaElement, box: Box) {
  area.style.width = `${box.width + 1}px`;
  area.style.height = 'auto';
  area.style.height = `${Math.max(box.height + 1, area.scrollHeight + 4)}px`;
  if (area.scrollWidth > area.clientWidth) area.style.width = `${area.scrollWidth + 8}px`;
}

function place(list: HTMLElement, area: HTMLElement) {
  list.classList.remove('above', 'end');
  list.style.maxHeight = '';
  const canvas = list.closest('.sheet-canvas');
  const scroller = list.closest('.sheet-scroller');
  if (canvas && scroller) {
    const whole = canvas.getBoundingClientRect();
    const seen = scroller.getBoundingClientRect();
    const edited = area.getBoundingClientRect();
    const head = canvas.querySelector('thead')?.getBoundingClientRect().bottom ?? whole.top;
    const below = Math.min(whole.bottom, seen.top + scroller.clientHeight) - edited.bottom - ROOM;
    const above = edited.top - Math.max(whole.top, head) - ROOM;
    const wanted = list.offsetHeight;
    if (wanted > below && above > below) list.classList.add('above');
    const room = Math.max(below, above);
    if (wanted > room) list.style.maxHeight = `${Math.max(room, SHORTEST)}px`;
    if (list.getBoundingClientRect().right > Math.min(whole.right, seen.left + scroller.clientWidth)) list.classList.add('end');
  }
  const picked = list.querySelector<HTMLElement>('[aria-selected="true"]');
  if (!picked) return;
  if (picked.offsetTop < list.scrollTop) list.scrollTop = picked.offsetTop;
  else if (picked.offsetTop + picked.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = picked.offsetTop + picked.offsetHeight - list.clientHeight;
}

export type Offered = { options: string[]; picked: number; more: number; free: boolean };

export function offeredBy(column: Column | undefined, text: string, pick: number | undefined, suggest?: Suggest): Offered | undefined {
  const choices = column ? choicesFor(column, text) : undefined;
  if (choices) return { options: choices.options, picked: pick ?? choices.picked, more: 0, free: false };
  const suggested = suggest?.(text);
  return suggested && { ...suggested, picked: pick ?? -1, free: true };
}

export function takesArrow(offered: Offered | undefined, key: string) {
  return offered !== undefined && !(offered.free && offered.picked === -1 && key === 'ArrowUp');
}

export function Editor({ area, on, box, column, suggest, draft, pick, refused, onKeyDown, onInput, onBlur, onMouseDown, onChoose }: Props) {
  const offered = on ? offeredBy(column, draft.value, pick.value, suggest) : undefined;
  useLayoutEffect(() => {
    if (on && area.current) stretch(area.current, box);
  }, [on, box.left, box.top, box.width, box.height]);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (list.current && area.current) place(list.current, area.current);
  });
  return (
    <div class={on ? 'sheet-editor on' : 'sheet-editor'} style={{ left: `${box.left}px`, top: `${box.top}px` }}>
      <textarea
        ref={area}
        aria-label={column ? `Edit ${column.name}` : 'Edit'}
        aria-invalid={refused.value ? 'true' : undefined}
        aria-autocomplete={column?.allowed || suggest ? 'list' : undefined}
        rows={1}
        tabIndex={-1}
        spellcheck={false}
        autocomplete="off"
        onKeyDown={onKeyDown}
        onInput={onInput}
        onBlur={onBlur}
        onMouseDown={onMouseDown}
      />
      {offered && (
        <div ref={list} class="sheet-choices" role="listbox" aria-label={column?.name}>
          {offered.options.map((option, index) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the arrow keys and Return choose a value while the text keeps the focus
            <div key={option} role="option" tabIndex={-1} aria-selected={index === offered.picked} {...STAY} onClick={() => onChoose(option)}>
              {option.replace(BREAKS, ' ')}
            </div>
          ))}
          {offered.more > 0 && (
            <div class="more" {...STAY}>
              {offered.more.toLocaleString('en-GB')} more
            </div>
          )}
        </div>
      )}
    </div>
  );
}
