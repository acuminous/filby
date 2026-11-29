import { useSignal } from '@preact/signals';
import { Plus, X } from 'lucide-preact';
import { useEffect, useRef } from 'preact/hooks';

import { type Filter, phrase, words } from '../filters';
import { usePopover } from '../hooks';
import type { ProjectionParameter } from '../types';

type Props = { parameters: ProjectionParameter[]; filters: Filter[]; options: (parameter: ProjectionParameter) => string[] | undefined; onChange: (parameter: ProjectionParameter, values: string[]) => void };

export function Filters({ parameters, filters, options, onChange }: Props) {
  const { open, anchor } = usePopover<HTMLSpanElement>();
  const editing = useSignal<string | undefined>(undefined);
  const edited = open.value ? parameters.find(({ name }) => name === editing.value) : undefined;
  const applied = ({ name }: ProjectionParameter) => filters.find(({ parameter }) => parameter.name === name);
  const show = (name?: string) => {
    editing.value = name;
    open.value = true;
  };
  const toggle = () => {
    if (open.value && !edited) open.value = false;
    else show();
  };
  const change = (parameter: ProjectionParameter, values: string[]) => {
    open.value = false;
    onChange(parameter, values);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would bring its own border and legend to a row of pills
    <div class="filters" role="group" aria-label="Filters">
      <span ref={anchor} class="anchor">
        <button type="button" class="add" aria-expanded={open.value} onClick={toggle}>
          <Plus size={13} aria-hidden="true" />
          Filter
        </button>
        {open.value && !edited && (
          <ul class="popover" aria-label="Parameters">
            {parameters.map((parameter) => (
              <li key={parameter.name}>
                <button type="button" aria-current={applied(parameter) ? 'true' : undefined} onClick={() => show(parameter.name)}>
                  <span class="mono">{parameter.name}</span> <span class="match">{words(parameter.match)}</span>
                  {parameter.field !== parameter.name && ' '}
                  {parameter.field !== parameter.name && <span class="path mono">{parameter.field}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {edited && <Editor key={edited.name} parameter={edited} options={options(edited)} values={applied(edited)?.values ?? []} onApply={(values) => change(edited, values)} />}
      </span>
      {filters.map((filter) => {
        const { name } = filter.parameter;
        const { word, value } = phrase(filter);
        return (
          <span key={name} class="pill">
            <button type="button" class="edit" onClick={() => show(name)}>
              <span class="mono">{name}</span> <span class="match">{word}</span> <b>{value}</b>
            </button>
            <button type="button" class="remove" aria-label={`Remove ${name}`} onClick={() => change(filter.parameter, [])}>
              <X size={12} aria-hidden="true" />
            </button>
          </span>
        );
      })}
    </div>
  );
}

type EditorProps = { parameter: ProjectionParameter; options: string[] | undefined; values: string[]; onApply: (values: string[]) => void };

function Editor({ parameter: { name, match }, options, values, onApply }: EditorProps) {
  const several = match === 'in';
  const draft = useSignal(match === 'range' ? [values[0] ?? '', values[1] ?? ''] : options ? values : several ? [...values, ''] : [values[0] ?? '']);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current?.querySelector<HTMLElement>('input, select')?.focus(), []);
  const set = (index: number, value: string) => {
    const next = draft.value.map((other, position) => (position === index ? value : other));
    draft.value = several && next.at(-1) ? [...next, ''] : next;
  };
  const choose = (option: string) => {
    draft.value = several ? (options ?? []).filter((other) => draft.value.includes(other) !== (other === option)) : [option];
  };
  const apply = (event: Event) => {
    event.preventDefault();
    onApply(draft.value.map((value) => value.trim()));
  };
  const box = (index: number, label: string) => {
    const value = draft.value[index] ?? '';
    const change = (event: Event) => set(index, (event.currentTarget as HTMLInputElement | HTMLSelectElement).value);
    if (!options) return <input key={String(index)} type="text" class="input input-sm" aria-label={label} autocomplete="off" value={value} onInput={change} />;
    return (
      <select key={String(index)} class="select select-sm" aria-label={label} value={value} onChange={change}>
        <option value="" />
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  };
  return (
    <form ref={form} class="popover editor" aria-label={`${name} ${words(match)}`} onSubmit={apply}>
      <div class="head">
        <span class="mono">{name}</span> <span class="match">{words(match)}</span>
      </div>
      {match === 'range' ? (
        <div class="bounds">
          {box(0, 'from')}
          <span class="match">and</span>
          {box(1, 'to')}
        </div>
      ) : options ? (
        <div class="options">
          {options.map((option) =>
            several ? (
              <label key={option}>
                <input type="checkbox" class="checkbox checkbox-xs" checked={draft.value.includes(option)} onChange={() => choose(option)} />
                {option}
              </label>
            ) : (
              <label key={option}>
                <input type="radio" class="radio radio-xs" name={name} checked={draft.value.includes(option)} onChange={() => choose(option)} />
                {option}
              </label>
            ),
          )}
        </div>
      ) : (
        <div class="values">{draft.value.map((_, index) => box(index, name))}</div>
      )}
      <button type="submit" class="btn btn-sm btn-primary btn-block">
        Apply
      </button>
    </form>
  );
}
