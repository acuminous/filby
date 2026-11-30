import type { ComponentChildren } from 'preact';

import { type HookReport, type Trouble, logged, troubled, worstFirst } from '../hookStatus';
import type { Polling } from '../types';
import { IndexTable } from './IndexTable';
import { Time } from './Time';
import { Warning } from './Warning';

export type HookStatusRow = { key: string; cells: ComponentChildren; report: HookReport };

type Props = { server: string; columns: string[]; rows: HookStatusRow[]; polling: Polling };

const MARKS: Record<Trouble, string> = { 'gave-up': 'Failed', error: 'Error', failing: 'Failing', overdue: 'Overdue' };

export function HookStatusTable({ server, columns, rows, polling }: Props) {
  const ordered = worstFirst(rows.map((row) => ({ ...row, state: row.report.state })));
  return (
    <>
      <IndexTable columns={['', ...columns, 'Scheduled', 'Last attempt', 'Status']}>
        {ordered.map(({ key, cells, report, state }) => (
          <tr key={key} class={troubled(state) ? state : undefined}>
            <td class="mark">{troubled(state) && <Warning kind={state} label={MARKS[state]} />}</td>
            {cells}
            <td class="xl:whitespace-nowrap">{report.notification && state !== 'gave-up' && <Time iso={report.notification.scheduledFor} />}</td>
            <td class="xl:whitespace-nowrap">{report.lastAttempt && <Time iso={report.lastAttempt} />}</td>
            <td>
              <Delivery {...report} />
            </td>
          </tr>
        ))}
      </IndexTable>
      <Polled server={server} polling={polling} errors={ordered.some(({ state }) => logged(state))} />
    </>
  );
}

export function Covered({ children }: { children: string | undefined }) {
  return children ? <td class="xl:whitespace-nowrap">{children}</td> : <td class="mono">*</td>;
}

function Delivery({ state, notification, subscribers, maxAttempts }: HookReport) {
  if (!notification) return <>OK</>;
  if (state === 'error') return <div class="error">Error</div>;
  if (state === 'overdue') return <div class="overdue">Overdue</div>;
  if (state === 'gave-up' || state === 'failing') {
    return (
      <>
        <div class={state}>
          {state === 'gave-up' ? 'Failed' : 'Failing'} ({notification.attempts}/{maxAttempts})
        </div>
        {subscribers === 0 && <div class="detail">No handler is subscribed on the instance that answered.</div>}
      </>
    );
  }
  return <>{notification.status === 'CLAIMED' ? 'Running' : 'Pending'}</>;
}

function Polled({ server, polling: { started, lastSuccessfulPollAt }, errors }: { server: string; polling: Polling; errors: boolean }) {
  const polled = started ? lastSuccessfulPollAt : null;
  if (!polled && !errors) return null;
  return (
    <p class="logs">
      {polled && (
        <>
          Last polled <Time iso={polled} />
          {errors && '. '}
        </>
      )}
      {errors && `See Filby ${server} server error logs for more details.`}
    </p>
  );
}
