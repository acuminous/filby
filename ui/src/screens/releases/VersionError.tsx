import { Notice } from '../../components/Notice';

export function VersionError({ server }: { server: string }) {
  return (
    <div class="version-error-row">
      <Notice kind="error" role="alert">
        Error retrieving {server} server package version
      </Notice>
    </div>
  );
}
