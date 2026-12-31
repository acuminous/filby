import { useSignal } from '@preact/signals';
import { Check, GitPullRequestArrow } from 'lucide-preact';
import { useEffect, useRef } from 'preact/hooks';

import { Notice } from '../../components/Notice';
import type { Summary } from './store';

type Props = { summary: Summary; opener: HTMLElement | undefined; onCreate: (proposed: boolean) => Promise<string | undefined>; onCancel: () => void };

export function Create({ summary, opener, onCreate, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const left = useRef(false);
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
  const create = async (proposed: boolean) => {
    busy.value = true;
    error.value = undefined;
    const refusal = await onCreate(proposed);
    if (left.current) return;
    busy.value = false;
    error.value = refusal;
  };
  const moment = new Intl.DateTimeFormat(navigator.language, { dateStyle: 'medium', timeStyle: 'short', timeZone: summary.zone });
  const { changeSets, later, mayPropose } = summary;
  return (
    <dialog ref={dialog} class="confirm dialogue workbook-create" aria-labelledby="workbook-create-heading" onCancel={cancel} onClose={() => !left.current && onCancel()}>
      <header>
        <h2 id="workbook-create-heading">Create change set</h2>
      </header>
      <div class="body">
        {changeSets.map(({ description, date, time, entities }, index) => (
          <section key={description} class="change-set" aria-labelledby={`workbook-create-change-set-${index}`}>
            <header>
              <p class="branches">
                <span class="name" id={`workbook-create-change-set-${index}`}>
                  {description}
                </span>
                <span>
                  {date} {time} {summary.zone}
                </span>
              </p>
              {changeSets.length > 1 && (
                <span class="position">
                  {index + 1} of {changeSets.length}
                </span>
              )}
            </header>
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
            {index === 0 && later.length > 0 && (
              <table class="later" aria-labelledby="workbook-create-later">
                <caption id="workbook-create-later">{reissued(later.length)}</caption>
                <tbody>
                  {later.map(({ id, description, effective }) => (
                    <tr key={id}>
                      <th scope="row">{description}</th>
                      <td>{moment.format(new Date(effective))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        ))}
        {error.value && (
          <Notice kind="error" role="alert">
            {error.value}
          </Notice>
        )}
      </div>
      <footer class="actions">
        <button type="button" class="btn btn-sm btn-ghost" disabled={busy.value} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" class={mayPropose ? 'btn btn-sm' : 'btn btn-sm btn-primary'} autofocus={!mayPropose} disabled={busy.value} onClick={() => create(false)}>
          <Check size={14} aria-hidden="true" />
          Create
        </button>
        {mayPropose && (
          <button type="button" class="btn btn-sm btn-primary" autofocus disabled={busy.value} onClick={() => create(true)}>
            <GitPullRequestArrow size={14} aria-hidden="true" />
            Create and propose
          </button>
        )}
      </footer>
    </dialog>
  );
}

function count(value: number) {
  return new Intl.NumberFormat(navigator.language).format(value);
}

function reissued(later: number) {
  return `${count(later)} later change ${later === 1 ? 'set' : 'sets'} for the same entities will be re-issued`;
}
