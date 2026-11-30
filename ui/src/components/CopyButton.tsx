import { useSignal } from '@preact/signals';
import { Check, Copy, X } from 'lucide-preact';
import { useEffect } from 'preact/hooks';

type Copied = 'idle' | 'copied' | 'failed';

type Props = { text: string; label: string };

const ICONS = { idle: Copy, copied: Check, failed: X };

export function CopyButton({ text, label }: Props) {
  const copied = useSignal<Copied>('idle');
  useEffect(() => {
    if (copied.value === 'idle') return;
    const timer = setTimeout(() => (copied.value = 'idle'), 2000);
    return () => clearTimeout(timer);
  }, [copied.value]);
  const copy = () =>
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .catch(() => copyThroughTextBox(text))
      .then(
        () => (copied.value = 'copied'),
        () => (copied.value = 'failed'),
      );
  const Icon = ICONS[copied.value];
  const name = copied.value === 'copied' ? 'Copied' : copied.value === 'failed' ? 'Copy failed' : label;
  return (
    <button type="button" class="btn btn-xs btn-ghost btn-square" aria-label={name} title={name} onClick={copy}>
      <Icon size={14} aria-hidden="true" />
    </button>
  );
}

// The clipboard is missing outside a secure context, such as plain HTTP on a host other than localhost, and may refuse the copy.
// The deprecated copy command still works there, from a text box selected for the moment of the copy.
function copyThroughTextBox(text: string) {
  const focused = document.activeElement;
  const box = document.createElement('textarea');
  box.value = text;
  box.readOnly = true;
  box.setAttribute('aria-hidden', 'true');
  box.style.position = 'fixed';
  box.style.top = '0';
  box.style.left = '0';
  box.style.opacity = '0';
  document.body.append(box);
  try {
    box.focus();
    box.select();
    if (!document.execCommand('copy')) throw new Error('The copy command did not copy');
  } finally {
    box.remove();
    if (focused instanceof HTMLElement) focused.focus();
  }
}
