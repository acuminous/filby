import { Time } from './Time';

const INSTANT = /^(timestamptz|timestamp with time zone)$/i;

export function Value({ type, value }: { type: string; value: unknown }) {
  if (value === null || value === undefined) return <span class="null">null</span>;
  if (typeof value === 'string' && INSTANT.test(type)) return <Time iso={value} />;
  if (Array.isArray(value)) {
    if (value.length === 0) return <span class="null">empty</span>;
    return (
      <>
        {value.map((item, index) => (
          <span key={String(index)}>
            {index > 0 && ', '}
            <Value type={type.replace(/\[\]$/, '')} value={item} />
          </span>
        ))}
      </>
    );
  }
  if (typeof value === 'boolean') return <code>{String(value)}</code>;
  if (typeof value === 'object') return <code>{JSON.stringify(value)}</code>;
  return <>{String(value)}</>;
}
