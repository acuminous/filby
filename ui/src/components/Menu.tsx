import { useSignal } from '@preact/signals';
import { ChevronDown, ChevronRight, Database, Layers, Layers2, List, PhoneOutgoing, Table2 } from 'lucide-preact';
import { useEffect } from 'preact/hooks';

import { timeZone } from '../format';
import { worstOf } from '../hookStatus';
import { latest, useLists, useStatus } from '../model';
import { KINDS, type Kind, LABELS, homePath, indexPath } from '../routes';
import type { Server } from '../types';
import { TourButton } from './Tour';
import { Warning } from './Warning';

const ICONS = { projections: Layers2, entities: Table2, enums: List, hooks: PhoneOutgoing };

type Props = { servers: Server[]; viewed: Server | undefined; kind: Kind | undefined };

export function Menu({ servers, viewed, kind }: Props) {
  const chosen = useSignal<Record<string, boolean>>({});
  useEffect(() => {
    if (viewed) chosen.value = { ...chosen.value, [viewed.id]: true };
  }, [viewed?.id]);
  const isOpen = (server: Server) => chosen.value[server.id] ?? server.id === viewed?.id;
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
              <Database size={18} aria-hidden="true" />
              <span>{server.name}</span>
              {isOpen(server) ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
            </button>
            {isOpen(server) && <Kinds server={server} current={server.id === viewed?.id ? kind : undefined} />}
          </div>
        ))}
      </nav>
      <div class="foot">
        {viewed?.tour && <TourButton server={viewed} />}
        <p>Times are shown in {timeZone()}</p>
      </div>
    </aside>
  );
}

function Kinds({ server, current }: { server: Server; current: Kind | undefined }) {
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
    </ul>
  );
}
