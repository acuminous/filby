import { useLayoutEffect, useRef } from 'preact/hooks';

type Props = { heading: string; type: string; text: string; mono: boolean; onClose: () => void };

export function ValueBox({ heading, type, text, mono, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const left = useRef(false);
  useLayoutEffect(() => {
    const shown = dialog.current;
    shown?.showModal();
    return () => {
      left.current = true;
      shown?.close();
    };
  }, []);
  const cancel = (event: Event) => {
    event.preventDefault();
    onClose();
  };
  return (
    <dialog ref={dialog} class="confirm sheet-box" aria-labelledby="sheet-box-heading" onCancel={cancel} onClose={() => !left.current && onClose()}>
      <h2 id="sheet-box-heading">
        {heading}
        <span class="type">{type}</span>
      </h2>
      <textarea class={mono ? 'mono' : ''} aria-label={heading} spellcheck={false} readOnly value={text} />
      <div class="actions">
        <button type="button" class="btn btn-sm btn-ghost" autofocus onClick={onClose}>
          Close
        </button>
      </div>
    </dialog>
  );
}
