import { Covered, HookStatusTable } from '../../components/HookStatus';
import { Empty } from '../../components/Status';
import { type HookReport, forProjection, report } from '../../hookStatus';
import { hookPath } from '../../routes';
import { useServer } from '../../server';
import type { HookDeclaration, Polling, Reference, Status } from '../../types';

export type Covering = { hook: HookDeclaration; report: HookReport };

export function covering(hooks: HookDeclaration[], status: Status, projection: Reference): Covering[] {
  return hooks
    .filter((hook) => !hook.projection || (hook.projection.name === projection.name && hook.projection.version === projection.version))
    .map((hook) => ({ hook, report: report(forProjection(status.hooks.find(({ name }) => name === hook.name), projection), status) }));
}

export function Hooks({ server, hooks, polling }: { server: string; hooks: Covering[]; polling: Polling }) {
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
        <Covered>{hook.projection ? 'This projection' : undefined}</Covered>
      </>
    ),
  }));
  return <HookStatusTable server={server} columns={['Hook', 'Event', 'Projections']} rows={rows} polling={polling} />;
}
