import { useSignal } from '@preact/signals';
import { ChevronDown, CircleAlert, ChevronRight, Layers, Layers2, List, PanelLeftClose, PanelLeftOpen, Pencil, RadioTower, Rocket, Server as ServerIcon, Sheet, Table2, TriangleAlert } from 'lucide-preact';
import { useEffect } from 'preact/hooks';

import { worstOf } from '../hookStatus';
import { useHookStatus, useReleasesMarker } from '../markers';
import { collapseMenu, isCollapsed } from '../menu';
import { latest, useLists } from '../model';
import type { Marker as ReleasesMarker } from '../releases';
import { type Kind, LABELS, homePath, indexPath, releasesPath, workbookPath } from '../routes';
import { useDrivers } from '../session';
import type { Server } from '../types';
import { Account, SignInAgain, useAccounts } from './SignIn';

const ICONS = { projections: Layers2, entities: Table2, enums: List, hooks: RadioTower };

type Section = Kind | 'releases' | 'workbook';

const BEFORE_RELEASES: Kind[] = ['enums', 'entities', 'projections'];

type Props = { servers: Server[]; viewed: Server | undefined; section: Section | undefined };

const MARKERS = { red: 'A hook needs attention', failed: 'Releases cannot be read', silent: 'Releases could not be read, and Filby UI is trying again', amber: 'A release is partially deployed', unlinked: 'A release was merged without a merge commit', blue: 'Something to act on' };

export function Menu({ servers, viewed, section }: Props) {
  const chosen = useSignal<Record<string, boolean>>({});
  useEffect(() => {
    if (viewed) chosen.value = { ...chosen.value, [viewed.id]: true };
  }, [viewed?.id]);
  const isOpen = (server: Server) => chosen.value[server.id] ?? server.id === viewed?.id;
  const editing = useSignal<Record<string, boolean>>({});
  const accounts = useAccounts(servers);
  if (isCollapsed()) {
    return (
      <aside class="sidebar collapsed">
        <button type="button" class="fold" aria-label="Expand menu" title="Expand menu" aria-expanded="false" onClick={() => collapseMenu(false)}>
          <PanelLeftOpen size={18} aria-hidden="true" />
        </button>
      </aside>
    );
  }
  return (
    <aside class="sidebar">
      <div class="head">
        <a href={homePath()} class="brand">
          <Layers size={18} strokeWidth={2.25} aria-hidden="true" />
          Filby
        </a>
        <button type="button" class="fold" aria-label="Collapse menu" title="Collapse menu" aria-expanded="true" onClick={() => collapseMenu(true)}>
          <PanelLeftClose size={18} aria-hidden="true" />
        </button>
      </div>
      <nav aria-label="Spaces">
        {groupsOf(servers).map(({ space, members }) => {
          const entries = members.map((server) => <Entry key={server.id} server={server} open={isOpen(server)} current={server.id === viewed?.id ? section : undefined} onToggle={() => (chosen.value = { ...chosen.value, [server.id]: !isOpen(server) })} />);
          return (
            <section key={space} class="space" aria-label={space}>
              <h2>{space}</h2>
              {members[0]?.workbook && <Edit server={members[0]} open={editing.value[space] ?? space === viewed?.space} current={members[0].id === viewed?.id && section === 'workbook'} onToggle={(open) => (editing.value = { ...editing.value, [space]: open })} />}
              {entries}
            </section>
          );
        })}
      </nav>
      <div class="foot">
        {accounts.map(({ id, state }) => (
          <Account key={id} id={id} state={state} several={accounts.length > 1} />
        ))}
        <SignInAgain servers={servers} />
      </div>
    </aside>
  );
}

function Edit({ server, open, current, onToggle }: { server: Server; open: boolean; current: boolean; onToggle: (open: boolean) => void }) {
  const [session] = useDrivers([server]);
  if (session?.state.status !== 'ready' || !session.state.user) return null;
  return <Editing server={server} open={open} current={current} onToggle={onToggle} />;
}

function Editing({ server, open, current, onToggle }: { server: Server; open: boolean; current: boolean; onToggle: (open: boolean) => void }) {
  const lists = useLists(server.id);
  if (lists.status !== 'ready' || latest(lists.data.entities).length === 0) return null;
  return (
    <div>
      <button type="button" class="edit" aria-expanded={open} onClick={() => onToggle(!open)}>
        <Pencil size={18} aria-hidden="true" />
        <span>Edit</span>
        {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
      </button>
      {open && (
        <ul aria-label="Edit">
          <li>
            <a href={workbookPath(server.id)} aria-current={current ? 'page' : undefined}>
              <Sheet size={18} aria-hidden="true" />
              <span>Workbook</span>
            </a>
          </li>
        </ul>
      )}
    </div>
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
        <span>{server.environment}</span>
        {marker && <span class="sr-only">{MARKERS[marker]}</span>}
        {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
      </button>
      {open && <Kinds server={server} current={current} trouble={trouble} releases={releases} />}
    </div>
  );
}

function groupsOf(servers: Server[]) {
  const groups: { space: string; members: Server[] }[] = [];
  for (const server of servers) {
    const group = groups.find(({ space }) => space === server.space);
    if (group) group.members.push(server);
    else groups.push({ space: server.space, members: [server] });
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
  const item = (kind: Kind) => {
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
  };
  return (
    <ul aria-label={server.environment}>
      {BEFORE_RELEASES.map(item)}
      {server.driver && (
        <li>
          <a href={releasesPath(server.id)} aria-current={current === 'releases' ? 'page' : undefined}>
            <Rocket size={18} aria-hidden="true" />
            <span>Releases</span>
            {releases && <Marker kind={releases} />}
          </a>
        </li>
      )}
      {item('hooks')}
    </ul>
  );
}
