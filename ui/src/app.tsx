import type { ComponentChildren } from 'preact';
import { useEffect, useErrorBoundary } from 'preact/hooks';
import { LocationProvider, Route, Router, useLocation } from 'preact-iso';

import { ApiError } from './api/http';
import { Menu } from './components/Menu';
import { Search } from './components/Search';
import { SignInBanner } from './components/SignIn';
import { TourButton, TourOffer } from './components/Tour';
import { Empty, ErrorMessage, Loading } from './components/Status';
import { timeZone } from './format';
import { toApiError } from './hooks';
import { useServers } from './model';
import { kindIn, pattern, releasesIn, serverIn, workbookIn } from './routes';
import { EntityData } from './screens/entities/Data';
import { Entity } from './screens/entities/Entity';
import { EntitiesIndex } from './screens/entities/Index';
import { Enum } from './screens/enums/Enum';
import { EnumsIndex } from './screens/enums/Index';
import { Hook } from './screens/hooks/Hook';
import { HooksIndex } from './screens/hooks/Index';
import { Documents } from './screens/projections/Documents';
import { ProjectionsIndex } from './screens/projections/Index';
import { Projection } from './screens/projections/Projection';
import { Releases } from './screens/releases/Releases';
import { WorkbookScreen } from './screens/workbook/Workbook';
import { ServerContext } from './server';
import { shownZone } from './screens/workbook/store';

export function App() {
  return (
    <LocationProvider>
      <Shell />
    </LocationProvider>
  );
}

function Shell() {
  const { path } = useLocation();
  const resource = useServers();
  const servers = resource.status === 'ready' ? resource.data : [];
  const id = serverIn(path);
  const server = id === undefined ? servers[0] : servers.find((candidate) => candidate.id === id);
  const guide = server?.tour ? server : servers.find(({ tour }) => tour?.steps.some((step) => step.server === server?.id));
  return (
    <div class="shell">
      <Menu servers={servers} viewed={server} section={releasesIn(path) ? 'releases' : workbookIn(path) ? 'workbook' : kindIn(path)} />
      <SignInBanner servers={servers} />
      <div class={workbookIn(path) ? 'page fills' : 'page'}>
        <header class="topbar">
          {guide && <TourButton server={guide} />}
          <Search server={server} />
        </header>
        <main>
          {resource.status === 'loading' && <Loading />}
          {resource.status === 'error' && <ErrorMessage error={resource.error} />}
          {resource.status === 'ready' && servers.length === 0 && <Empty>No spaces</Empty>}
          {resource.status === 'ready' && servers.length > 0 && !server && <NotFound />}
          {server && (
            <ServerContext.Provider value={server}>
              <Guard>
                <Pages />
              </Guard>
            </ServerContext.Provider>
          )}
        </main>
        <footer class="page-foot">Times are shown in {shownZone.value ?? timeZone()}</footer>
      </div>
      {server && <TourOffer server={server} />}
    </div>
  );
}

function Guard({ children }: { children: ComponentChildren }) {
  const { url } = useLocation();
  const [error, reset] = useErrorBoundary();
  useEffect(() => {
    if (error) reset();
  }, [url]);
  return error ? <ErrorMessage error={toApiError(error)} /> : children;
}

function Pages() {
  return (
    <Router>
      <Route path={pattern('/')} component={ProjectionsIndex} />
      <Route path={pattern('/:server/projections')} component={ProjectionsIndex} />
      <Route path={pattern('/:server/projections/:name/:version/:tab?')} component={Projection} />
      <Route path={pattern('/:server/projections/:name/:version/change-sets/:id')} component={Documents} />
      <Route path={pattern('/:server/entities')} component={EntitiesIndex} />
      <Route path={pattern('/:server/entities/:name/:version/:tab?')} component={Entity} />
      <Route path={pattern('/:server/entities/:name/:version/change-sets/:id')} component={EntityData} />
      <Route path={pattern('/:server/enums')} component={EnumsIndex} />
      <Route path={pattern('/:server/enums/:name')} component={Enum} />
      <Route path={pattern('/:server/hooks')} component={HooksIndex} />
      <Route path={pattern('/:server/hooks/:name')} component={Hook} />
      <Route path={pattern('/:server/releases')} component={Releases} />
      <Route path={pattern('/:server/workbook')} component={WorkbookScreen} />
      <Route default component={NotFound} />
    </Router>
  );
}

function NotFound() {
  return <ErrorMessage error={new ApiError(404, `No screen for ${location.pathname}`)} />;
}
