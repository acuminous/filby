import { enumOf, useLists } from '../model';
import { enumPath } from '../routes';

export function FieldType({ server, type }: { server: string; type: string }) {
  const lists = useLists(server);
  const enumeration = lists.status === 'ready' ? enumOf(type, lists.data.enums) : undefined;
  if (!enumeration) return <>{type}</>;
  return (
    <a class="ref" href={enumPath(server, enumeration.name)}>
      {type}
    </a>
  );
}
