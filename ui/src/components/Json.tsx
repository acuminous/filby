import type { ComponentChildren } from 'preact';

import type { View } from '../views';
import { CopyButton } from './CopyButton';

type ToggleProps = { views: [View, string][]; value: View; onChange: (view: View) => void };

export function ViewToggle({ views, value, onChange }: ToggleProps) {
  return (
    <fieldset class="join" aria-label="View">
      {views.map(([view, label]) => (
        <input type="radio" key={view} name="view" class="btn btn-sm join-item" aria-label={label} checked={view === value} onChange={() => onChange(view)} />
      ))}
    </fieldset>
  );
}

// The response body as JSON.stringify(body, null, 2) prints it, so what is shown is what is copied, with each token in a span for colouring.
export function JsonBody({ url, body }: { url: string; body: unknown }) {
  return (
    <>
      <div class="head json-head">
        <code class="url">{new URL(url, location.origin).href}</code>
        <CopyButton text={JSON.stringify(body, null, 2)} />
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the body scrolls, so it takes focus for the keyboard to scroll it */}
      <section class="json" aria-label="Response body" tabIndex={0}>
        <pre>
          <code>{tokens(body, '')}</code>
        </pre>
      </section>
    </>
  );
}

function tokens(value: unknown, indent: string): ComponentChildren {
  if (value === null) return <span class="null">null</span>;
  if (typeof value === 'string') return <span class="string">{JSON.stringify(value)}</span>;
  if (typeof value === 'number') return <span class="number">{JSON.stringify(value)}</span>;
  if (typeof value === 'boolean') return <span class="boolean">{String(value)}</span>;
  const inner = `${indent}  `;
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return ['[\n', ...value.map((item, index) => [inner, tokens(item, inner), index < value.length - 1 ? ',\n' : '\n']), `${indent}]`];
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return '{}';
  return ['{\n', ...entries.map(([key, item], index) => [inner, <span class="key">{JSON.stringify(key)}</span>, ': ', tokens(item, inner), index < entries.length - 1 ? ',\n' : '\n']), `${indent}}`];
}
