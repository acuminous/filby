import { CircleAlert, RefreshCw } from 'lucide-preact';

import { useStatusRefresh } from '../markers';
import type { Server } from '../types';

type Props = { busy: boolean; seconds: number | undefined; failed?: boolean; onClick: () => void };

export function Refresh({ busy, seconds, failed = false, onClick }: Props) {
  const Icon = failed && !busy ? CircleAlert : RefreshCw;
  return (
    <button type="button" class={failed && !busy ? 'btn btn-sm refresh failed' : 'btn btn-sm refresh'} disabled={busy} onClick={onClick}>
      <Icon size={14} aria-hidden="true" class={busy ? 'turning' : undefined} />
      {busy ? 'Refreshing' : 'Refresh'}
      {!busy && seconds !== undefined && <span class="count">{seconds}s</span>}
    </button>
  );
}

export function StatusRefresh({ server }: { server: Server }) {
  const { busy, seconds, failed, refresh } = useStatusRefresh(server);
  return <Refresh busy={busy} seconds={seconds} failed={failed} onClick={refresh} />;
}
