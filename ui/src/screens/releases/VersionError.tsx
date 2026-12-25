import { TriangleAlert } from 'lucide-preact';

export function VersionError({ server }: { server: string }) {
  return (
    <div class="version-error-row">
      <p class="version-error" role="alert">
        <TriangleAlert aria-hidden="true" />
        <span>Error retrieving {server} server package version</span>
      </p>
    </div>
  );
}
