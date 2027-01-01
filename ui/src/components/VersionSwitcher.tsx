type Props = { version: number; versions: number[]; href: (version: number) => string };

export function VersionSwitcher({ version, versions, href }: Props) {
  if (versions.length < 2) {
    return (
      <span class="versions">
        <span>v{version}</span>
      </span>
    );
  }
  return (
    <nav class="versions" aria-label="Version">
      {versions.map((candidate) => (
        <a key={candidate} href={href(candidate)} aria-current={candidate === version ? 'page' : undefined}>
          v{candidate}
        </a>
      ))}
    </nav>
  );
}
