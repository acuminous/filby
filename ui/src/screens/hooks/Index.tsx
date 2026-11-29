import { IndexTable } from '../../components/IndexTable';
import { PageHeader } from '../../components/PageHeader';
import { Empty, ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { Warning } from '../../components/Warning';
import { formatDateTime, plural } from '../../format';
import { type HookReport, report, troubled, worstFirst } from '../../hookStatus';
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
  const rows = worstFirst(hooks.map((hook) => ({ hook, ...report(status.find(({ name }) => name === hook.name)) })));
  return (
    <>
      <IndexTable columns={['', 'Hook', 'Event', 'Covers', 'Last success', 'Status']}>
        {rows.map(({ hook, ...delivery }) => (
          <tr key={hook.name} class={troubled(delivery.state) ? delivery.state : undefined}>
            <td class="mark">
              {delivery.state === 'gave-up' && <Warning kind="gave-up" label="Gave up" />}
              {delivery.state === 'failing' && <Warning kind="failing" label="Failing" />}
            </td>
            <td>
              <span class="name mono">{hook.name}</span>
            </td>
            <td class="mono">{hook.event}</td>
            <td class="xl:whitespace-nowrap">{hook.projection ? hook.projection.name : 'Every projection'}</td>
            <td class="xl:whitespace-nowrap">{delivery.lastSuccess ? <Time iso={delivery.lastSuccess} /> : 'Never'}</td>
            <td>
              <Delivery {...delivery} />
            </td>
          </tr>
        ))}
      </IndexTable>
      {rows.some(({ state }) => troubled(state)) && <p class="logs">Please see the Filby {server} error logs for more details.</p>}
    </>
  );
}

function Delivery({ state, notification, subscribers }: HookReport) {
  if (!notification) return <>Nothing waiting</>;
  const { status, scheduledFor, attempts, lastAttempted } = notification;
  if (state === 'scheduled' && status === 'CLAIMED') return <>Delivering</>;
  if (state === 'scheduled') {
    return (
      <>
        Scheduled for <Time iso={scheduledFor} />
      </>
    );
  }
  const tried = lastAttempted && (
    <>
      Last tried <Time iso={lastAttempted} />.
    </>
  );
  return (
    <>
      <div class={state}>{state === 'gave-up' ? `Gave up after ${plural(attempts, 'attempt')}` : `Failing, ${plural(attempts, 'attempt')} so far`}</div>
      {state === 'gave-up' && (
        <div class="detail">
          Due <Time iso={scheduledFor} />. {tried}
        </div>
      )}
      {state === 'failing' && (
        <div class="detail">
          {tried}
          {status === 'PENDING' && (
            <>
              {' '}
              Next attempt <Time iso={scheduledFor} />.
            </>
          )}
        </div>
      )}
      {subscribers === 0 && <div class="detail">No handler is subscribed on the instance that answered.</div>}
    </>
  );
}

function Time({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={iso}>
      {formatDateTime(iso)}
    </time>
  );
}
