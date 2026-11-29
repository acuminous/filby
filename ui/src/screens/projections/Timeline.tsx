import { ArrowUpRight } from 'lucide-preact';

import { Empty } from '../../components/Status';
import { Time } from '../../components/Time';
import { resolveChangeSet } from '../../resolveChangeSet';
import { documentsPath } from '../../routes';
import type { ProjectionChangeSet, Server } from '../../types';

type Props = { server: Server; name: string; version: number; changeSets: ProjectionChangeSet[] };

export function Timeline({ server, name, version, changeSets }: Props) {
  if (changeSets.length === 0) return <Empty>No change sets</Empty>;
  const now = new Date();
  const live = resolveChangeSet(changeSets, now);
  const newestFirst = [...changeSets].sort((a, b) => Date.parse(b.effective) - Date.parse(a.effective) || b.id - a.id);
  return (
    <ol class="history">
      {newestFirst.map((changeSet) => (
        <li key={changeSet.id} class={changeSet === live ? 'live' : Date.parse(changeSet.effective) > now.getTime() ? 'future' : undefined}>
          <a href={documentsPath(server.id, name, version, changeSet.id)} aria-current={changeSet === live ? 'true' : undefined}>
            <span class="dot" aria-hidden="true" />
            <span class="when">
              <Time iso={changeSet.effective} />
            </span>
            <span class="what">
              <span class="id">#{changeSet.id}</span>
              <b>{changeSet.description}</b>
              {changeSet === live && <span class="badge badge-sm badge-success badge-soft">live</span>}
            </span>
          </a>
          <p class="meta">
            applied <Time iso={changeSet.lastModified} />
            {changeSet.migration && (
              <>
                {' · '}
                <File migrationsUrl={server.migrationsUrl} name={changeSet.migration} />
              </>
            )}
          </p>
          {changeSet.reissuedFrom !== undefined && (
            <p class="reissued">
              Re-issues <a href={documentsPath(server.id, name, version, changeSet.reissuedFrom)}>change set {changeSet.reissuedFrom}</a>
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

function File({ migrationsUrl, name }: { migrationsUrl: string | undefined; name: string }) {
  if (!migrationsUrl) return <span class="file">{name}</span>;
  return (
    <a class="file" href={`${migrationsUrl}/${encodeURIComponent(name)}`} target="_blank" rel="noreferrer">
      {name}
      <ArrowUpRight size={12} aria-hidden="true" />
    </a>
  );
}
