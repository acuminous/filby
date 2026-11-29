import { HookStatusTable } from '../../components/HookStatus';
import { PageHeader } from '../../components/PageHeader';
import { Empty, ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { report, worstFirst } from '../../hookStatus';
import { both } from '../../hooks';
import { useListing } from '../../listing';
import { useLists, useStatus } from '../../model';
import { hookPath } from '../../routes';
import { useServer } from '../../server';
import type { HookDeclaration, HookStatus, Server } from '../../types';

export function HooksIndex() {
  const server = useServer();
  const resource = both(useLists(server.id), useStatus(server.id));
  return (
    <>
      <Trail server={server} />
      <PageHeader name="Hooks" />
      {resource.status === 'loading' && <Loading />}
      {resource.status === 'error' && <ErrorMessage error={resource.error} />}
      {resource.status === 'ready' && resource.data[0].hooks.length === 0 && <Empty>No hooks</Empty>}
      {resource.status === 'ready' && resource.data[0].hooks.length > 0 && <Hooks server={server} hooks={resource.data[0].hooks} status={resource.data[1]} />}
    </>
  );
}

function Hooks({ server, hooks, status }: { server: Server; hooks: HookDeclaration[]; status: HookStatus[] }) {
  const listing = useListing();
  const rows = hooks.map((hook) => ({
    key: hook.name,
    report: report(status.find(({ name }) => name === hook.name)),
    cells: (
      <>
        <td>
          <a class="name mono ref" href={hookPath(server.id, hook.name)}>
            {hook.name}
          </a>
        </td>
        <td class="mono">{hook.event}</td>
        <td class="xl:whitespace-nowrap">{hook.projection ? hook.projection.name : 'Every projection'}</td>
      </>
    ),
  }));
  const ordered = worstFirst(rows.map((row) => ({ ...row, state: row.report.state })));
  return (
    <>
      <HookStatusTable server={server.name} columns={['Hook', 'Event', 'Covers']} rows={listing.paged(ordered)} />
      {listing.pager(rows.length)}
    </>
  );
}
