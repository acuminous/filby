import { HookStatusTable } from '../../components/HookStatus';
import { PageHeader } from '../../components/PageHeader';
import { Empty, ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { report } from '../../hookStatus';
import { both } from '../../hooks';
import { useLists, useStatus } from '../../model';
import { useServer } from '../../server';
import type { HookDeclaration, HookStatus } from '../../types';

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
      {resource.status === 'ready' && resource.data[0].hooks.length > 0 && <Hooks server={server.name} hooks={resource.data[0].hooks} status={resource.data[1]} />}
    </>
  );
}

function Hooks({ server, hooks, status }: { server: string; hooks: HookDeclaration[]; status: HookStatus[] }) {
  const rows = hooks.map((hook) => ({
    key: hook.name,
    report: report(status.find(({ name }) => name === hook.name)),
    cells: (
      <>
        <td>
          <span class="name mono">{hook.name}</span>
        </td>
        <td class="mono">{hook.event}</td>
        <td class="xl:whitespace-nowrap">{hook.projection ? hook.projection.name : 'Every projection'}</td>
      </>
    ),
  }));
  return <HookStatusTable server={server} columns={['Hook', 'Event', 'Covers']} rows={rows} />;
}
