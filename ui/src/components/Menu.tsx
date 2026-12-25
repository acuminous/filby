import { useSignal } from '@preact/signals';
import { ChevronDown, ChevronRight, Layers, Layers2, List, RadioTower, Rocket, Server as ServerIcon, Table2 } from 'lucide-preact';
import { useEffect } from 'preact/hooks';

import { worstOf } from '../hookStatus';
import { latest, useLists, useStatus } from '../model';
import { KINDS, type Kind, LABELS, homePath, indexPath, releasesPath } from '../routes';
import type { Server } from '../types';
import { Account, useAccounts } from './SignIn';
import { TourButton } from './Tour';
import { Warning } from './Warning';

const ICONS = { projections: Layers2, entities: Table2, enums: List, hooks: RadioTower };

type Section = Kind | 'releases';

type Props = { servers: Server[]; viewed: Server | undefined; section: Section | undefined };

export function Menu({ servers, viewed, section }: Props) {
  const chosen = useSignal<Record<string, boolean>>({});
  useEffect(() => {
    if (viewed) chosen.value = { ...chosen.value, [viewed.id]: true };
  }, [viewed?.id]);
  const isOpen = (server: Server) => chosen.value[server.id] ?? server.id === viewed?.id;
  const accounts = useAccounts(servers);
  return (
    <aside class="sidebar">
      <a href={homePath()} class="brand">
        <Layers size={18} strokeWidth={2.25} aria-hidden="true" />
        Filby
      </a>
      <nav aria-label="Servers">
        {servers.map((server) => (
          <div key={server.id}>
            <button type="button" class="server" aria-expanded={isOpen(server)} onClick={() => (chosen.value = { ...chosen.value, [server.id]: !isOpen(server) })}>
              <ServerIcon size={18} aria-hidden="true" />
              <span>{server.name}</span>
              {isOpen(server) ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
            </button>
            {isOpen(server) && <Kinds server={server} current={server.id === viewed?.id ? section : undefined} />}
          </div>
        ))}
      </nav>
      {(viewed?.tour || accounts.length > 0) && (
        <div class="foot">
          {accounts.map(({ id, state }) => (
            <Account key={id} id={id} state={state} several={accounts.length > 1} />
          ))}
          {viewed?.tour && <TourButton server={viewed} />}
        </div>
      )}
    </aside>
  );
}

function Kinds({ server, current }: { server: Server; current: Section | undefined }) {
  const lists = useLists(server.id);
  const status = useStatus(server.id);
  const counts = lists.status === 'ready' && { projections: latest(lists.data.projections).length, entities: latest(lists.data.entities).length, enums: lists.data.enums.length, hooks: lists.data.hooks.length };
  const trouble = status.status === 'ready' ? worstOf(status.data) : undefined;
  return (
    <ul aria-label={server.name}>
      {KINDS.map((kind) => {
        const Icon = ICONS[kind];
        return (
          <li key={kind}>
            <a href={indexPath(server.id, kind)} aria-current={kind === current ? 'page' : undefined}>
              <Icon size={18} aria-hidden="true" />
              <span>{LABELS[kind]}</span>
              {kind === 'hooks' && trouble ? <Warning kind={trouble} label="A hook needs attention" /> : counts && <span class="count">{counts[kind]}</span>}
            </a>
          </li>
        );
      })}
      {server.driver && (
        <li>
          <a href={releasesPath(server.id)} aria-current={current === 'releases' ? 'page' : undefined}>
            <Rocket size={18} aria-hidden="true" />
            <span>Releases</span>
          </a>
        </li>
      )}
    </ul>
  );
}
