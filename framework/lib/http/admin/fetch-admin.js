import { createFetch } from '../create-fetch.js';
import { ENTITY_REFERENCE, PROJECTION_REFERENCE, ERROR } from '../openapi.js';
import * as projections from '../declarations/projections.js';
import * as entities from '../declarations/entities.js';
import * as enums from '../declarations/enums.js';
import * as hooks from '../declarations/hooks.js';
import * as status from '../status/hooks.js';

export const fetchAdmin = createFetch({
  resources: [
    { ...projections, cacheControl: 'no-cache' },
    { ...entities, cacheControl: 'no-cache' },
    { ...enums, cacheControl: 'no-cache' },
    { ...hooks, cacheControl: 'no-cache' },
    { ...status, cacheControl: 'no-store' },
  ],
  schemas: { EntityReference: ENTITY_REFERENCE, ProjectionReference: PROJECTION_REFERENCE, Error: ERROR },
});
