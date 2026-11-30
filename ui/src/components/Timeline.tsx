import type { ProjectionChangeSet } from '../types';
import { MigrationFile } from './MigrationFile';
import { Empty } from './Status';
import { Time } from './Time';

type Props<T> = { changeSets: T[]; live: number | undefined; migrationsUrl: string | undefined; href: (id: number) => string; detail?: (changeSet: T) => string };

export function Timeline<T extends ProjectionChangeSet>({ changeSets, live, migrationsUrl, href, detail }: Props<T>) {
  if (changeSets.length === 0) return <Empty>No change sets</Empty>;
  const now = Date.now();
  const newestFirst = [...changeSets].sort((a, b) => Date.parse(b.effective) - Date.parse(a.effective) || b.id - a.id);
  return (
    <ol class="history">
      {newestFirst.map((changeSet) => (
        <li key={changeSet.id} class={changeSet.id === live ? 'live' : Date.parse(changeSet.effective) > now ? 'future' : undefined}>
          <a href={href(changeSet.id)} aria-current={changeSet.id === live ? 'true' : undefined}>
            <span class="dot" aria-hidden="true" />
            <span class="when">
              <Time iso={changeSet.effective} />
            </span>
            <span class="what">
              <span class="id">#{changeSet.id}</span>
              <b>{changeSet.description}</b>
              {changeSet.id === live && <span class="badge badge-sm badge-success badge-soft">live</span>}
            </span>
          </a>
          <p class="meta">
            {detail && `${detail(changeSet)} · `}
            applied <Time iso={changeSet.lastModified} />
            {changeSet.migration && (
              <>
                {' · '}
                <MigrationFile migrationsUrl={migrationsUrl} migration={changeSet.migration} />
              </>
            )}
          </p>
          {changeSet.reissuedFrom !== undefined && (
            <p class="reissued">
              Re-issues <a href={href(changeSet.reissuedFrom)}>change set {changeSet.reissuedFrom}</a>
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}
