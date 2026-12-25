const SEMANTIC = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const NUMERIC = /^\d+$/;

type Semantic = { core: number[]; prerelease: string[] | undefined };

export function versionRange(reported: (string | null)[]): string | undefined {
  const versions = [...new Set(reported.filter((version) => version !== null))].sort(compare);
  if (versions.length < 2) return versions[0];
  return `${versions[0]} – ${versions.at(-1)}`;
}

export function lowestVersion(reported: (string | null)[]): string | undefined {
  return reported.filter((version) => version !== null).sort(compare)[0];
}

export function isSemantic(version: string) {
  return SEMANTIC.test(version);
}

export function compareVersions(one: string, other: string) {
  const [a, b] = [parse(one), parse(other)];
  if (a && b) return compareSemantic(a, b);
  if (a || b) return a ? 1 : -1;
  return compareText(one, other);
}

function compare(one: string, other: string) {
  return compareVersions(one, other) || compareText(one, other);
}

function parse(version: string): Semantic | undefined {
  const match = version.match(SEMANTIC);
  if (!match) return undefined;
  return { core: [Number(match[1]), Number(match[2]), Number(match[3])], prerelease: match[4]?.split('.') };
}

function compareSemantic(a: Semantic, b: Semantic) {
  const core = a.core.map((part, index) => part - (b.core[index] as number)).find((difference) => difference !== 0);
  if (core) return core;
  if (!a.prerelease || !b.prerelease) return Number(Boolean(b.prerelease)) - Number(Boolean(a.prerelease));
  return comparePrerelease(a.prerelease, b.prerelease);
}

function comparePrerelease(a: string[], b: string[]) {
  for (const [index, one] of a.entries()) {
    const other = b[index];
    if (other === undefined) return 1;
    const difference = compareIdentifier(one, other);
    if (difference) return difference;
  }
  return a.length - b.length;
}

function compareIdentifier(one: string, other: string) {
  const [a, b] = [NUMERIC.test(one), NUMERIC.test(other)];
  if (a && b) return Number(one) - Number(other);
  if (a || b) return a ? -1 : 1;
  return compareText(one, other);
}

function compareText(one: string, other: string) {
  if (one === other) return 0;
  return one < other ? -1 : 1;
}
