import { ChevronRight } from 'lucide-preact';
import { useEffect } from 'preact/hooks';

import { type Kind, LABELS, indexPath } from '../routes';
import type { Server } from '../types';

export type Crumb = { label: string; href?: string };

type Props = { server: Server; kind?: Kind; crumbs?: Crumb[]; page?: string };

const PRODUCT = 'Filby';

let shown = 0;

export function Trail({ server, kind, crumbs = [], page }: Props) {
  const trail: Crumb[] = [...(server.environment === undefined ? [{ label: server.name }] : [{ label: server.service as string }, { label: server.environment }]), ...(kind ? [{ label: LABELS[kind], href: indexPath(server.id, kind) }] : []), ...crumbs];
  const title = [...(page ? [page] : []), ...crumbs.map(({ label }) => label).reverse(), ...(kind ? [LABELS[kind]] : []), server.environment === undefined ? server.name : `${server.service} ${server.environment}`, PRODUCT].join(' · ');
  useEffect(() => {
    document.title = title;
  }, [title]);
  useEffect(() => {
    shown += 1;
    return () => {
      shown -= 1;
      setTimeout(() => {
        if (shown === 0) document.title = PRODUCT;
      });
    };
  }, []);
  return (
    <nav class="breadcrumb" aria-label="Breadcrumb">
      {trail.map((crumb, index) => (
        <span key={String(index)} class="contents">
          {index > 0 && <ChevronRight size={14} aria-hidden="true" />}
          {crumb.href ? <a href={crumb.href}>{crumb.label}</a> : <span aria-current={index > 0 && index === trail.length - 1 ? 'page' : undefined}>{crumb.label}</span>}
        </span>
      ))}
    </nav>
  );
}
