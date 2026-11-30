import { useMemo } from 'preact/hooks';
import { useLocation, useRoute } from 'preact-iso';

import { PARTS, arrange, keyQuery, partIn, recordsQuery, withView } from '../../address';
import { getEntityChangeSets, getRecords, recordsRoute, recordsUrl } from '../../api/entities';
import { ApiError } from '../../api/http';
import { ChangeSetPicker } from '../../components/ChangeSetPicker';
import { CopyButton } from '../../components/CopyButton';
import { Download } from '../../components/Download';
import { Filters } from '../../components/Filters';
import { MigrationFile } from '../../components/MigrationFile';
import { Paging } from '../../components/Paging';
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
import { adminRequest, useServer } from '../../server';
import type { EntityChangeSet, EntityDeclaration, ProjectionParameter, Server } from '../../types';
import { Aggregate, Delta } from './Records';

const PAGING = { pageSize: 100, pageMax: 1000 };
const NONE = { set: 0, deleted: 0 };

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
  const records = recordsQuery(query, parameters);
  const url = recordsUrl(server.id, name, version, part, changeSetId, records);
  const request = adminRequest(server, recordsRoute(name, version, part, changeSetId, records));
  const page = useResource(() => getRecords(url), url);
  const matching = useMatchingChangeSets(server.id, entity, changeSets, keyQuery(query, parameters));
  const rows = useMemo(() => (page.status === 'ready' ? JSON.parse(page.data.body) : []), [page]);

  const at = (next: URLSearchParams, id = changeSetId) => entityDataPath(server.id, name, version, id, arrange(next, parameters));
  const without = (...keys: string[]) => {
    const next = new URLSearchParams(query);
    for (const key of keys) next.delete(key);
    return next;
  };
  const filter = (parameter: ProjectionParameter, values: string[]) => route(at(withFilter(without('fby_page'), parameter, values)));
  const turn = (number: number) => {
    const next = without('fby_page');
    if (number > 1) next.set('fby_page', String(number));
    route(at(next));
  };
  const resize = (size: number | undefined) => {
    const next = without('fby_page', 'fby_page_size');
    if (size) next.set('fby_page_size', String(size));
    route(at(next));
  };

  const shown = changeSets.find(({ id }) => id === changeSetId);
  const reissue = changeSets.find(({ reissuedFrom }) => reissuedFrom === changeSetId);
  const counted = page.status === 'ready' && matching.status === 'ready' ? countsOf(matching.data, shown ?? reissue, page.data.total) : undefined;
  const fields = carriedAt(entity.fields, changeSetId);
  const formats = part === 'delta' ? ['csv'] : ['csv', 'json'];
  return (
    <>
      <div class="documents-bar">
        <ChangeSetPicker changeSets={changeSets} current={changeSetId} live={resolveChangeSet(changeSets, new Date())?.id} href={(id) => at(without('fby_page'), id)} />
        <span class="spacer" />
        <ViewSwitch views={PARTS} view={part} href={(other) => at(withView(without('fby_page'), other))} />
        <Download files={formats.map((format) => ({ label: format.toUpperCase(), href: recordsUrl(server.id, name, version, part, changeSetId, new URLSearchParams([...records, ['fby_format', format]])), filename: `${name} v${version} change set ${changeSetId} ${part}.${format}` }))} />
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
                <MigrationFile migrationsUrl={server.migrationsUrl} migration={shown.migration} />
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
          Re-issued as <a href={at(without('fby_page'), reissue.id)}>change set {reissue.id}</a>
        </p>
      )}
      <div class="request">
        <span class="verb">GET</span>
        <code class="url">{request}</code>
        <CopyButton text={request} />
      </div>
      {page.status === 'loading' && <Loading />}
      {page.status === 'error' && <ErrorMessage error={page.error} />}
      {page.status === 'ready' && (
        <>
          {part === 'delta' ? <Delta fields={fields} entries={rows} /> : <Aggregate fields={fields} records={rows} />}
          <Paging paging={PAGING} page={Number(query.get('fby_page') ?? 1)} size={Math.min(query.has('fby_page_size') ? Number(query.get('fby_page_size')) : PAGING.pageSize, PAGING.pageMax)} total={page.data.total} prev={page.data.prev} next={page.data.next} noun={part === 'aggregate' ? 'record' : undefined} onPage={turn} onSize={resize} />
        </>
      )}
    </>
  );
}

// A superseded change set is not listed, but its re-issue holds the same frames. Nothing counts the frames of any other unlisted change set, so its count is known only when it has none.
function countsOf(matching: EntityChangeSet[], listed: EntityChangeSet | undefined, entries: number) {
  if (listed) return matching.find(({ id }) => id === listed.id) ?? NONE;
  return entries === 0 ? NONE : undefined;
}
