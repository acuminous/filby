import { useLayoutEffect, useRef, useState } from 'preact/hooks';

import { shortcutFor, written } from './shortcuts';

type Props = { heading: string; type: string; text: string; mono: boolean; mac: boolean; onSave?: (text: string) => string | undefined; onClose: () => void };

export function ValueBox({ heading, type, text, mono, mac, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const left = useRef(false);
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  useLayoutEffect(() => {
    const shown = dialog.current;
    shown?.showModal();
    if (onSave) {
      area.current?.focus();
      area.current?.setSelectionRange(text.length, text.length);
    }
    return () => {
      left.current = true;
      shown?.close();
    };
  }, []);
  const cancel = (event: Event) => {
    event.preventDefault();
    onClose();
  };
  const save = () => {
    const refused = onSave?.(area.current?.value ?? '');
    if (refused === undefined) onClose();
    else setRefusal(refused);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!onSave || shortcutFor('box', event, mac) !== 'save') return;
    event.preventDefault();
    save();
  };
  return (
    <dialog ref={dialog} class="confirm sheet-box" aria-labelledby="sheet-box-heading" onCancel={cancel} onClose={() => !left.current && onClose()}>
      <h2 id="sheet-box-heading">
        {heading}
        <span class="type">{type}</span>
      </h2>
      <textarea ref={area} class={mono ? 'mono' : ''} aria-label={heading} aria-invalid={refusal === undefined ? undefined : 'true'} spellcheck={false} readOnly={!onSave} defaultValue={text} onKeyDown={onKeyDown} onInput={() => setRefusal(undefined)} />
      {refusal !== undefined && (
        <p class="refusal" role="alert">
          {refusal}
        </p>
      )}
      <div class="actions">
        <button type="button" class="btn btn-sm btn-ghost" autofocus={!onSave} onClick={onClose}>
          {onSave ? 'Cancel' : 'Close'}
        </button>
        {onSave && (
          <button type="button" class="btn btn-sm btn-primary" title={`Done (${written('save', mac)})`} onClick={save}>
            Done
          </button>
        )}
      </div>
    </dialog>
  );
}
