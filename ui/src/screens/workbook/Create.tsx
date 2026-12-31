import { useSignal } from '@preact/signals';
import { Check, TriangleAlert } from 'lucide-preact';
import { useEffect, useRef } from 'preact/hooks';

import { Notice } from '../../components/Notice';
import { STATUS_LABELS } from '../../releases';
import type { Summary } from './store';

type Props = { summary: Summary; proposeNow: boolean; opener: HTMLElement | undefined; onCreate: (proposed: boolean) => Promise<string | undefined>; onCancel: () => void };

export function Create({ summary, proposeNow, opener, onCreate, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const left = useRef(false);
  const proposed = useSignal(proposeNow && summary.mayPropose);
  const busy = useSignal(false);
  const error = useSignal<string | undefined>(undefined);
  useEffect(() => {
    const shown = dialog.current;
    shown?.showModal();
    return () => {
      left.current = true;
      shown?.close();
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  const cancel = (event: Event) => {
    event.preventDefault();
    if (!busy.value) onCancel();
  };
  const create = async () => {
    busy.value = true;
    error.value = undefined;
    const refusal = await onCreate(proposed.value);
    if (left.current) return;
    busy.value = false;
    error.value = refusal;
  };
  const moment = new Intl.DateTimeFormat(navigator.language, { dateStyle: 'medium', timeStyle: 'short', timeZone: summary.zone });
  return (
    <dialog ref={dialog} class="confirm workbook-create" aria-labelledby="workbook-create-heading" onCancel={cancel} onClose={() => !left.current && onCancel()}>
      <h2 id="workbook-create-heading">Create change set</h2>
      {summary.changeSets.map(({ description, date, time, entities }, index) => (
        <section key={description} aria-labelledby={`workbook-create-change-set-${index}`}>
          <p class="branches">
            <span class="name" id={`workbook-create-change-set-${index}`}>
              {description}
            </span>
            <span>
              {date} {time} {summary.zone}
            </span>
          </p>
          <table class="counts">
            <thead>
              <tr>
                <th scope="col">Entity</th>
                <th scope="col">Added</th>
                <th scope="col">Changed</th>
                <th scope="col">Deleted</th>
              </tr>
            </thead>
            <tbody>
              {entities.map(({ key, title, counts }) => (
                <tr key={key}>
                  <th scope="row">{title}</th>
                  <td>{count(counts.added)}</td>
                  <td>{count(counts.changed)}</td>
                  <td>{count(counts.deleted)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      {summary.later.length > 0 && (
        <table class="later" aria-labelledby="workbook-create-later">
          <caption id="workbook-create-later">
            <TriangleAlert size={14} aria-hidden="true" />
            Re-issued
          </caption>
          <tbody>
            {summary.later.map(({ id, description, effective }) => (
              <tr key={id}>
                <th scope="row">{description}</th>
                <td>{moment.format(new Date(effective))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p class="propose">
        <label>
          <input type="checkbox" class="checkbox checkbox-sm" checked={proposed.value} disabled={busy.value || !summary.mayPropose} onChange={(event) => (proposed.value = event.currentTarget.checked)} />
          Propose now
        </label>
        <output class="badge badge-sm">{proposed.value ? STATUS_LABELS.PROPOSED : STATUS_LABELS.DRAFT}</output>
      </p>
      {error.value && (
        <Notice kind="error" role="alert">
          {error.value}
        </Notice>
      )}
      <div class="actions">
        <button type="button" class="btn btn-sm btn-ghost" disabled={busy.value} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" class="btn btn-sm btn-primary" autofocus disabled={busy.value} onClick={create}>
          <Check size={14} aria-hidden="true" />
          Create
        </button>
      </div>
    </dialog>
  );
}

function count(value: number) {
  return new Intl.NumberFormat(navigator.language).format(value);
}
