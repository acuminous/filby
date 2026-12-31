import { ArrowUpToLine, Check, GitMerge, GitPullRequestArrow, Undo2, X } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

import { Notice } from '../../components/Notice';
import { Loading } from '../../components/Status';
import type { Face } from './actions';

export const VERBS = {
  update: { label: 'Update', Icon: ArrowUpToLine },
  propose: { label: 'Propose', Icon: GitPullRequestArrow },
  approve: { label: 'Approve', Icon: Check },
  merge: { label: 'Merge', Icon: GitMerge },
  withdraw: { label: 'Withdraw', Icon: Undo2 },
  reject: { label: 'Reject', Icon: X },
};

type Props = { face: Face; server: string; line: ComponentChildren; notes: ComponentChildren; opener: HTMLElement; ready: boolean; busy: boolean; spent: boolean; error: string | undefined; onConfirm: () => void; onCancel: () => void; children: ComponentChildren };

export function Confirm({ face, server, line, notes, opener, ready, busy, spent, error, onConfirm, onCancel, children }: Props) {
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
  const { label, Icon } = VERBS[face];
  const cancel = (event: Event) => {
    event.preventDefault();
    if (!busy) onCancel();
  };
  return (
    <dialog ref={dialog} class="confirm dialogue" aria-labelledby="confirm-heading" onCancel={cancel} onClose={() => !left.current && onCancel()}>
      <header>
        <h2 id="confirm-heading">{headingOf(face, server)}</h2>
      </header>
      <div class="body listed">
        <p class="branches">{line}</p>
        {notes}
        {ready && <ol>{children}</ol>}
        {!ready && !error && <Loading />}
        {error && (
          <Notice kind="error" role="alert">
            {error}
          </Notice>
        )}
      </div>
      <footer class="actions">
        <button type="button" class="btn btn-sm btn-ghost" autofocus disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" class="btn btn-sm btn-primary" disabled={busy || spent || !ready} onClick={onConfirm}>
          <Icon size={14} aria-hidden="true" />
          {label}
        </button>
      </footer>
    </dialog>
  );
}

function headingOf(face: Face, server: string) {
  return { update: 'Update draft', propose: `Propose a release to ${server}`, approve: `Approve the release to ${server}`, merge: `Merge the release to ${server}`, withdraw: 'Withdraw proposal', reject: 'Reject proposal' }[face];
}
