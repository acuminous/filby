import { ChevronDown } from 'lucide-preact';

import { usePopover } from '../hooks';

export type DownloadFile = { label: string; href: string; filename: string };

export function Download({ files }: { files: DownloadFile[] }) {
  const { open, anchor } = usePopover<HTMLSpanElement>();
  return (
    <span ref={anchor} class="download">
      <button type="button" class="btn btn-sm" aria-expanded={open.value} onClick={() => (open.value = !open.value)}>
        Download
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open.value && (
        <ul class="popover" aria-label="Formats">
          {files.map(({ label, href, filename }) => (
            <li key={label}>
              <a href={href} download={filename} onClick={() => (open.value = false)}>
                {label}
              </a>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
