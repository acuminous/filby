import { Covered, HookStatusTable } from '../../components/HookStatus';
import { StatusRefresh } from '../../components/Refresh';
import { PageHeader } from '../../components/PageHeader';
import { Empty, ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { report, worstFirst } from '../../hookStatus';
import { both } from '../../hooks';
import { useListing } from '../../listing';
import { useLists, useStatus } from '../../model';
import { hookPath } from '../../routes';
import { useServer } from '../../server';
import type { HookDeclaration, Server, Status } from '../../types';

export function HooksIndex() {
  const server = useServer();
  const resource = both(useLists(server.id), useStatus(server.id));
  return (
    <>
      <Trail server={server} />
      <PageHeader name="Hooks">
        <StatusRefresh server={server} />
      </PageHeader>
      {resource.status === 'loading' && <Loading />}
      {resource.status === 'error' && <ErrorMessage error={resource.error} />}
      {resource.status === 'ready' && resource.data[0].hooks.length === 0 && <Empty>No hooks</Empty>}
      {resource.status === 'ready' && resource.data[0].hooks.length > 0 && <Hooks server={server} hooks={resource.data[0].hooks} status={resource.data[1]} />}
    </>
  );
}

function Hooks({ server, hooks, status }: { server: Server; hooks: HookDeclaration[]; status: Status }) {
  const listing = useListing();
  const rows = hooks.map((hook) => ({
    key: hook.name,
    report: report(
      status.hooks.find(({ name }) => name === hook.name),
      status,
    ),
    cells: (
      <>
        <td>
          <a class="name mono ref" href={hookPath(server.id, hook.name)}>
            {hook.name}
          </a>
        </td>
        <td class="mono">{hook.event}</td>
        <Covered>{hook.projection?.name}</Covered>
      </>
    ),
  }));
  const ordered = worstFirst(rows.map((row) => ({ ...row, state: row.report.state })));
  return (
    <>
      <HookStatusTable server={server.name} columns={['Hook', 'Event', 'Projections']} rows={listing.paged(ordered)} polling={status.polling} />
      {listing.pager(rows.length)}
    </>
  );
}
