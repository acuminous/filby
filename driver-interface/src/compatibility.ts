import semver from 'semver';

const options = { includePrerelease: true };

export function isCompatible(driverVersion: string, uiVersion: string): boolean {
  if (!semver.valid(driverVersion) || !semver.valid(uiVersion)) return false;
  return semver.satisfies(driverVersion, `^${uiVersion}`, options) || semver.satisfies(uiVersion, `^${driverVersion}`, options);
}
