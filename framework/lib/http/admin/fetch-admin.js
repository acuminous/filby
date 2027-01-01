import { createFetch } from '../create-fetch.js';
import { ENTITY_REFERENCE, PROJECTION_REFERENCE, ERROR, UNSERVABLE_VALUE } from '../openapi.js';
import * as projections from '../declarations/projections.js';
import * as entities from '../declarations/entities.js';
import * as entityChangeSets from '../entity-data/change-sets.js';
import * as entityAggregate from '../entity-data/aggregate.js';
import * as entityDelta from '../entity-data/delta.js';
import * as entityPreprocess from '../entity-data/preprocess.js';
import * as enums from '../declarations/enums.js';
import * as hooks from '../declarations/hooks.js';
import * as status from '../status/hooks.js';
import * as appliedMigrations from '../migrations/applied.js';
import * as instances from '../instances/list.js';

export const fetchAdmin = createFetch({
  resources: [
    { ...projections, cacheControl: 'no-cache' },
    { ...entities, cacheControl: 'no-cache' },
    { ...entityChangeSets, cacheControl: 'no-cache' },
    { ...entityAggregate, cacheControl: 'no-cache' },
    { ...entityDelta, cacheControl: 'no-cache' },
    { ...entityPreprocess, cacheControl: 'no-store' },
    { ...enums, cacheControl: 'no-cache' },
    { ...hooks, cacheControl: 'no-cache' },
    { ...status, cacheControl: 'no-store' },
    { ...appliedMigrations, cacheControl: 'no-cache' },
    { ...instances, cacheControl: 'no-cache' },
  ],
  schemas: { EntityReference: ENTITY_REFERENCE, ProjectionReference: PROJECTION_REFERENCE, Error: ERROR, UnservableValue: UNSERVABLE_VALUE },
});
