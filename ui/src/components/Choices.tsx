import { useSignal } from '@preact/signals';
import { Plus, X } from 'lucide-preact';
import { useEffect, useRef } from 'preact/hooks';

import { type Choice, KINDS, type Kind, type Offered, covered, labelled, listed, settled } from '../choice';
import { usePopover } from '../hooks';

type Props = { projection: string; offered: Offered; choices: Choice[]; refused: (kind: Kind, names: string[]) => boolean; onChange: (kind: Kind, names: string[]) => void };

const LABELS: Record<Kind, string> = { include: 'Include', exclude: 'Exclude' };

export function Choices({ projection, offered, choices, refused, onChange }: Props) {
  const names = (kind: Kind) => listed(offered[kind]).filter((name) => !refused(kind, [name]));
  const { open, anchor } = usePopover<HTMLSpanElement>();
  const editing = useSignal<Kind | undefined>(undefined);
  const edited = open.value ? editing.value : undefined;
  const show = (kind: Kind) => {
    open.value = !(open.value && editing.value === kind);
    editing.value = kind;
  };
  const change = (kind: Kind, names: string[]) => {
    open.value = false;
    onChange(kind, names);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would bring its own border and legend to a row of pills
    <div class="filters" role="group" aria-label="Properties">
      <span ref={anchor} class="anchor choices">
        {choices.length === 0 &&
          KINDS.filter((kind) => names(kind).length > 0).map((kind) => (
            <button key={kind} type="button" class="add" aria-expanded={edited === kind} onClick={() => show(kind)}>
              <Plus size={13} aria-hidden="true" />
              {LABELS[kind]}
            </button>
          ))}
        {choices.map(({ kind, names }) => (
          <span key={kind} class="pill">
            <button type="button" class="edit" aria-expanded={edited === kind} onClick={() => show(kind)}>
              <span class="match">{kind}</span> <b class="mono">{names.map((name) => labelled(name, projection)).join(', ')}</b>
            </button>
            <button type="button" class="remove" aria-label={`Remove ${kind}`} onClick={() => change(kind, [])}>
              <X size={12} aria-hidden="true" />
            </button>
          </span>
        ))}
        {edited && <Editor key={edited} projection={projection} kind={edited} names={names(edited)} refused={(chosen) => refused(edited, chosen)} chosen={choices.find(({ kind }) => kind === edited)?.names ?? []} onApply={(names) => change(edited, names)} />}
      </span>
    </div>
  );
}

type EditorProps = { projection: string; kind: Kind; names: string[]; chosen: string[]; refused: (names: string[]) => boolean; onApply: (names: string[]) => void };

function Editor({ projection, kind, names, chosen, refused, onApply }: EditorProps) {
  const draft = useSignal(settled(names.filter((name) => chosen.includes(name))));
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current?.querySelector<HTMLElement>('input')?.focus(), []);
  const ticked = (name: string) => settled(names.filter((other) => draft.value.includes(other) !== (other === name)));
  const fixed = (name: string) => covered(name, draft.value) || (!draft.value.includes(name) && refused(ticked(name)));
  const apply = (event: Event) => {
    event.preventDefault();
    onApply(draft.value);
  };
  return (
    <form ref={form} class="popover editor" aria-label={kind} onSubmit={apply}>
      <div class="head">
        <span class="match">{kind}</span>
      </div>
      <div class="options">
        {names.map((name) => (
          <label key={name}>
            <input type="checkbox" class="checkbox checkbox-xs" checked={draft.value.includes(name)} disabled={fixed(name)} onChange={() => (draft.value = ticked(name))} />
            <span class="mono">{labelled(name, projection)}</span>
          </label>
        ))}
      </div>
      <button type="submit" class="btn btn-sm btn-primary btn-block">
        Apply
      </button>
    </form>
  );
}
