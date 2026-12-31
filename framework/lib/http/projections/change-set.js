import { HttpError, findProjection, getValue, getInteger, getTimestamp, json } from '../handler.js';

const routes = [
  [/^\/changeset$/, getChangeSet],
];

async function getChangeSet(filby, _, url) {
  const projection = await getProjection(filby, url);
  const at = getTimestamp(url, 'at');
  const changeSet = await filby.getChangeSetInForce({ projection, at });
  if (!changeSet) throw new HttpError(404, notInForce(projection, at));
  return json(200, changeSet, { ETag: `"${changeSet.entityTag}"`, 'Last-Modified': changeSet.lastModified.toUTCString(), 'Cache-Control': 'no-cache' });
}

async function getProjection(filby, url) {
  const name = getValue(url, 'projection');
  if (name === null && !url.searchParams.has('version')) return undefined;
  if (name === null) throw new HttpError(400, "Missing query parameter 'projection'");
  const version = getInteger(url, 'version');
  return filby.withTransaction((tx) => findProjection(tx, name, version));
}

function notInForce(projection, at) {
  if (!projection) return at === undefined ? 'No change set is in force' : `No change set is in force at ${at}`;
  return at === undefined ? `Projection '${projection.key}' has no current change set` : `Projection '${projection.key}' has no change set in force at ${at}`;
}

export { routes, notInForce };
