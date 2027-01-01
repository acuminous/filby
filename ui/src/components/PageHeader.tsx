import type { ComponentChildren } from 'preact';

type Props = { name: string; description?: string | null; children?: ComponentChildren };

export function PageHeader({ name, description, children }: Props) {
  return (
    <header class="page-header">
      <div>
        <h1>{name}</h1>
        {description && <p class="description">{description}</p>}
      </div>
      {children && <div class="aside">{children}</div>}
    </header>
  );
}
