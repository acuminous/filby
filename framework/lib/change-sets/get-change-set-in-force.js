import { toChangeSet } from '../mappers.js';
import { sql } from '../database/sql.js';

async function getChangeSetInForce(tx, { projection, at } = {}) {
  const { rows } = projection ? await tx.query(sql.changeSets.getInForceForProjection, [projection.id, at]) : await tx.query(sql.changeSets.getInForce, [at]);
  return rows.map(toChangeSet)[0];
}

export { getChangeSetInForce };
