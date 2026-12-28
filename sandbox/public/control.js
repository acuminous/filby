const POLL = 2000;
const STATUSES = { DEPLOYED: ['Deployed', 'good'], PARTIAL: ['Partially deployed', 'warn'], AWAITING: ['Awaiting deployment', ''], MERGED: ['Merged', 'muted'] };
const MODES = { ANSWERING: 'Answering', SILENT: 'Silent', STATUS: 'HTTP status', MALFORMED: 'Malformed body' };
const TYPES = { MIGRATIONS: 'migrations', CODE: 'code', MIGRATION_EDITS: 'migration edits' };
const ROUTES = { '': 'Every route', migrations: 'Migrations', instances: 'Instances', status: 'Hook status', declarations: 'Declarations' };
const HOOKS = { OK: 'Delivering', FAILING: 'Failing', GAVE_UP: 'Gave up' };
const FAULTS = { FAIL: 'Fail', SLOW: 'Answer slowly' };

const page = document.getElementById('page');
const bar = document.getElementById('scenario');
const outcome = document.getElementById('outcome');
const dirty = new Set();
let withCode = false;
let state;
let drawn = '';

function h(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    if (name.startsWith('on')) element.addEventListener(name.slice(2).toLowerCase(), value);
    else if (name === 'key') element.dataset.key = value;
    else if (name === 'value') element.value = value;
    else if (value === true) element.setAttribute(name, '');
    else element.setAttribute(name, value);
  }
  element.append(...children.flat(Infinity).filter((child) => child !== undefined && child !== null && child !== false));
  return element;
}

function field(label, control) {
  return h('label', {}, label, control);
}

function select(key, options, chosen, attributes = {}) {
  const element = h(
    'select',
    { key, ...attributes },
    Object.entries(options).map(([value, label]) => h('option', { value }, label)),
  );
  if (chosen !== undefined) element.value = chosen;
  return element;
}

function entered(key) {
  const element = document.querySelector(`[data-key="${CSS.escape(key)}"]`);
  return element.type === 'checkbox' ? element.checked : element.value;
}

function report(kind, text) {
  outcome.className = kind;
  outcome.textContent = `${new Date().toLocaleTimeString('en-GB')}  ${text}`;
}

async function post(path, body, done, prefix) {
  try {
    const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const answer = await response.json();
    if (!response.ok) return report('bad', answer.error);
    for (const key of [...dirty]) if (prefix !== undefined && key !== 'actor' && key.startsWith(prefix)) dirty.delete(key);
    state = answer.state;
    if (answer.result && !answer.result.ok) report('bad', `The driver refused with ${answer.result.refusal.reason}: ${answer.result.refusal.message}`);
    else report('good', done(answer));
    draw();
  } catch (err) {
    report('bad', `The sandbox did not answer: ${err.message}`);
  }
}

async function poll() {
  try {
    const response = await fetch('/api/state');
    state = (await response.json()).state;
    draw();
  } catch {
    report('bad', 'The sandbox is not answering. Start it again with npm run sandbox');
  }
}

function draw() {
  const text = JSON.stringify(state);
  if (text === drawn) return;
  drawn = text;
  const kept = [...document.querySelectorAll('[data-key]')].filter((element) => dirty.has(element.dataset.key)).map((element) => [element.dataset.key, element.type === 'checkbox' ? element.checked : element.value]);
  const focused = document.activeElement?.dataset?.key;
  bar.replaceChildren(...scenarioBar());
  page.replaceChildren(repository(), h('div', { class: 'servers' }, state.servers.map(server)));
  for (const [key, value] of kept) {
    const element = document.querySelector(`[data-key="${CSS.escape(key)}"]`);
    if (!element) continue;
    if (element.type === 'checkbox') element.checked = value;
    else element.value = value;
  }
  lockCode();
  if (focused) document.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus();
}

function lockCode() {
  const code = document.querySelector('[data-key="arrival.code"]');
  const none = Number(document.querySelector('[data-key="arrival.migrations"]').value) === 0 && !document.querySelector('[data-key="arrival.edits"]').checked;
  code.disabled = none;
  code.checked = none || (dirty.has('arrival.code') && withCode);
}

function actor() {
  return entered('actor');
}

function users() {
  return Object.fromEntries(state.users.map(({ userName, name }) => [userName, name]));
}

function scenarioBar() {
  const scenarios = Object.fromEntries(state.scenarios.map(({ name }) => [name, name]));
  return [
    field('Scenario', select('scenario', scenarios, state.scenario.name)),
    h('button', { type: 'button', onClick: () => post('/api/scenario', { name: entered('scenario') }, ({ state: loaded }) => `Loaded the scenario ${loaded.scenario.name}. Reload Filby UI and sign in again`, '') }, 'Load'),
    h('button', { type: 'button', onClick: () => post('/api/reset', {}, () => `Reset the scenario ${state.scenario.name}. Reload Filby UI and sign in again`, '') }, 'Reset'),
    field('Act as', select('actor', users())),
    h('a', { href: state.ui, target: 'filby-ui' }, 'Open Filby UI'),
    h('p', { class: 'description' }, `${state.scenario.description}. Sign in to Filby UI as ${state.users.map(({ userName, password }) => `${userName} / ${password}`).join(', ')}.`),
  ];
}

function repository() {
  const first = Object.fromEntries(state.servers.filter(({ upstream }) => upstream === undefined).map(({ id, name }) => [id, name]));
  const arrive = () => {
    const kind = entered('arrival.kind');
    const body = { server: entered('arrival.server'), title: entered('arrival.title'), author: entered('arrival.author'), migrations: Number(entered('arrival.migrations')), code: entered('arrival.code'), edits: entered('arrival.edits'), ...(entered('arrival.version').trim() && { packageVersion: entered('arrival.version').trim() }) };
    post(`/api/driver/${kind}`, body, ({ id }) => `${kind === 'drafts' ? 'The draft' : 'The change'} ${id} arrived on ${first[body.server]}`, 'arrival.');
  };
  const fault = (operation, kind) => post('/api/driver/faults', { operation, kind, milliseconds: Number(entered('fault.milliseconds')) }, () => (kind === 'NONE' ? `${operation} answers as usual` : `${operation} will ${kind === 'FAIL' ? 'fail' : 'answer slowly'} until it is restored`), 'fault.');
  const faults = Object.entries(state.faults);
  return h(
    'section',
    { class: 'panel' },
    h('header', {}, h('h2', {}, 'Driver stub'), h('span', { class: 'muted' }, 'The in-memory driver that Filby UI reads changes through')),
    h(
      'div',
      { class: 'block' },
      h('h3', {}, 'Make something arrive'),
      h(
        'div',
        { class: 'row' },
        field('What', select('arrival.kind', { changes: 'A change', drafts: 'A draft' })),
        field('On', select('arrival.server', first)),
        field('Title', h('input', { key: 'arrival.title', class: 'wide', type: 'text', value: 'Pitch prices' })),
        field('Author', select('arrival.author', users())),
        field('Migrations', h('input', { key: 'arrival.migrations', type: 'number', min: '0', max: '20', value: '1' })),
        h('label', { class: 'check' }, h('input', { key: 'arrival.code', type: 'checkbox' }), 'Includes code'),
        h('label', { class: 'check' }, h('input', { key: 'arrival.edits', type: 'checkbox' }), 'Edits migrations'),
        field('Package version', h('input', { key: 'arrival.version', type: 'text', placeholder: 'Automatic' })),
        h('button', { type: 'button', onClick: arrive }, 'Add'),
      ),
    ),
    h(
      'div',
      { class: 'block' },
      h('h3', {}, 'Faults'),
      h(
        'div',
        { class: 'row' },
        field('Operation', select('fault.operation', Object.fromEntries(state.operations.map((operation) => [operation, operation])), 'listChanges')),
        field('Make it', select('fault.kind', FAULTS)),
        field('Wait in milliseconds', h('input', { key: 'fault.milliseconds', type: 'number', min: '1', value: '5000' })),
        h('button', { type: 'button', onClick: () => fault(entered('fault.operation'), entered('fault.kind')) }, 'Set fault'),
      ),
      faults.length === 0
        ? h('p', { class: 'empty' }, 'Every operation answers as usual')
        : h(
            'table',
            {},
            h('tr', {}, h('th', {}, 'Operation'), h('th', {}, 'Fault'), h('th', {})),
            faults.map(([operation, { kind, milliseconds }]) =>
              h('tr', {}, h('td', {}, h('code', {}, operation)), h('td', { class: 'bad' }, kind === 'FAIL' ? 'Fails' : `Answers after ${milliseconds} ms`), h('td', {}, h('button', { type: 'button', onClick: () => fault(operation, 'NONE') }, `Restore ${operation}`))),
            ),
          ),
    ),
  );
}

function levels(found) {
  const entries = Object.entries(found ?? {});
  if (entries.length === 0) return h('span', { class: 'muted' }, 'no migrations');
  return entries.map(([namespace, level]) => h('span', { class: 'tag mono' }, entries.length > 1 ? `${namespace} ${level}` : String(level)));
}

function when(time) {
  return new Date(time).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function modeText({ kind, status }) {
  return kind === 'STATUS' ? `Answers ${status}` : MODES[kind];
}

function server({ id, name, branch, upstream, url, releasesPage, levels: found, changes, squashed, available, drafts, releases, stub }) {
  const pending = [...squashed, ...changes].filter(({ status }) => status === 'AWAITING' || status === 'PARTIAL').length;
  const proposal = releases.find((release) => release.state === 'PROPOSED' || release.state === 'APPROVED');
  const merged = releases.find((release) => release.state === 'MERGED');
  const act = (action, subject, done) => post('/api/driver/actions', { user: actor(), action, server: id, ...subject }, () => `${users()[actor()]} ${done}`);
  return h(
    'section',
    { class: 'panel', 'data-server': id },
    h('header', {}, h('h2', {}, name), h('a', { href: releasesPage, target: 'filby-ui' }, `Releases page of ${name}`)),
    h(
      'dl',
      { class: 'facts' },
      h('dt', {}, 'Branch'),
      h('dd', {}, h('code', {}, branch), ' at ', levels(found.branch), upstream ? ` from ${state.servers.find((each) => each.id === upstream).name}` : ''),
      h('dt', {}, 'Server'),
      h('dd', {}, stub ? ['at ', levels(found.server), ' ', h('span', { class: `tag ${stub.mode.kind === 'ANSWERING' ? 'good' : 'bad'}` }, modeText(stub.mode))] : `A real server at ${url}, which the sandbox does not control`),
      stub && [h('dt', {}, 'Pending'), h('dd', { class: pending ? 'warn' : 'good' }, pending ? `${pending} ${pending === 1 ? 'change' : 'changes'} to apply` : 'Up to date')],
      merged?.unlinked && [h('dt', {}, 'Squashed'), h('dd', { class: 'warn' }, h('code', {}, merged.id), ` merged by ${merged.merger.name} on ${when(merged.mergedAt)} without a merge commit`)],
      stub && [h('dt', {}, 'Versions'), h('dd', {}, stub.versions.length ? stub.versions.map((version) => [h('span', { class: 'tag mono' }, version ?? 'none'), ' ']) : h('span', { class: 'muted' }, 'No instances'))],
    ),
    stub && stubControls(id, name, stub, [...squashed, ...changes]),
    proposal &&
      h(
        'div',
        { class: 'block' },
        h('h3', {}, proposal.state === 'APPROVED' ? 'Release awaiting merge' : 'Release awaiting approval'),
        h('p', { class: 'empty' }, h('code', {}, proposal.id), ` proposed by ${proposal.proposer.name} on ${when(proposal.proposedAt)}${proposal.approvals.map(({ approver, approvedAt }) => `, approved by ${approver.name} on ${when(approvedAt)}`).join('')}, carrying ${proposal.changes.map(({ title }) => title).join(', ')}`),
        h(
          'div',
          { class: 'row' },
          h('button', { type: 'button', onClick: () => act('approveRelease', { release: proposal.id }, `approved the release to ${name}`) }, 'Approve release'),
          proposal.state === 'APPROVED' && h('button', { type: 'button', onClick: () => act('mergeRelease', { release: proposal.id }, `merged the release to ${name}`) }, 'Merge release'),
          h('button', { type: 'button', onClick: () => act('withdrawRelease', { release: proposal.id }, `withdrew the release to ${name}`) }, 'Withdraw release'),
          h('button', { type: 'button', onClick: () => act('squashRelease', { release: proposal.id }, `squashed the release to ${name}`) }, 'Squash release'),
        ),
      ),
    upstream === undefined &&
      listing(
        'Drafts',
        drafts,
        'No drafts',
        ['Draft', 'Author', 'State', ''],
        (draft) => [
          described(draft),
          draft.author.name,
          draft.state === 'APPROVED' ? `Approved by ${draft.approver.name}` : draft.state === 'PROPOSED' ? `Proposed by ${draft.proposer.name}` : 'Draft',
          draft.state === 'DRAFT'
            ? h('button', { type: 'button', onClick: () => act('proposeDraft', { draft: draft.id }, `proposed ${draft.title}`) }, `Propose ${draft.title}`)
            : h(
                'div',
                { class: 'row' },
                draft.state === 'PROPOSED' ? h('button', { type: 'button', onClick: () => act('approveDraft', { draft: draft.id }, `approved ${draft.title}`) }, `Approve ${draft.title}`) : h('button', { type: 'button', onClick: () => act('mergeDraft', { draft: draft.id }, `merged ${draft.title}`) }, `Merge ${draft.title}`),
                h('button', { type: 'button', onClick: () => act('withdrawDraft', { draft: draft.id }, `withdrew ${draft.title}`) }, `Withdraw ${draft.title}`),
              ),
        ],
      ),
    upstream !== undefined &&
      listing('Available from upstream', available, 'Nothing is available', ['Change', 'Author', ''], (change) => [
        described(change),
        change.author.name,
        h('button', { type: 'button', onClick: () => act('proposeRelease', { upTo: change.id }, `proposed a release to ${name} up to ${change.title}`) }, `Propose up to ${change.title}`),
      ]),
    listing('On the branch', changes, 'No changes', ['Change', 'Author', stub ? 'On the server' : '', 'Since'], (change) => [described(change, stub !== undefined), change.author.name, stub ? h('span', { class: STATUSES[change.status][1] }, STATUSES[change.status][0]) : '', when(change.since)]),
  );
}

function described({ id, title, migrations, changeTypes, packageVersion }, marked = false) {
  return [
    title,
    ' ',
    migrations.map(({ level, applied }) => [h('span', { class: `tag mono ${marked ? (applied ? 'good' : 'warn') : ''}` }, marked ? `${level} ${applied ? 'applied' : 'not applied'}` : String(level)), ' ']),
    packageVersion && [h('span', { class: 'tag mono' }, `v${packageVersion}`), ' '],
    h('small', {}, h('code', {}, id), ` · ${typesOf(changeTypes)}`),
  ];
}

function typesOf(changeTypes) {
  const names = Object.entries(TYPES).flatMap(([type, name]) => (changeTypes.includes(type) ? [name] : []));
  return names.length === 1 ? `${names[0]} only` : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

function listing(title, items, none, headings, cells) {
  return h(
    'div',
    { class: 'block' },
    h('h3', {}, `${title} (${items.length})`),
    items.length === 0
      ? h('p', { class: 'empty' }, none)
      : h(
          'table',
          {},
          h(
            'tr',
            {},
            headings.map((heading) => h('th', {}, heading)),
          ),
          items.map((item) =>
            h(
              'tr',
              {},
              cells(item).map((cell) => h('td', {}, cell)),
            ),
          ),
        ),
  );
}

function stubControls(id, name, stub, changes) {
  const key = (part) => `${id}.${part}`;
  const api = (part) => `/api/servers/${encodeURIComponent(id)}/${part}`;
  const added = changes.flatMap(({ title, migrations }) => migrations.map((migration) => ({ ...migration, title }))).sort((a, b) => a.namespace.localeCompare(b.namespace) || a.level - b.level);
  const several = new Set(added.map(({ namespace }) => namespace)).size > 1;
  const targets = {
    NONE: 'Nothing',
    ...Object.fromEntries(added.map(({ namespace, level, name: file, title }) => [JSON.stringify({ namespace, level }), `${several ? `${namespace} ` : ''}${level} · ${file} · ${title}`])),
    ALL: 'Everything on the branch',
  };
  const reached = added.filter(({ applied }) => applied).at(-1);
  const apply = () => {
    const chosen = entered(key('level'));
    const body = chosen === 'ALL' || chosen === 'NONE' ? { level: chosen } : JSON.parse(chosen);
    post(api('applied'), body, () => (chosen === 'ALL' ? `${name} has applied everything on its branch` : chosen === 'NONE' ? `${name} has applied nothing` : `${name} has applied its migrations up to ${body.level}`), key('level'));
  };
  const setMode = () => {
    const kind = entered(key('mode.kind'));
    const route = entered(key('mode.route'));
    post(api('mode'), { kind, ...(kind === 'STATUS' && { status: Number(entered(key('mode.status'))) }), ...(route && { route }) }, () => `${name}: ${ROUTES[route].toLowerCase()} set to ${MODES[kind].toLowerCase()}`, key('mode.'));
  };
  const setVersions = () => {
    const versions = entered(key('versions'))
      .split(',')
      .map((version) => version.trim())
      .filter(Boolean)
      .map((version) => (version === 'none' ? null : version));
    post(api('versions'), { versions }, () => (versions.length ? `The instances of ${name} report ${versions.map((version) => version ?? 'none').join(', ')}` : `${name} has no instances`), key('versions'));
  };
  const scoped = Object.entries(stub.routes);
  return h(
    'div',
    { class: 'block' },
    h('h3', {}, `Server stub on port ${stub.port}`),
    h(
      'div',
      { class: 'row' },
      field('Mode', select(key('mode.kind'), MODES, stub.mode.kind)),
      field('Status', h('input', { key: key('mode.status'), type: 'number', min: '400', max: '599', value: String(stub.mode.status ?? 500) })),
      field('For', select(key('mode.route'), ROUTES)),
      h('button', { type: 'button', onClick: setMode }, 'Set mode'),
    ),
    scoped.length > 0 &&
      h(
        'p',
        { class: 'empty bad' },
        scoped.map(([route, mode]) => `${ROUTES[route]}: ${modeText(mode).toLowerCase()}`).join('. '),
      ),
    h('div', { class: 'row' }, field('Applied up to', select(key('level'), targets, reached ? JSON.stringify({ namespace: reached.namespace, level: reached.level }) : 'NONE')), h('button', { type: 'button', onClick: apply }, 'Apply')),
    h(
      'div',
      { class: 'row' },
      field('Versions, one for each instance', h('input', { key: key('versions'), class: 'wide', type: 'text', value: stub.versions.map((version) => version ?? 'none').join(', ') })),
      h('button', { type: 'button', onClick: setVersions }, 'Set versions'),
    ),
    stub.hooks.length > 0 &&
      h(
        'table',
        {},
        h('tr', {}, h('th', {}, 'Hook'), h('th', {}, 'State')),
        stub.hooks.map((hook) =>
          h(
            'tr',
            {},
            h('td', {}, h('code', {}, hook.name)),
            h('td', {}, select(key(`hook.${hook.name}`), HOOKS, hook.state, { 'aria-label': `State of ${hook.name}`, onChange: (event) => post(api('hooks'), { name: hook.name, state: event.target.value }, () => `${hook.name} on ${name}: ${HOOKS[event.target.value].toLowerCase()}`, key(`hook.${hook.name}`)) })),
          ),
        ),
      ),
  );
}

document.addEventListener('input', (event) => {
  const key = event.target.dataset?.key;
  if (!key) return;
  dirty.add(key);
  if (key === 'arrival.code') withCode = event.target.checked;
  if (key === 'arrival.migrations' || key === 'arrival.edits') lockCode();
});

await poll();
if (state) report('', `Showing the scenario ${state.scenario.name}`);
setInterval(poll, POLL);
