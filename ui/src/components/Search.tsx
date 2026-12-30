import { useSignal } from '@preact/signals';
import { Search as SearchIcon } from 'lucide-preact';
import { Fragment } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

import { useEntities, useLists } from '../model';
import { MINIMUM_LENGTH, search } from '../search';
import type { Server } from '../types';

export function Search({ server }: { server: Server | undefined }) {
  const text = useSignal('');
  const open = useSignal(false);
  const active = useSignal(-1);
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      const typing = [event.target as Element | null, document.activeElement].some((element) => ['INPUT', 'SELECT', 'TEXTAREA'].includes(element?.tagName ?? ''));
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || typing) return;
      event.preventDefault();
      input.current?.focus();
    };
    const close = (event: Event) => {
      if (!form.current?.contains(event.target as Node | null)) open.value = false;
    };
    addEventListener('keydown', focus);
    addEventListener('pointerdown', close);
    return () => {
      removeEventListener('keydown', focus);
      removeEventListener('pointerdown', close);
    };
  }, []);
  const clear = () => {
    text.value = '';
    active.value = -1;
  };
  const links = () => [...(form.current?.querySelectorAll<HTMLAnchorElement>('.results a') ?? [])];
  const openFirst = (event: Event) => {
    event.preventDefault();
    const found = links();
    (found[active.value] ?? found[0])?.click();
  };
  // A click on a result takes the focus from the box before it lands, and in some browsers gives it to nothing, so the results close only when the focus moves to something outside the search.
  const leave = (event: FocusEvent) => {
    const next = event.relatedTarget as Node | null;
    if (next && !form.current?.contains(next)) open.value = false;
  };
  const type = (event: Event) => {
    text.value = (event.currentTarget as HTMLInputElement).value;
    open.value = true;
    active.value = -1;
  };
  const steer = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      clear();
      input.current?.blur();
    }
    const count = links().length;
    if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || count === 0) return;
    event.preventDefault();
    active.value = event.key === 'ArrowDown' ? Math.min(active.value + 1, count - 1) : Math.max(active.value - 1, -1);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: the search element is newer than the browsers this supports
    <form ref={form} class="search" role="search" onSubmit={openFirst} onFocusOut={leave}>
      <SearchIcon size={14} aria-hidden="true" />
      <input ref={input} type="search" aria-label="Search" placeholder="Search projections, entities, enums, hooks and fields" autocomplete="off" value={text.value} onInput={type} onFocus={() => (open.value = true)} onKeyDown={steer} aria-activedescendant={active.value < 0 ? undefined : resultId(active.value)} />
      {!text.value && <kbd>/</kbd>}
      {server && <Results server={server} text={open.value ? text.value : ''} active={active.value} onOpen={clear} />}
    </form>
  );
}

function resultId(index: number) {
  return `search-result-${index}`;
}

function Results({ server, text, active, onOpen }: { server: Server; text: string; active: number; onOpen: () => void }) {
  const lists = useLists(server.id);
  const entities = useEntities(server.id);
  useEffect(() => {
    if (active >= 0) document.getElementById(resultId(active))?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);
  if (text.trim().length < MINIMUM_LENGTH) return null;
  const groups = search(server.id, lists.status === 'ready' ? lists.data : undefined, entities.status === 'ready' ? entities.data : undefined, text);
  if (groups.length === 0 && (lists.status === 'loading' || entities.status === 'loading')) return null;
  const before = (group: number) => groups.slice(0, group).reduce((count, { results }) => count + results.length, 0);
  return (
    <div class="results">
      {groups.length === 0 && <div class="none">Nothing matches</div>}
      {groups.map(({ title, results }, group) => (
        <Fragment key={title}>
          <div class="title" aria-hidden="true">
            {title}
          </div>
          <ul aria-label={title}>
            {results.map((result, index) => (
              <li key={String(index)}>
                <a id={resultId(before(group) + index)} class={before(group) + index === active ? 'active' : undefined} href={result.href} onClick={onOpen}>
                  <span class={result.mono ? 'term mono' : 'term'}>{result.label}</span>
                  {result.detail && <span class="detail">{result.detail}</span>}
                </a>
              </li>
            ))}
          </ul>
        </Fragment>
      ))}
    </div>
  );
}
