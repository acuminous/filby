import { ArrowUpRight } from 'lucide-preact';
import { useMemo } from 'preact/hooks';
import { useLocation, useRoute } from 'preact-iso';

import { KEYS, PARTS, VIEWS, arrange, keyQuery, partIn, recordsQuery, viewIn, withPart, withView } from '../../address';
import { getEntityChangeSets, getEntityPaging, getRecords, recordsUrl } from '../../api/entities';
import { ApiError, parseRows } from '../../api/http';
import { getOrigin } from '../../api/releases';
import { ChangeSetPicker } from '../../components/ChangeSetPicker';
import { Filters } from '../../components/Filters';
import { MigrationFile } from '../../components/MigrationFile';
import { Paging } from '../../components/Paging';
import { ResponseBody } from '../../components/ResponseBody';
import { ErrorMessage, Loading } from '../../components/Status';
import { Time } from '../../components/Time';
import { Trail } from '../../components/Trail';
import { VersionSwitcher } from '../../components/VersionSwitcher';
import { ViewSwitch } from '../../components/ViewSwitch';
import { carriedAt } from '../../delta';
import { keyFilters, readFilters, withFilter } from '../../filters';
import { both, useEscape, useQuery, useResource } from '../../hooks';
import { useEntity, useLists, useMatchingChangeSets, versionsOf } from '../../model';
import { resolveChangeSet } from '../../resolveChangeSet';
import { entityDataPath, entityPath, parseVersion } from '../../routes';
import { useServer } from '../../server';
import type { EntityChangeSet, EntityDeclaration, ProjectionPaging, ProjectionParameter, Server } from '../../types';
import { Aggregate, Delta } from './Records';

const PAGING = { pageSize: 100, pageMax: 1000 };
const PLACE = ['fby_page', ...KEYS];
const NONE = { set: 0, deleted: 0 };
const ORIGIN_TIMEOUT = 10000;
const WEB_ADDRESS = /^https?:\/\//i;

export function EntityData() {
  const { params } = useRoute();
  const server = useServer();
  const version = parseVersion(params.version ?? '');
  if (version === undefined) return <ErrorMessage error={new ApiError(404, `No screen for ${location.pathname}`)} />;
  return <Screen server={server} name={params.name ?? ''} version={version} changeSetId={Number(params.id)} />;
}

type ScreenProps = { server: Server; name: string; version: number; changeSetId: number };

function Screen({ server, name, version, changeSetId }: ScreenProps) {
  const query = useQuery();
  const lists = useLists(server.id);
  const resource = both(
    useEntity(server.id, name, version),
    useResource(() => getEntityChangeSets(server.id, name, version), `${server.id}/${name}/${version}`),
  );
  const timeline = entityPath(server.id, name, version, 'timeline', keyQuery(query, resource.status === 'ready' ? keyFilters(resource.data[0]) : []));
  useEscape(timeline);
  return (
    <>
      <Trail server={server} kind="entities" crumbs={[{ label: `${name} v${version}`, href: timeline }, { label: `Change set ${changeSetId}` }]} />
      <header class="page-header compact">
        <div class="title">
          <h1>{name}</h1>
          <VersionSwitcher version={version} versions={lists.status === 'ready' ? versionsOf(lists.data.entities, name) : []} href={(other) => entityPath(server.id, name, other)} />
        </div>
      </header>
      {resource.status === 'loading' && <Loading />}
      {resource.status === 'error' && <ErrorMessage error={resource.error} />}
      {resource.status === 'ready' && <Results server={server} changeSetId={changeSetId} entity={resource.data[0]} changeSets={resource.data[1]} />}
    </>
  );
}

type ResultsProps = { server: Server; changeSetId: number; entity: EntityDeclaration; changeSets: EntityChangeSet[] };

function Results({ server, changeSetId, entity, changeSets }: ResultsProps) {
  const { route } = useLocation();
  const query = useQuery();
  const { name, version } = entity;
  const parameters = useMemo(() => keyFilters(entity), [entity]);
  const part = partIn(query);
  const view = part === 'aggregate' ? viewIn(query) : 'table';
  const url = recordsUrl(server.id, name, version, part, changeSetId, recordsQuery(query, parameters, view));
  const page = useResource(async () => {
    const read = await getRecords(url);
    return { ...read, rows: view === 'csv' ? [] : parseRows<never>(read.body) };
  }, url);
  const turned = KEYS.some((key) => query.has(key));
  const number = turned ? Math.max(Number(query.get('fby_page')) || 1, 1) : 1;
  const firstUrl = recordsUrl(server.id, name, version, part, changeSetId, recordsQuery(first(query), parameters));
  const count = useResource(async () => (turned ? (await getRecords(firstUrl).catch(() => undefined))?.total : undefined), turned ? firstUrl : '');
  const limits = useResource(async () => (await getEntityPaging(server.id).catch(() => undefined)) ?? PAGING, server.id);
  const matching = useMatchingChangeSets(server.id, entity, changeSets, keyQuery(query, parameters));

  const at = (next: URLSearchParams, id = changeSetId) => entityDataPath(server.id, name, version, id, arrange(next, parameters));
  const without = (...keys: string[]) => {
    const next = new URLSearchParams(query);
    for (const key of keys) next.delete(key);
    return next;
  };
  const filter = (parameter: ProjectionParameter, values: string[]) => route(at(withFilter(without(...PLACE), parameter, values)));
  const turn = (to: number) => {
    const next = without(...PLACE);
    const [name, key] = page.status !== 'ready' ? [] : to > number ? ['fby_after', page.data.after] : ['fby_before', page.data.before];
    if (to > 1 && name && key !== undefined) {
      next.set(name, key);
      next.set('fby_page', String(to));
    }
    route(at(next));
  };
  const resize = (size: number | undefined) => {
    const next = without(...PLACE, 'fby_page_size');
    if (size) next.set('fby_page_size', String(size));
    route(at(next));
  };

  const shown = changeSets.find(({ id }) => id === changeSetId);
  const file = server.driver ? shown?.migration?.name : undefined;
  const read = useResource(async () => (file === undefined ? undefined : getOrigin(server.id, file, server.releases?.retryInterval ?? ORIGIN_TIMEOUT).catch(() => undefined)), `${server.id}/${file ?? ''}`);
  const origin = read.status === 'ready' ? read.data : undefined;
  const reissue = changeSets.find(({ reissuedFrom }) => reissuedFrom === changeSetId);
  const total = page.status === 'ready' && count.status === 'ready' ? (page.data.total ?? count.data) : undefined;
  const counted = page.status === 'ready' && count.status === 'ready' && matching.status === 'ready' ? countsOf(matching.data, shown ?? reissue, total) : undefined;
  const fields = carriedAt(entity.fields, changeSetId);
  return (
    <>
      <div class="documents-bar">
        <ChangeSetPicker changeSets={changeSets} current={changeSetId} live={resolveChangeSet(changeSets, new Date())?.id} href={(id) => at(without(...PLACE), id)} />
        <span class="spacer" />
        {part === 'aggregate' && <ViewSwitch views={VIEWS} view={view} href={(other) => at(withView(query, other))} />}
        <ViewSwitch label="Data" views={PARTS} view={part} href={(other) => at(withPart(without(...PLACE, 'fby_view'), other))} />
      </div>
      {shown && (
        <dl class="change-set-details">
          <div>
            <dt>Effective from</dt>
            <dd>
              <Time iso={shown.effective} />
            </dd>
          </div>
          <div>
            <dt>Applied</dt>
            <dd>
              <Time iso={shown.lastModified} />
            </dd>
          </div>
          {shown.migration && (
            <div>
              <dt>File</dt>
              <dd>
                <MigrationFile migration={shown.migration} />
              </dd>
            </div>
          )}
          {origin && (
            <div>
              <dt>Author</dt>
              <dd>{origin.author.name}</dd>
            </div>
          )}
          {origin?.approver && (
            <div>
              <dt>Approved by</dt>
              <dd>{origin.approver.name}</dd>
            </div>
          )}
          {origin?.link && WEB_ADDRESS.test(origin.link) && (
            <div>
              <dt>Commit</dt>
              <dd>
                <a class="file" href={origin.link} target="_blank" rel="noreferrer">
                  View
                  <ArrowUpRight size={12} aria-hidden="true" />
                </a>
              </dd>
            </div>
          )}
        </dl>
      )}
      <div class="documents-filters">
        <Filters parameters={parameters} filters={readFilters(parameters, query)} options={() => undefined} onChange={filter} />
        {part === 'delta' && counted && (
          <span class="documents-total">
            <b>{counted.set}</b> set · <b>{counted.deleted}</b> deleted
          </span>
        )}
      </div>
      {!shown && reissue && (
        <p class="documents-note">
          Re-issued as <a href={at(without(...PLACE), reissue.id)}>change set {reissue.id}</a>
        </p>
      )}
      {(page.status === 'loading' || limits.status === 'loading' || count.status === 'loading') && <Loading />}
      {page.status === 'error' && <ErrorMessage error={page.error} />}
      {page.status === 'ready' && limits.status === 'ready' && count.status === 'ready' && (
        <>
          {part === 'delta' && <Delta fields={fields} entries={page.data.rows} />}
          {part === 'aggregate' && view === 'table' && <Aggregate fields={fields} records={page.data.rows} />}
          {view !== 'table' && <ResponseBody body={page.data.body} rows={page.data.rows} format={view} filename={`${name} v${version} change set ${changeSetId} aggregate.${view}`} />}
          <Paging paging={limits.data} page={number} size={sizeIn(query, limits.data)} total={total ?? (number - 1) * sizeIn(query, limits.data) + page.data.rows.length} more={total === undefined} prev={page.data.before !== undefined} next={page.data.after !== undefined} onPage={turn} onSize={resize} />
        </>
      )}
    </>
  );
}

// A superseded change set is not listed, but its re-issue holds the same frames. Nothing counts the frames of any other unlisted change set, so its count is known only when it has none.
function countsOf(matching: EntityChangeSet[], listed: EntityChangeSet | undefined, entries: number | undefined) {
  if (listed) return matching.find(({ id }) => id === listed.id) ?? NONE;
  return entries === 0 ? NONE : undefined;
}

function first(query: URLSearchParams) {
  const next = new URLSearchParams(query);
  for (const key of KEYS) next.delete(key);
  next.set('fby_page_size', '1');
  return next;
}

function sizeIn(query: URLSearchParams, { pageSize, pageMax }: ProjectionPaging) {
  return Math.min(query.has('fby_page_size') ? Number(query.get('fby_page_size')) : pageSize, pageMax);
}
