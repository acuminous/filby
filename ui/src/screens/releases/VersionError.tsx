import { Notice } from '../../components/Notice';

export function VersionError({ servers }: { servers: string[] }) {
  if (servers.length === 0) return null;
  return (
    <div class="version-error-row">
      {servers.map((server) => (
        <Notice key={server} kind="error" role="alert">
          Error retrieving {server} server package version
        </Notice>
      ))}
    </div>
  );
}
