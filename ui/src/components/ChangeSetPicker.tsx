import { ArrowDown, ArrowUp, ChevronDown } from 'lucide-preact';
import type { ComponentChildren } from 'preact';

import { usePopover } from '../hooks';
import type { ChangeSet } from '../types';
import { Time } from './Time';

export type PickerChangeSet = Pick<ChangeSet, 'id' | 'effective' | 'description'>;

type Props = { changeSets: PickerChangeSet[]; current: number; live: number | undefined; href: (id: number) => string };

export function ChangeSetPicker({ changeSets, current, live, href }: Props) {
  const { open, anchor } = usePopover<HTMLDivElement>();
  const newestFirst = [...changeSets].sort((a, b) => Date.parse(b.effective) - Date.parse(a.effective) || b.id - a.id);
  const index = newestFirst.findIndex(({ id }) => id === current);
  const shown = newestFirst[index];
  const newer = index > 0 ? newestFirst[index - 1] : undefined;
  const older = shown && newestFirst[index + 1];
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would bring its own border and legend to a control that is drawn as one box
    <div ref={anchor} class="change-set-picker" role="group" aria-label="Change set">
      <Step label="Newer change set" href={newer && href(newer.id)}>
        <ArrowUp size={15} aria-hidden="true" />
      </Step>
      <Step label="Older change set" href={older && href(older.id)}>
        <ArrowDown size={15} aria-hidden="true" />
      </Step>
      <button type="button" class="pick" aria-expanded={open.value} onClick={() => (open.value = !open.value)}>
        <span class="id">#{current}</span>
        {shown && (
          <>
            <b>{shown.description}</b>
            <span class="when">
              <Time iso={shown.effective} />
            </span>
          </>
        )}
        {current === live && <span class="badge badge-sm badge-success badge-soft">live</span>}
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open.value && (
        <ol class="popover" aria-label="Change sets">
          {newestFirst.map((changeSet) => (
            <li key={changeSet.id}>
              <a href={href(changeSet.id)} aria-current={changeSet.id === current ? 'true' : undefined} onClick={() => (open.value = false)}>
                <span class="id">#{changeSet.id}</span>
                <span>{changeSet.description}</span>
                {changeSet.id === live && <span class="badge badge-sm badge-success badge-soft">live</span>}
                <span class="when">
                  <Time iso={changeSet.effective} />
                </span>
              </a>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Step({ label, href, children }: { label: string; href: string | undefined; children: ComponentChildren }) {
  if (href) {
    return (
      <a class="step" href={href} aria-label={label} title={label}>
        {children}
      </a>
    );
  }
  return (
    // biome-ignore lint/a11y/useValidAnchor: an anchor without an address is the disabled form of the link it stands in for
    <a class="step" role="link" aria-label={label} aria-disabled="true">
      {children}
    </a>
  );
}
