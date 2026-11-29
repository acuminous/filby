import { HookStatusTable } from '../../components/HookStatus';
import { Empty } from '../../components/Status';
import { type HookReport, forProjection, report } from '../../hookStatus';
import { hookPath } from '../../routes';
import { useServer } from '../../server';
import type { HookDeclaration, HookStatus, Reference } from '../../types';

export type Covering = { hook: HookDeclaration; report: HookReport };

export function covering(hooks: HookDeclaration[], statuses: HookStatus[], projection: Reference): Covering[] {
  return hooks
    .filter((hook) => !hook.projection || (hook.projection.name === projection.name && hook.projection.version === projection.version))
    .map((hook) => ({ hook, report: report(forProjection(statuses.find(({ name }) => name === hook.name), projection)) }));
}

export function Hooks({ server, hooks }: { server: string; hooks: Covering[] }) {
  const { id } = useServer();
  if (hooks.length === 0) return <Empty>No hooks</Empty>;
  const rows = hooks.map(({ hook, report }) => ({
    key: hook.name,
    report,
    cells: (
      <>
        <td>
          <a class="name mono ref" href={hookPath(id, hook.name)}>
            {hook.name}
          </a>
        </td>
        <td class="mono">{hook.event}</td>
        <td class="xl:whitespace-nowrap">{hook.projection ? 'This projection' : 'Every projection'}</td>
      </>
    ),
  }));
  return <HookStatusTable server={server} columns={['Hook', 'Event', 'Covers']} rows={rows} />;
}
