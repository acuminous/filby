import type { ComponentChildren } from 'preact';

import { type HookReport, type Trouble, troubled, worstFirst } from '../hookStatus';
import { IndexTable } from './IndexTable';
import { Moment } from './Time';
import { Warning } from './Warning';

export type HookStatusRow = { key: string; cells: ComponentChildren; report: HookReport };

type Props = { columns: string[]; rows: HookStatusRow[] };

const MARKS: Record<Trouble, string> = { 'gave-up': 'Failed', error: 'Error', failing: 'Failing', overdue: 'Overdue' };

export function HookStatusTable({ columns, rows }: Props) {
  const ordered = worstFirst(rows.map((row) => ({ ...row, state: row.report.state })));
  return (
    <IndexTable columns={['', ...columns, 'Scheduled', 'Last attempt', 'Status']}>
        {ordered.map(({ key, cells, report, state }) => (
          <tr key={key} class={troubled(state) ? state : undefined}>
            <td class="mark">{troubled(state) && <Warning kind={state} label={MARKS[state]} />}</td>
            {cells}
            <td class="xl:whitespace-nowrap">{report.notification && state !== 'gave-up' && <Moment iso={report.notification.scheduledFor} />}</td>
            <td class="xl:whitespace-nowrap">{report.lastAttempt && <Moment iso={report.lastAttempt} />}</td>
            <td>
              <Delivery {...report} />
            </td>
          </tr>
        ))}
      </IndexTable>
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
        {subscribers === 0 && <div class="detail">Missing handler</div>}
      </>
    );
  }
  return <>{notification.status === 'CLAIMED' ? 'Running' : 'Pending'}</>;
}
