import { Download } from 'lucide-preact';
import { useMemo } from 'preact/hooks';

import { CopyButton } from './CopyButton';

export type Format = 'json' | 'csv';

type Props = { request?: string; body: string; rows: unknown[]; format: Format; filename: string };

const TYPES: Record<Format, string> = { json: 'application/json', csv: 'text/csv' };

export function ResponseBody({ request, body, rows, format, filename }: Props) {
  const shown = useMemo(() => (format === 'json' ? JSON.stringify(rows, null, 2) : body), [body, rows, format]);
  const download = `Download ${format.toUpperCase()}`;
  return (
    <>
      {request !== undefined && (
        <div class="request">
          <span class="verb">GET</span>
          <code class="url">{request}</code>
          <CopyButton text={request} label="Copy URL" />
        </div>
      )}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the body scrolls, so it takes focus for the keyboard to scroll it */}
      <section class="response" aria-label="Response body" tabIndex={0}>
        <div class="scrolled">
          <div class="tools">
            <button type="button" class="btn btn-xs btn-ghost btn-square" aria-label={download} title={download} onClick={() => save(shown, TYPES[format], filename)}>
              <Download size={14} aria-hidden="true" />
            </button>
            <CopyButton text={shown} label="Copy response body" />
          </div>
          <pre>{shown}</pre>
        </div>
      </section>
    </>
  );
}

function save(body: string, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
