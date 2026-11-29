import type { ComponentChildren } from 'preact';
import { useLocation, useRoute } from 'preact-iso';

import { keyQuery } from '../../address';
import { getEntityChangeSets } from '../../api/entities';
import { ApiError } from '../../api/http';
import { Filters } from '../../components/Filters';
import { ErrorMessage, Loading } from '../../components/Status';
import { TabStrip } from '../../components/TabStrip';
import { Timeline } from '../../components/Timeline';
import { Trail } from '../../components/Trail';
import { VersionSwitcher } from '../../components/VersionSwitcher';
import { keyFilters, readFilters, withFilter } from '../../filters';
import { plural } from '../../format';
import { both, useEscape, useQuery, useResource } from '../../hooks';
import { useEntity, useLists, useMatchingChangeSets, versionsOf } from '../../model';
import { resolveChangeSet } from '../../resolveChangeSet';
import { ENTITY_TABS, type EntityTab, entityDataPath, entityPath, indexPath, parseVersion } from '../../routes';
import { useServer } from '../../server';
import type { EntityChangeSet, EntityDeclaration, Server } from '../../types';
import { Design } from './Design';

const LABELS: Record<EntityTab, string> = { timeline: 'Timeline', design: 'Design' };

export function Entity() {
  const { params } = useRoute();
  const server = useServer();
  const name = params.name ?? '';
  const version = parseVersion(params.version ?? '');
  const tab = ENTITY_TABS.find((candidate) => candidate === (params.tab ?? 'timeline'));
  useEscape(indexPath(server.id, 'entities'));
  if (version === undefined || !tab) {
    return (
      <>
        <Trail server={server} kind="entities" crumbs={[{ label: name }]} />
        <Header name={name} />
        <ErrorMessage error={new ApiError(404, `No screen for ${location.pathname}`)} />
      </>
    );
  }
  return <Page server={server} name={name} version={version} tab={tab} />;
}

type PageProps = { server: Server; name: string; version: number; tab: EntityTab };

function Page({ server, name, version, tab }: PageProps) {
  const query = useQuery();
  const lists = useLists(server.id);
  const entity = useEntity(server.id, name, version);
  const changeSets = useResource(() => getEntityChangeSets(server.id, name, version), `${server.id}/${name}/${version}`);
  const timeline = both(entity, changeSets);
  const filters = keyQuery(query, entity.status === 'ready' ? keyFilters(entity.data) : []);
  return (
    <>
      <Trail server={server} kind="entities" crumbs={[{ label: `${name} v${version}` }]} />
      <Header name={name} description={entity.status === 'ready' ? entity.data.description : null}>
        <VersionSwitcher version={version} versions={lists.status === 'ready' ? versionsOf(lists.data.entities, name) : []} href={(other) => entityPath(server.id, name, other, tab)} />
      </Header>
      <TabStrip
        label="Entity"
        tabs={ENTITY_TABS.map((candidate) => ({
          label: LABELS[candidate],
          href: entityPath(server.id, name, version, candidate, filters),
          current: candidate === tab,
          count: candidate === 'timeline' && changeSets.status === 'ready' ? changeSets.data.length : undefined,
        }))}
      />
      {tab === 'timeline' && (
        <>
          {timeline.status === 'loading' && <Loading />}
          {timeline.status === 'error' && <ErrorMessage error={timeline.error} />}
          {timeline.status === 'ready' && <Changes server={server} entity={timeline.data[0]} changeSets={timeline.data[1]} />}
        </>
      )}
      {tab === 'design' && (
        <>
          {entity.status === 'loading' && <Loading />}
          {entity.status === 'error' && <ErrorMessage error={entity.error} />}
          {entity.status === 'ready' && <Design server={server.id} entity={entity.data} />}
        </>
      )}
    </>
  );
}

type ChangesProps = { server: Server; entity: EntityDeclaration; changeSets: EntityChangeSet[] };

function Changes({ server, entity, changeSets }: ChangesProps) {
  const { route } = useLocation();
  const query = useQuery();
  const { name, version } = entity;
  const parameters = keyFilters(entity);
  const filters = keyQuery(query, parameters);
  const matching = useMatchingChangeSets(server.id, entity, changeSets, filters);
  return (
    <>
      <div class="documents-filters">
        <Filters parameters={parameters} filters={readFilters(parameters, query)} options={() => undefined} onChange={(parameter, values) => route(entityPath(server.id, name, version, 'timeline', keyQuery(withFilter(query, parameter, values), parameters)))} />
        {matching.status === 'ready' && (
          <span class="documents-total">
            <b>{matching.data.length}</b> {matching.data.length === 1 ? 'change set' : 'change sets'}
          </span>
        )}
      </div>
      {matching.status === 'loading' && <Loading />}
      {matching.status === 'error' && <ErrorMessage error={matching.error} />}
      {matching.status === 'ready' && <Timeline changeSets={matching.data} live={resolveChangeSet(changeSets, new Date())?.id} migrationsUrl={server.migrationsUrl} href={(id) => entityDataPath(server.id, name, version, id, filters)} detail={touched} />}
    </>
  );
}

function touched({ set, deleted }: EntityChangeSet) {
  return `${plural(set, 'record')} set${deleted > 0 ? `, ${deleted} deleted` : ''}`;
}

function Header({ name, description, children }: { name: string; description?: string | null; children?: ComponentChildren }) {
  return (
    <header class="page-header tabbed">
      <div>
        <div class="title">
          <h1>{name}</h1>
          {children}
        </div>
        {description && <p class="description">{description}</p>}
      </div>
    </header>
  );
}
