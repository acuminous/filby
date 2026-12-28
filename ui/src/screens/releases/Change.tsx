import { ArrowRight, ArrowUpRight, Database, FilePen, GitBranch, Package } from 'lucide-preact';

import type { Branches } from '../../api/releases';
import { MigrationFile } from '../../components/MigrationFile';
import { Notice } from '../../components/Notice';
import type { Level, Row, Unlinked } from '../../releases';

const WEB_ADDRESS = /^https?:\/\//i;

const UNLINKED_TEXT = {
  named: (name: string) => `Release ${name}`,
  unnamed: 'A release',
  merged: (branch: string) => `was merged into the ${branch} branch without a merge commit resulting in the changes table becoming out of step with the server.`,
  mergedSomewhere: 'was merged without a merge commit resulting in the changes table becoming out of step with the server.',
  remedy: 'Proposing, approving and merging the most recent change will bring them back in step.',
};

export type ChangeNotice = { kind: 'warning' | 'error'; text: string };

export function BranchLine({ branches }: { branches: Branches | undefined }) {
  return (
    <>
      <GitBranch size={14} aria-hidden="true" />
      {branches?.upstream && (
        <>
          <span>{branches.upstream}</span>
          <ArrowRight size={14} role="img" aria-label="to" />
        </>
      )}
      {branches && <span>{branches.branch}</span>}
    </>
  );
}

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

export function MigrationEdits() {
  return (
    <span class="edits">
      <FilePen size={11} aria-hidden="true" />
      Migration edits
    </span>
  );
}

export function ChangeHeading({ row }: { row: Row }) {
  const edits = row.change.changeTypes.includes('MIGRATION_EDITS');
  return (
    <>
      <Title title={row.change.title} link={row.change.link} />
      {(row.levels.length > 0 || row.version !== undefined || edits) && (
        <div class="tags">
          <Levels levels={row.levels} />
          {row.version !== undefined && <PackageVersion version={row.version} />}
          {edits && <MigrationEdits />}
        </div>
      )}
    </>
  );
}

export function ChangeFiles({ row: { migrations, status }, known }: { row: Row; known: boolean }) {
  if (migrations.length === 0) return null;
  return (
    <ul class="files">
      {migrations.map(({ namespace, level, name, link, applied }) => (
        <li key={`${namespace}/${level}`}>
          <MigrationFile migration={{ name, url: link ?? null }} />
          {known && status === 'PARTIAL' && !applied && <span class="unapplied" role="img" aria-label="Not applied" />}
        </li>
      ))}
    </ul>
  );
}

export function noticesOf(row: Row, from: string | undefined): ChangeNotice[] {
  return row.notices.flatMap((notice): ChangeNotice[] => {
    if (notice === 'VERSION') return [{ kind: 'error', text: "Error retrieving this change's package version" }];
    if (!from) return [];
    return [{ kind: 'warning', text: notice === 'UNCERTAIN' ? `May not be deployed to ${from}` : `Not yet deployed to ${from}` }];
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

export function UnlinkedRelease({ release: { name, link }, branch }: { release: Unlinked; branch: string | undefined }) {
  const title = name ? UNLINKED_TEXT.named(name) : UNLINKED_TEXT.unnamed;
  return (
    <>
      {link && WEB_ADDRESS.test(link) ? (
        <a href={link} target="_blank" rel="noreferrer">
          {title}
        </a>
      ) : (
        title
      )}{' '}
      {branch ? UNLINKED_TEXT.merged(branch) : UNLINKED_TEXT.mergedSomewhere} {UNLINKED_TEXT.remedy}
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
