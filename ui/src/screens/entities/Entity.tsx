import type { ComponentChildren } from 'preact';
import { useRoute } from 'preact-iso';

import { ApiError } from '../../api/http';
import { ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { VersionSwitcher } from '../../components/VersionSwitcher';
import { both, useEscape } from '../../hooks';
import { useEntity, useLists, versionsOf } from '../../model';
import { entityPath, indexPath, parseVersion } from '../../routes';
import { useServer } from '../../server';
import { Design } from './Design';

export function Entity() {
  const { params } = useRoute();
  const server = useServer();
  const name = params.name ?? '';
  const version = parseVersion(params.version ?? '');
  useEscape(indexPath(server.id, 'entities'));
  return (
    <>
      <Trail server={server} kind="entities" crumbs={[{ label: name }]} />
      {version === undefined ? (
        <>
          <Header name={name} />
          <ErrorMessage error={new ApiError(404, `No screen for ${location.pathname}`)} />
        </>
      ) : (
        <Version server={server.id} name={name} version={version} />
      )}
    </>
  );
}

function Version({ server, name, version }: { server: string; name: string; version: number }) {
  const lists = useLists(server);
  const resource = both(lists, useEntity(server, name, version));
  const versions = lists.status === 'ready' ? versionsOf(lists.data.entities, name) : [];
  return (
    <>
      <Header name={name} description={resource.status === 'ready' ? resource.data[1].description : null}>
        <VersionSwitcher version={version} versions={versions} href={(other) => entityPath(server, name, other)} />
      </Header>
      {resource.status === 'loading' && <Loading />}
      {resource.status === 'error' && <ErrorMessage error={resource.error} />}
      {resource.status === 'ready' && <Design server={server} entity={resource.data[1]} />}
    </>
  );
}

function Header({ name, description, children }: { name: string; description?: string | null; children?: ComponentChildren }) {
  return (
    <header class="page-header">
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
