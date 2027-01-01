import { useMemo } from 'preact/hooks';
import { useLocation, useRoute } from 'preact-iso';

import { type View, apiQuery, arrange, openIn, toggle, viewIn, withOpen, withView } from '../../address';
import { getEntity } from '../../api/entities';
import { ApiError, parseRows } from '../../api/http';
import { documentsRoute, documentsUrl, getChangeSets, getDocuments, getOffered, getProjection } from '../../api/projections';
import { type Kind, NOTHING, type Offered, choicesIn, hasNests, narrow, refuses, withChoice } from '../../choice';
import { ChangeSetPicker } from '../../components/ChangeSetPicker';
import { Choices } from '../../components/Choices';
import { DocumentTable } from '../../components/DocumentTable';
import { Filters } from '../../components/Filters';
import { Paging } from '../../components/Paging';
import { ResponseBody } from '../../components/ResponseBody';
import { Empty, ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { VersionSwitcher } from '../../components/VersionSwitcher';
import { ViewSwitch } from '../../components/ViewSwitch';
import { optionsFor, readFilters, withFilter } from '../../filters';
import { both, useEscape, useQuery, useResource } from '../../hooks';
import { useLists, versionsOf } from '../../model';
import { resolveChangeSet } from '../../resolveChangeSet';
import { changeSetsPath, documentsPath, parseVersion } from '../../routes';
import { apiRequest, useServer } from '../../server';
import { inferShape, shapeOf } from '../../shape';
import { type Level, structure } from '../../structure';
import type { Document, EntityDeclaration, EnumDeclaration, ProjectionChangeSet, ProjectionDeclaration, ProjectionParameter, Server } from '../../types';

export function Documents() {
  const { params } = useRoute();
  const server = useServer();
  const name = params.name ?? '';
  const version = parseVersion(params.version ?? '');
  useEscape(version === undefined ? undefined : changeSetsPath(server.id, name, version));
  if (version === undefined) return <ErrorMessage error={new ApiError(404, `No screen for ${location.pathname}`)} />;
  return <Screen server={server} name={name} version={version} changeSetId={Number(params.id)} />;
}

type ScreenProps = { server: Server; name: string; version: number; changeSetId: number };

function Screen({ server, name, version, changeSetId }: ScreenProps) {
  const lists = useLists(server.id);
  const resource = both(
    useResource(() => load(server.id, name, version), `${server.id}/${name}/${version}`),
    lists,
  );
  const versions = lists.status === 'ready' ? versionsOf(lists.data.projections, name) : [];
  return (
    <>
      <Trail server={server} kind="projections" crumbs={[{ label: `${name} v${version}`, href: changeSetsPath(server.id, name, version) }, { label: `Change set ${changeSetId}` }]} />
      <header class="page-header compact">
        <div class="title">
          <h1>{name}</h1>
          <VersionSwitcher version={version} versions={versions} href={(other) => changeSetsPath(server.id, name, other)} />
        </div>
      </header>
      {resource.status === 'loading' && <Loading />}
      {resource.status === 'error' && <ErrorMessage error={resource.error} />}
      {resource.status === 'ready' && <Results server={server.id} changeSetId={changeSetId} {...resource.data[0]} enums={resource.data[1].enums} />}
    </>
  );
}

async function load(server: string, name: string, version: number) {
  const [declaration, changeSets, offered] = await Promise.all([getProjection(server, name, version), getChangeSets(server, name, version), getOffered(server, name, version).catch(() => NOTHING)]);
  const entities = declaration.root ? await Promise.all(declaration.dependencies.map((entity) => getEntity(server, entity.name, entity.version))) : [];
  return { declaration, changeSets, entities, offered };
}

type ResultsProps = { server: string; changeSetId: number; declaration: ProjectionDeclaration; changeSets: ProjectionChangeSet[]; entities: EntityDeclaration[]; enums: EnumDeclaration[]; offered: Offered };

function Results({ server, changeSetId, declaration, changeSets, entities, enums, offered }: ResultsProps) {
  const { route } = useLocation();
  const query = useQuery();
  const { name, version, parameters, paging } = declaration;
  const view = viewIn(query);
  const open = openIn(query);
  const sent = apiQuery(query);
  const url = documentsUrl(server, name, version, changeSetId, sent);
  const request = apiRequest(useServer(), documentsRoute(name, version, changeSetId, sent));
  const page = useResource(async () => {
    const read = await getDocuments(url);
    return { ...read, rows: view === 'csv' ? [] : parseRows<Document>(read.body) };
  }, url);
  const declared = useMemo(() => structure(declaration, entities), [declaration, entities]);
  const choices = choicesIn(query);
  const level = declared && narrow(declared, choices);

  const at = (next: URLSearchParams, id = changeSetId) => documentsPath(server, name, version, id, arrange(next, parameters));
  const without = (...keys: string[]) => {
    const next = new URLSearchParams(query);
    for (const key of keys) next.delete(key);
    return next;
  };
  const firstPage = Number(query.get('fby_page') ?? 1) > 1 ? without('fby_page', 'fby_open') : without('fby_page');
  const filter = (parameter: ProjectionParameter, values: string[]) => route(at(withFilter(without('fby_page', 'fby_open'), parameter, values)));
  const choose = (kind: Kind, names: string[]) => {
    const next = withChoice(without('fby_open'), kind, names);
    const nests = declared && hasNests(narrow(declared, choicesIn(next)));
    route(at(nests && view === 'csv' ? withView(next, 'table') : next));
  };
  const turn = (number: number) => {
    const next = without('fby_page', 'fby_open');
    if (number > 1) next.set('fby_page', String(number));
    route(at(next));
  };
  const resize = (size: number | undefined) => {
    const next = without('fby_page', 'fby_page_size', 'fby_open');
    if (size) next.set('fby_page_size', String(size));
    route(at(next));
  };

  const listed = changeSets.some(({ id }) => id === changeSetId);
  const reissue = changeSets.find(({ reissuedFrom }) => reissuedFrom === changeSetId);
  const views: View[] = level && hasNests(level) ? ['table', 'json'] : ['table', 'json', 'csv'];
  const choosing = choices.length > 0 || offered.include.length > 0 || offered.exclude.length > 0;
  const requested = query.has('fby_page_size') ? Number(query.get('fby_page_size')) : undefined;
  const size = paging ? Math.min(requested ?? paging.pageSize, paging.pageMax) : requested;
  return (
    <>
      <div class="documents-bar">
        <ChangeSetPicker changeSets={changeSets} current={changeSetId} live={resolveChangeSet(changeSets, new Date())?.id} href={(id) => at(firstPage, id)} />
        <span class="spacer" />
        <ViewSwitch views={views} view={view} href={(other) => at(withView(query, other))} />
      </div>
      {(parameters.length > 0 || choosing) && (
        <div class="documents-filters">
          {parameters.length > 0 && <Filters parameters={parameters} filters={readFilters(parameters, query)} options={(parameter) => optionsFor(parameter, declaration, entities, enums)} onChange={filter} />}
          {choosing && <Choices projection={name} offered={offered} choices={choices} refused={(kind, names) => !!declared && refuses(declared, [{ kind, names }])} onChange={choose} />}
        </div>
      )}
      {!listed && (
        <p class="documents-note">
          {reissue ? (
            <>
              Re-issued as <a href={at(firstPage, reissue.id)}>change set {reissue.id}</a> · documents as originally published
            </>
          ) : (
            `Change set ${changeSetId} is not in this projection's change log`
          )}
        </p>
      )}
      {page.status === 'loading' && <Loading />}
      {page.status === 'error' && <ErrorMessage error={page.error} />}
      {page.status === 'ready' && (
        <>
          {view === 'table' && <Table rows={page.data.rows} level={level} changeSetId={changeSetId} open={open} onToggle={(key) => route(at(withOpen(query, toggle(open, key))), true)} />}
          {view !== 'table' && <ResponseBody request={request} body={page.data.body} rows={page.data.rows} format={view} filename={`${name} v${version} change set ${changeSetId}.${view}`} />}
          <Paging paging={paging} page={Number(query.get('fby_page') ?? 1)} size={size} total={page.data.total} prev={page.data.prev} next={page.data.next} onPage={turn} onSize={resize} />
        </>
      )}
    </>
  );
}

type TableProps = { rows: Document[]; level: Level | undefined; changeSetId: number; open: string[]; onToggle: (key: string) => void };

function Table({ rows, level, changeSetId, open, onToggle }: TableProps) {
  if (rows.length === 0) return <Empty>No documents</Empty>;
  return <DocumentTable shape={level ? shapeOf(level, changeSetId) : inferShape(rows)} rows={rows} open={open} onToggle={onToggle} />;
}
