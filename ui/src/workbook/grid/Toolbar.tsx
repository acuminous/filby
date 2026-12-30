import type { LucideIcon } from 'lucide-preact';
import { type ComponentChildren, toChildArray } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';

const ICON = 14;

const STAY = { onMouseDown: (event: MouseEvent) => event.preventDefault() };

export function Toolbar({ children }: { children: ComponentChildren }) {
  const bar = useRef<HTMLDivElement>(null);
  const tools = toChildArray(children).length;
  useLayoutEffect(() => {
    const element = bar.current;
    if (!element) return;
    const measure = () => {
      element.classList.remove('icons');
      element.classList.toggle('icons', element.scrollWidth > element.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [tools]);
  return (
    <div ref={bar} class="sheet-tools" role="toolbar" aria-label="Edit">
      {children}
    </div>
  );
}

export function Tool({ icon: Icon, label, keys, disabled, busy, onClick }: { icon: LucideIcon; label: string; keys?: string; disabled?: boolean; busy?: boolean; onClick: () => void }) {
  return (
    <button type="button" {...STAY} class="btn btn-sm" aria-label={label} aria-busy={busy ? 'true' : undefined} title={keys ? `${label} (${keys})` : label} disabled={disabled} onClick={onClick}>
      {busy ? <span class="loading loading-spinner loading-xs" aria-hidden="true" /> : <Icon size={ICON} aria-hidden="true" />}
      <span class="sheet-tool-label">{label}</span>
    </button>
  );
}
