import { useLayoutEffect, useRef, useState } from 'preact/hooks';

import type { UnwantedClass } from '../unwanted';

type Props = { found: Record<UnwantedClass, number>; onPaste: (fixed: UnwantedClass[]) => void; onCancel: () => void };

const CLASSES: { id: UnwantedClass; name: string; examples: string }[] = [
  { id: 'edges', name: 'Spaces at the start or end', examples: 'A space or a tab before or after the value' },
  { id: 'invisible', name: 'Invisible characters', examples: 'Non-breaking spaces, zero-width spaces and control characters' },
  { id: 'typographic', name: 'Typographic characters', examples: 'Curly quotes, long dashes and the ellipsis' },
];

export function UnwantedBox({ found, onPaste, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const left = useRef(false);
  const [fixed, setFixed] = useState<readonly UnwantedClass[]>(() => CLASSES.map(({ id }) => id));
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
    onCancel();
  };
  const tick = (id: UnwantedClass, on: boolean) => setFixed((was) => (on ? [...was, id] : was.filter((each) => each !== id)));
  return (
    <dialog ref={dialog} class="confirm dialogue sheet-unwanted" aria-labelledby="sheet-unwanted-heading" onCancel={cancel} onClose={() => !left.current && onCancel()}>
      <header>
        <h2 id="sheet-unwanted-heading">Unwanted characters</h2>
      </header>
      <div class="body">
        <table>
          <thead>
            <tr>
              <th scope="col">Fix</th>
              <th scope="col">Found</th>
              <th scope="col">Cells</th>
            </tr>
          </thead>
          <tbody>
            {CLASSES.filter(({ id }) => found[id] > 0).map(({ id, name, examples }) => (
              <tr key={id}>
                <td>
                  <input type="checkbox" class="checkbox checkbox-sm" aria-label={`Fix ${name.toLowerCase()}`} checked={fixed.includes(id)} onChange={(event) => tick(id, event.currentTarget.checked)} />
                </td>
                <th scope="row">
                  {name}
                  <span class="examples">{examples}</span>
                </th>
                <td class="count">{found[id].toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer class="actions">
        <button type="button" class="btn btn-sm btn-ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" class="btn btn-sm btn-primary" autofocus onClick={() => onPaste(CLASSES.flatMap(({ id }) => (found[id] > 0 && fixed.includes(id) ? [id] : [])))}>
          Paste
        </button>
      </footer>
    </dialog>
  );
}
