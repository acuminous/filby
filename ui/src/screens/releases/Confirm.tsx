import { Check, GitMerge, GitPullRequestArrow, Undo2 } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

import { Notice } from '../../components/Notice';
import { Loading } from '../../components/Status';
import type { Verb } from './actions';

export const VERBS = {
  propose: { label: 'Propose', Icon: GitPullRequestArrow },
  approve: { label: 'Approve', Icon: Check },
  merge: { label: 'Merge', Icon: GitMerge },
  withdraw: { label: 'Withdraw', Icon: Undo2 },
};

type Props = { verb: Verb; server: string; line: ComponentChildren; notes: ComponentChildren; opener: HTMLElement; ready: boolean; busy: boolean; spent: boolean; error: string | undefined; onConfirm: () => void; onCancel: () => void; children: ComponentChildren };

export function Confirm({ verb, server, line, notes, opener, ready, busy, spent, error, onConfirm, onCancel, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const left = useRef(false);
  useEffect(() => {
    const shown = dialog.current;
    shown?.showModal();
    return () => {
      left.current = true;
      shown?.close();
      if (opener.isConnected) opener.focus();
    };
  }, []);
  const { label, Icon } = VERBS[verb];
  const cancel = (event: Event) => {
    event.preventDefault();
    if (!busy) onCancel();
  };
  return (
    <dialog ref={dialog} class="confirm" aria-labelledby="confirm-heading" onCancel={cancel} onClose={() => !left.current && onCancel()}>
      <h2 id="confirm-heading">{headingOf(verb, server)}</h2>
      <p class="branches">{line}</p>
      {notes}
      {ready && <ol>{children}</ol>}
      {!ready && !error && <Loading />}
      {error && (
        <Notice kind="error" role="alert">
          {error}
        </Notice>
      )}
      <div class="actions">
        <button type="button" class="btn btn-sm btn-ghost" autofocus disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" class="btn btn-sm btn-primary" disabled={busy || spent || !ready} onClick={onConfirm}>
          <Icon size={14} aria-hidden="true" />
          {label}
        </button>
      </div>
    </dialog>
  );
}

function headingOf(verb: Verb, server: string) {
  return { propose: `Propose a release to ${server}`, approve: `Approve the release to ${server}`, merge: `Merge the release to ${server}`, withdraw: 'Withdraw proposal' }[verb];
}
