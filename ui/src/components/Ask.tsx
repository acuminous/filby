import { TriangleAlert } from 'lucide-preact';
import { useEffect, useRef } from 'preact/hooks';

export type Asking = { heading: string; line: string; verb: string; act: () => void };

export function Ask({ asking, onDone }: { asking: Asking; onDone: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const confirm = () => {
    asking.act();
    onDone();
  };
  return (
    <dialog ref={dialog} class="confirm dialogue workbook-ask" aria-labelledby="workbook-ask-heading" onClose={onDone}>
      <header>
        <h2 id="workbook-ask-heading">{asking.heading}</h2>
      </header>
      <div class="body">
        <p class="line">
          <TriangleAlert size={16} aria-hidden="true" />
          {asking.line}
        </p>
      </div>
      <footer class="actions">
        <button type="button" class="btn btn-sm btn-ghost" autofocus onClick={onDone}>
          Cancel
        </button>
        <button type="button" class="btn btn-sm btn-error" onClick={confirm}>
          {asking.verb}
        </button>
      </footer>
    </dialog>
  );
}
