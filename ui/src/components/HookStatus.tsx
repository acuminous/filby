import type { ComponentChildren } from 'preact';

import { plural } from '../format';
import { type HookReport, troubled, worstFirst } from '../hookStatus';
import { IndexTable } from './IndexTable';
import { Time } from './Time';
import { Warning } from './Warning';

export type HookStatusRow = { key: string; cells: ComponentChildren; report: HookReport };

type Props = { server: string; columns: string[]; rows: HookStatusRow[] };

export function HookStatusTable({ server, columns, rows }: Props) {
  const ordered = worstFirst(rows.map((row) => ({ ...row, state: row.report.state })));
  return (
    <>
      <IndexTable columns={['', ...columns, 'Last success', 'Status']}>
        {ordered.map(({ key, cells, report, state }) => (
          <tr key={key} class={troubled(state) ? state : undefined}>
            <td class="mark">
              {state === 'gave-up' && <Warning kind="gave-up" label="Gave up" />}
              {state === 'failing' && <Warning kind="failing" label="Failing" />}
            </td>
            {cells}
            <td class="xl:whitespace-nowrap">{report.lastSuccess ? <Time iso={report.lastSuccess} /> : 'Never'}</td>
            <td>
              <Delivery {...report} />
            </td>
          </tr>
        ))}
      </IndexTable>
      {ordered.some(({ state }) => troubled(state)) && <p class="logs">Please see the Filby {server} error logs for more details.</p>}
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
