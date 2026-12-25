import { ArrowUpRight, Database, Package } from 'lucide-preact';

import { Notice } from '../../components/Notice';
import type { Level, Row, RowNotice } from '../../releases';

const WEB_ADDRESS = /^https?:\/\//i;

const UNDEPLOYED: Record<Exclude<RowNotice, 'VERSION'>, string> = {
  MIGRATIONS: 'migrations',
  CODE: 'code',
  MIGRATIONS_AND_CODE: 'migrations and code',
};

export type ChangeNotice = { kind: 'warning' | 'error'; text: string };

export function Levels({ levels }: { levels: Level[] }) {
  return (
    <>
      {levels.map(({ namespace, text }) => (
        <span key={namespace ?? ''} class="level">
          <Database size={11} aria-hidden="true" />
          <span class="sr-only">Migration level </span>
          {namespace && `${namespace} `}
          {text}
        </span>
      ))}
    </>
  );
}

export function PackageVersion({ version }: { version: string }) {
  return (
    <span class="version">
      <Package size={11} aria-hidden="true" />
      <span class="sr-only">Package version </span>
      {version}
    </span>
  );
}

export function ChangeHeading({ row }: { row: Row }) {
  return (
    <>
      <Title title={row.change.title} link={row.change.link} />
      <Levels levels={row.levels} />
      {row.version !== undefined && <PackageVersion version={row.version} />}
    </>
  );
}

export function noticesOf(row: Row, from: string | undefined): ChangeNotice[] {
  return row.notices.flatMap((notice): ChangeNotice[] => {
    if (notice === 'VERSION') return [{ kind: 'error', text: "Error retrieving this change's package version" }];
    return from ? [{ kind: 'warning', text: `This change includes ${UNDEPLOYED[notice]} not yet deployed to ${from}` }] : [];
  });
}

export function ChangeNotices({ row, from }: { row: Row; from: string | undefined }) {
  return (
    <>
      {noticesOf(row, from).map(({ kind, text }) => (
        <Notice key={text} kind={kind}>
          {text}
        </Notice>
      ))}
    </>
  );
}

function Title({ title, link }: { title: string; link: string | undefined }) {
  if (!link || !WEB_ADDRESS.test(link)) return <span class="name">{title}</span>;
  return (
    <a class="name" href={link} target="_blank" rel="noreferrer">
      {title}
      <ArrowUpRight size={12} aria-hidden="true" />
    </a>
  );
}
