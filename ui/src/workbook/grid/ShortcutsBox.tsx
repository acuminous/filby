import { useLayoutEffect, useRef } from 'preact/hooks';

import { listed } from './shortcuts';

export function ShortcutsBox({ mac, onClose }: { mac: boolean; onClose: () => void }) {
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
    <dialog ref={dialog} class="confirm dialogue sheet-keys" aria-labelledby="sheet-keys-heading" onCancel={cancel} onClose={() => !left.current && onClose()}>
      <header>
        <h2 id="sheet-keys-heading">Keyboard shortcuts</h2>
      </header>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the list scrolls, and the keyboard can only scroll what it can focus */}
      <div class="body groups" tabIndex={0}>
        {listed(mac).map(({ name, rows }) => (
          <section key={name}>
            <table>
              <caption>{name}</caption>
              <tbody>
                {rows.map(({ id, does, keys }) => (
                  <tr key={id}>
                    <th scope="row">{does}</th>
                    <td>
                      {keys.map((caps, index) => (
                        <span key={caps.join(' ')} class="keys">
                          {index > 0 && <span class="or">or</span>}
                          {caps.map((cap) => (
                            <kbd key={cap}>{cap}</kbd>
                          ))}
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
      <footer class="actions">
        <button type="button" class="btn btn-sm btn-ghost" autofocus onClick={onClose}>
          Close
        </button>
      </footer>
    </dialog>
  );
}
