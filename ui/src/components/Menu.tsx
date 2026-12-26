import { useSignal } from '@preact/signals';
import { ChevronDown, CircleAlert, ChevronRight, Layers, Layers2, List, RadioTower, Rocket, Server as ServerIcon, Table2, TriangleAlert } from 'lucide-preact';
import { useEffect } from 'preact/hooks';

import { worstOf } from '../hookStatus';
import { useHookStatus, useReleasesMarker } from '../markers';
import { latest, useLists } from '../model';
import type { Marker as ReleasesMarker } from '../releases';
import { KINDS, type Kind, LABELS, homePath, indexPath, releasesPath } from '../routes';
import { useDrivers } from '../session';
import type { Server } from '../types';
import { Account, useAccounts } from './SignIn';
import { TourButton } from './Tour';

const ICONS = { projections: Layers2, entities: Table2, enums: List, hooks: RadioTower };

type Section = Kind | 'releases';

type Props = { servers: Server[]; viewed: Server | undefined; section: Section | undefined };

const MARKERS = { red: 'A hook needs attention', failed: 'Releases cannot be read', silent: 'Releases could not be read, and Filby UI is trying again', amber: 'A release is partially deployed', unlinked: 'A release was merged without a merge commit', blue: 'Something to act on' };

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
        {groupsOf(servers).map(({ service, members }) => {
          const entries = members.map((server) => <Entry key={server.id} server={server} open={isOpen(server)} current={server.id === viewed?.id ? section : undefined} onToggle={() => (chosen.value = { ...chosen.value, [server.id]: !isOpen(server) })} />);
          if (service === undefined) return entries;
          return (
            <section key={`service/${service}`} class="service" aria-label={service}>
              <h2>{service}</h2>
              {entries}
            </section>
          );
        })}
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

function Entry({ server, open, current, onToggle }: { server: Server; open: boolean; current: Section | undefined; onToggle: () => void }) {
  const status = useHookStatus(server);
  const [session] = useDrivers([server]);
  const user = session?.state.status === 'ready' ? (session.state.user?.id ?? null) : undefined;
  const releases = useReleasesMarker(server, user, current === 'releases');
  const trouble = status.status === 'ready' && worstOf(status.data) !== undefined;
  const marker = releases === 'failed' ? releases : trouble ? 'red' : releases;
  return (
    <div>
      <button type="button" class="server" aria-expanded={open} onClick={onToggle}>
        <span class="icon">
          <ServerIcon size={18} aria-hidden="true" />
          {marker && (
            <span class={`marker ${marker}`} aria-hidden="true">
              <Sign kind={marker} size={14} />
            </span>
          )}
        </span>
        <span>{server.environment ?? server.name}</span>
        {marker && <span class="sr-only">{MARKERS[marker]}</span>}
        {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
      </button>
      {open && <Kinds server={server} current={current} trouble={trouble} releases={releases} />}
    </div>
  );
}

function groupsOf(servers: Server[]) {
  const groups: { service: string | undefined; members: Server[] }[] = [];
  for (const server of servers) {
    const group = server.environment === undefined ? undefined : groups.find(({ service }) => service === server.service);
    if (group) group.members.push(server);
    else groups.push({ service: server.environment === undefined ? undefined : server.service, members: [server] });
  }
  return groups;
}

function Marker({ kind }: { kind: keyof typeof MARKERS }) {
  return (
    <span class={`marker ${kind}`} role="img" aria-label={MARKERS[kind]}>
      <Sign kind={kind} size={16} />
    </span>
  );
}

function Sign({ kind, size }: { kind: keyof typeof MARKERS; size: number }) {
  if (kind === 'blue') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="11" fill="currentColor" />
        <path d="M12 17v-5M12 7.5h.01" fill="none" stroke="var(--color-info-content)" stroke-width="2.8" stroke-linecap="round" />
      </svg>
    );
  }
  const Icon = kind === 'red' || kind === 'failed' ? CircleAlert : TriangleAlert;
  return <Icon size={size} strokeWidth={2.2} aria-hidden="true" />;
}

function Kinds({ server, current, trouble, releases }: { server: Server; current: Section | undefined; trouble: boolean; releases: ReleasesMarker | undefined }) {
  const lists = useLists(server.id);
  const counts = lists.status === 'ready' && { projections: latest(lists.data.projections).length, entities: latest(lists.data.entities).length, enums: lists.data.enums.length, hooks: lists.data.hooks.length };
  return (
    <ul aria-label={server.environment ?? server.name}>
      {KINDS.map((kind) => {
        const Icon = ICONS[kind];
        return (
          <li key={kind}>
            <a href={indexPath(server.id, kind)} aria-current={kind === current ? 'page' : undefined}>
              <Icon size={18} aria-hidden="true" />
              <span>{LABELS[kind]}</span>
              {kind === 'hooks' && trouble ? <Marker kind="red" /> : counts && <span class="count">{counts[kind]}</span>}
            </a>
          </li>
        );
      })}
      {server.driver && (
        <li>
          <a href={releasesPath(server.id)} aria-current={current === 'releases' ? 'page' : undefined}>
            <Rocket size={18} aria-hidden="true" />
            <span>Releases</span>
            {releases && <Marker kind={releases} />}
          </a>
        </li>
      )}
    </ul>
  );
}
