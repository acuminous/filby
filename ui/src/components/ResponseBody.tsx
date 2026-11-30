import { Download } from 'lucide-preact';

import { CopyButton } from './CopyButton';

type Props = { request: string; body: string; type: string; filename: string };

export function ResponseBody({ request, body, type, filename }: Props) {
  return (
    <>
      <div class="request">
        <span class="verb">GET</span>
        <code class="url">{request}</code>
        <CopyButton text={body} />
        <button type="button" class="btn btn-xs btn-ghost" onClick={() => save(body, type, filename)}>
          <Download size={14} aria-hidden="true" />
          Download
        </button>
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the body scrolls, so it takes focus for the keyboard to scroll it */}
      <section class="response" aria-label="Response body" tabIndex={0}>
        <pre>{body}</pre>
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
