import { type Signal, signal } from '@preact/signals';

import { getAggregatePage, getEntity, getEntityChangeSets, getPageMax, preprocessRows } from '../../api/entities';
import { listEnums } from '../../api/enums';
import { ApiError } from '../../api/http';
import { basePath } from '../../base';
import { toApiError } from '../../hooks';
import { resolveChangeSet } from '../../resolveChangeSet';
import { setUser, userOf } from '../../session';
import type { ChangeSet, EntityDeclaration, Reference } from '../../types';
import { checkSheet } from '../../workbook/check';
import { type Progress, type Source, createQueue, loadSheet } from '../../workbook/load';
import { Sheet, type StoredSheet } from '../../workbook/sheet';
import { type Holder, type Kept, type Owner, SHAPE, type StoredTab, type Work, type WorkStore, createStash, indexedDbStore, rowsIn } from '../../workbook/stash';
import { instantOf } from '../../workbook/zones';

export type TabLoad = ({ status: 'loading' } & Progress) | { status: 'ready'; sheet: Sheet; base: number | null } | { status: 'error'; error: ApiError };

export type Checked = { status: 'checking' } | { status: 'passed'; version: number } | { status: 'failed'; error: ApiError; version: number };

export type Tab = Reference & { key: string; load: TabLoad; kept?: Kept; checked?: Checked };

export type Properties = { date: string; time: string; zone: string; description: string };

export type Drafting = { timezone: string; lockTimezone: boolean; rowLimit: number };

export type Refusal = { kind: 'limit'; entity: string; total: number; limit: number } | { kind: 'moved'; entities: string[] } | { kind: 'failed'; error: ApiError };

export type Stage = { status: 'opening' } | { status: 'open' } | { status: 'changed'; entities: string[] } | { status: 'failed'; error: ApiError };

export type State = Properties & { tabs: Tab[]; active: string | undefined; refusal: Refusal | undefined; checking: boolean; stage: Stage };

export const MIDNIGHT = '00:00';
export const SAVE_DELAY = 250;

const CHANNEL = 'filby-ui:workbook';
const OPEN: Stage = { status: 'open' };

export const shownZone = signal<string | undefined>(undefined);

const workbooks = new Map<string, Workbook>();

let stash = createStash(indexedDbStore());
let channel: BroadcastChannel | undefined;
let attending: (() => void) | undefined;
let gone = false;

export function workbookOf(server: string, driver: string, user: string, drafting: Drafting) {
  const key = `${server}/${user}`;
  const held = workbooks.get(key);
  if (held) return held;
  const workbook = new Workbook({ scope: basePath(), server, driver, user }, drafting);
  workbooks.set(key, workbook);
  return workbook;
}

export function dropFailed(workbook: Workbook) {
  if (workbook.state.peek().stage.status !== 'failed') return;
  for (const [key, held] of workbooks) if (held === workbook) workbooks.delete(key);
  workbook.close();
}

export function storeIn(store: WorkStore | undefined, now?: () => number) {
  stash = createStash(store, now);
}

export function attend() {
  attending?.();
  const park = () => {
    for (const workbook of workbooks.values()) workbook.park();
  };
  const hidden = () => {
    if (document.visibilityState === 'hidden') park();
  };
  const leave = () => {
    gone = true;
    park();
  };
  const back = () => {
    gone = false;
  };
  addEventListener('pagehide', leave);
  addEventListener('pageshow', back);
  document.addEventListener('visibilitychange', hidden);
  channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(CHANNEL);
  if (channel) channel.onmessage = ({ data }: MessageEvent<Holder>) => left(data);
  attending = () => {
    removeEventListener('pagehide', leave);
    removeEventListener('pageshow', back);
    gone = false;
    document.removeEventListener('visibilitychange', hidden);
    channel?.close();
    channel = undefined;
    attending = undefined;
  };
  return stash.sweep();
}

export async function rowsAtStake(driver: string, user: string) {
  const holder = { scope: basePath(), driver, user };
  const open = heldBy(holder);
  await Promise.all(open.map(([, workbook]) => workbook.flush()));
  const rows = await stash.rows(holder);
  for (const [, workbook] of open) if (workbook.state.value.stage.status === 'open') rows.set(workbook.owner.server, workbook.changes);
  return [...rows.values()].reduce((sum, count) => sum + count, 0);
}

export async function signingOut(driver: string, user: string, signOut: () => Promise<void>) {
  const holder = { scope: basePath(), driver, user };
  const open = heldBy(holder).map(([, workbook]) => workbook);
  for (const workbook of open) workbook.hold();
  stash.leave(holder);
  try {
    await signOut();
  } catch (err) {
    if (!gone) stash.stay(holder);
    for (const workbook of open) workbook.release();
    throw err;
  }
  close(holder);
  await stash.clearAll(holder);
  channel?.postMessage(holder);
}

export function reset() {
  for (const workbook of workbooks.values()) workbook.close();
  workbooks.clear();
  attending?.();
  stash = createStash(indexedDbStore());
  shownZone.value = undefined;
}

function heldBy({ scope, driver, user }: Holder) {
  return [...workbooks].filter(([, { owner }]) => owner.scope === scope && owner.driver === driver && owner.user === user);
}

function close(holder: Holder) {
  for (const [key, workbook] of heldBy(holder)) {
    workbook.close();
    workbooks.delete(key);
  }
}

function left(holder: Holder) {
  if (typeof holder !== 'object' || holder === null || holder.scope !== basePath()) return;
  close(holder);
  if (userOf(holder.driver)?.id === holder.user) setUser(holder.driver, null);
}

export function keyOf({ name, version }: Reference) {
  return `${name}@${version}`;
}

export function titleOf({ name, version }: Reference) {
  return version > 1 ? `${name} v${version}` : name;
}

export function changesIn({ load, kept }: Tab) {
  if (load.status !== 'ready') return kept ? rowsIn(kept.work) : 0;
  const { added, changed, deleted } = load.sheet.counts;
  return added + changed + deleted;
}

function blank(zone: string): State {
  return { date: '', time: MIDNIGHT, zone, description: '', tabs: [], active: undefined, refusal: undefined, checking: false, stage: OPEN };
}

export class Workbook {
  readonly state: Signal<State>;
  readonly owner: Owner;
  readonly zone: string;
  readonly zoneLocked: boolean;

  #server: string;
  #limit: number;
  #run = createQueue();
  #loads = new Map<string, AbortController>();
  #pageSize: Promise<number> | undefined;
  #rescheduling = 0;
  #edited = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #watched = new Map<string, () => void>();
  #works = new Map<string, { sheet: Sheet; version: number; work: StoredSheet }>();
  #closed = false;
  #held = false;
  #storingNow = 0;

  constructor(owner: Owner, { timezone, lockTimezone, rowLimit }: Drafting) {
    this.owner = owner;
    this.zone = timezone;
    this.zoneLocked = lockTimezone;
    this.#server = owner.server;
    this.#limit = rowLimit;
    this.state = signal({ ...blank(timezone), stage: stash.enabled ? { status: 'opening' } : OPEN });
    if (stash.enabled) this.#reopen();
  }

  get effective() {
    return effectiveOf(this.state.value);
  }

  get started() {
    const { date, description, tabs } = this.state.value;
    return date !== '' || description !== '' || tabs.length > 0;
  }

  get changes() {
    return this.state.value.tabs.reduce((sum, tab) => sum + changesIn(tab), 0);
  }

  describe(description: string) {
    this.#put({ description });
    this.#keep();
  }

  async schedule(when: Partial<Pick<Properties, 'date' | 'time' | 'zone'>>) {
    const before = this.state.value;
    const wanted = { date: before.date, time: before.time, zone: before.zone, ...when, ...(this.zoneLocked && { zone: this.zone }) };
    const effective = effectiveOf(wanted);
    const settle = (change: Partial<State>) => {
      this.#put(change);
      this.#keep();
    };
    if (before.tabs.length === 0) return settle({ ...wanted, refusal: undefined });
    if (!effective || effective.getTime() === this.effective?.getTime()) return settle(effective ? { ...wanted, refusal: undefined } : {});
    const attempt = ++this.#rescheduling;
    this.#put({ checking: true });
    try {
      const settled = before.tabs.filter((tab) => baseOf(tab) !== undefined);
      const bases = await Promise.all(settled.map((tab) => this.#source(tab, effective).base(new AbortController().signal)));
      if (attempt !== this.#rescheduling) return;
      const open = this.state.value.tabs;
      const moved = settled.filter((tab, index) => open.some(({ key }) => key === tab.key) && bases[index] !== baseOf(tab));
      if (moved.length > 0) return this.#put({ checking: false, refusal: { kind: 'moved', entities: moved.map(titleOf) } });
      settle({ ...wanted, checking: false, refusal: undefined });
      for (const tab of this.state.value.tabs) if (tab.load.status !== 'ready') this.#load(tab);
    } catch (err) {
      if (attempt === this.#rescheduling) this.#put({ checking: false, refusal: { kind: 'failed', error: toApiError(err) } });
    }
  }

  add(entity: Reference) {
    const key = keyOf(entity);
    const { tabs } = this.state.value;
    if (!this.effective || tabs.some((tab) => tab.key === key)) return;
    const tab: Tab = { key, name: entity.name, version: entity.version, load: { status: 'loading', loaded: 0, total: undefined } };
    this.#put({ tabs: [...tabs, tab], active: key, refusal: undefined });
    this.#keep();
    this.#load(tab);
  }

  remove(key: string) {
    const { tabs, active } = this.state.value;
    const index = tabs.findIndex((tab) => tab.key === key);
    if (index === -1) return;
    this.#stop(key);
    const kept = tabs.filter((tab) => tab.key !== key);
    this.#put({ tabs: kept, active: active === key ? kept[Math.min(index, kept.length - 1)]?.key : active });
    this.#keep();
  }

  move(key: string, to: number) {
    const { tabs } = this.state.value;
    const from = tabs.findIndex((tab) => tab.key === key);
    const moved = tabs[from];
    if (!moved || from === to || to < 0 || to >= tabs.length) return;
    const order = tabs.filter((tab) => tab.key !== key);
    order.splice(to, 0, moved);
    this.#put({ tabs: order });
    this.#keep();
  }

  select(key: string) {
    if (!this.state.value.tabs.some((tab) => tab.key === key)) return;
    this.#put({ active: key });
    this.#keep(false);
  }

  async check(key: string) {
    const tab = this.state.value.tabs.find((each) => each.key === key);
    const { effective } = this;
    if (tab?.load.status !== 'ready' || tab.checked?.status === 'checking' || !effective) return undefined;
    const { sheet } = tab.load;
    const show = (checked?: Checked) => {
      const shown = ({ checked: _, ...other }: Tab): Tab => ({ ...other, ...(checked && { checked }) });
      this.#put({ tabs: this.state.value.tabs.map((other) => (other.load.status === 'ready' && other.load.sheet === sheet ? shown(other) : other)) });
    };
    show({ status: 'checking' });
    try {
      const failures = await checkSheet(sheet, { zone: this.state.value.zone, effective, send: (rows) => preprocessRows(this.#server, tab.name, tab.version, rows) });
      show(failures === 0 ? { status: 'passed', version: sheet.version } : undefined);
      return failures;
    } catch (err) {
      show({ status: 'failed', error: toApiError(err), version: sheet.version });
      return undefined;
    }
  }

  dismiss() {
    this.#put({ refusal: undefined });
  }

  forget() {
    if (this.state.value.stage.status !== 'changed') return Promise.resolve();
    this.#put({ stage: OPEN });
    return this.#storing(stash.clear(this.owner));
  }

  discard() {
    this.#empty(OPEN);
    return this.#storing(stash.clear(this.owner));
  }

  flush() {
    if (this.#timer === undefined || this.#held) return Promise.resolve();
    clearTimeout(this.#timer);
    this.#timer = undefined;
    return this.#storing(this.started ? stash.write(this.owner, this.#stored()) : stash.clear(this.owner));
  }

  park() {
    if (this.#closed || this.#held || (this.#timer === undefined && this.#storingNow === 0)) return;
    stash.park(this.owner, this.started ? this.#stored() : undefined);
    this.flush();
  }

  hold() {
    this.#held = true;
  }

  release() {
    this.#held = false;
    this.#keep(false);
  }

  close() {
    this.#closed = true;
    this.#empty(OPEN);
  }

  #put(change: Partial<State>) {
    this.state.value = { ...this.state.value, ...change };
  }

  #empty(stage: Stage) {
    for (const key of [...this.#loads.keys()]) this.#stop(key);
    this.#rescheduling++;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.state.value = { ...blank(this.zone), stage };
  }

  #stop(key: string) {
    this.#loads.get(key)?.abort();
    this.#loads.delete(key);
    this.#watched.get(key)?.();
    this.#watched.delete(key);
    this.#works.delete(key);
  }

  #storing(stored: Promise<void>) {
    this.#storingNow++;
    return stored.finally(() => this.#storingNow--);
  }

  #keep(edit = true) {
    if (this.#closed || this.state.value.stage.status !== 'open') return;
    if (edit) this.#edited = stash.now();
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.flush(), SAVE_DELAY);
  }

  #stored(): Work {
    const { date, time, zone, description, active, tabs } = this.state.value;
    const stored = tabs.map((tab): StoredTab => {
      const kept = this.#keptOf(tab);
      return { name: tab.name, version: tab.version, ...(kept && { kept }) };
    });
    return { shape: SHAPE, edited: this.#edited, date, time, zone, description, active, tabs: stored };
  }

  #keptOf(tab: Tab): Kept | undefined {
    if (tab.load.status !== 'ready') return tab.kept;
    const { sheet, base } = tab.load;
    const held = this.#works.get(tab.key);
    const work = held?.sheet === sheet && held.version === sheet.version ? held.work : sheet.stored();
    this.#works.set(tab.key, { sheet, version: sheet.version, work });
    return { base, work };
  }

  async #reopen() {
    try {
      const stored = await stash.read(this.owner);
      if (this.#closed) return;
      if (!stored) return this.#put({ stage: OPEN });
      const zone = this.zoneLocked ? this.zone : stored.zone;
      const effective = effectiveOf({ ...stored, zone });
      const kept = effective ? stored.tabs : [];
      const changed = await Promise.all(kept.map((tab) => this.#changed(tab, effective as Date)));
      if (this.#closed) return;
      const entities = kept.filter((_, index) => changed[index]).map(titleOf);
      if (entities.length > 0) return this.#put({ stage: { status: 'changed', entities } });
      this.#edited = stored.edited;
      const tabs = kept.map((tab): Tab => ({ key: keyOf(tab), name: tab.name, version: tab.version, load: { status: 'loading', loaded: 0, total: undefined }, ...(tab.kept && { kept: tab.kept }) }));
      const active = tabs.some(({ key }) => key === stored.active) ? stored.active : tabs[0]?.key;
      this.state.value = { ...blank(zone), date: stored.date, time: stored.time, description: stored.description, tabs, active };
      for (const tab of tabs) this.#load(tab);
    } catch (err) {
      if (!this.#closed) this.#put({ stage: { status: 'failed', error: toApiError(err) } });
    }
  }

  async #changed(tab: StoredTab, effective: Date) {
    const absent = (err: unknown) => {
      if (err instanceof ApiError && err.status === 404) return undefined;
      throw err;
    };
    const [entity, base] = await Promise.all([getEntity(this.#server, tab.name, tab.version).catch(absent), tab.kept ? this.#source(tab, effective).base(new AbortController().signal).catch(absent) : undefined]);
    if (!entity) return true;
    return tab.kept !== undefined && (base !== tab.kept.base || !fits(tab.kept.work, entity));
  }

  #source({ name, version }: Reference, effective: Date): Source {
    return {
      base: async (signal) => baseAt(await getEntityChangeSets(this.#server, name, version, undefined, signal), effective),
      page: (changeSetId, page, size, signal) => getAggregatePage(this.#server, name, version, changeSetId, page, size, signal),
    };
  }

  #largestPage() {
    this.#pageSize ??= getPageMax(this.#server)
      .catch(() => undefined)
      .then((max) => max ?? this.#limit);
    return this.#pageSize;
  }

  async #load(tab: Tab) {
    const { effective } = this;
    if (!effective) return;
    this.#stop(tab.key);
    const controller = new AbortController();
    this.#loads.set(tab.key, controller);
    const current = () => this.#loads.get(tab.key) === controller;
    const show = (load: TabLoad) => {
      if (current()) this.#put({ tabs: this.state.value.tabs.map((other) => (other.key !== tab.key ? other : load.status === 'ready' ? { key: other.key, name: other.name, version: other.version, load } : { ...other, load })) });
    };
    show({ status: 'loading', loaded: 0, total: undefined });
    try {
      const [entity, enums, pageSize] = await Promise.all([getEntity(this.#server, tab.name, tab.version), listEnums(this.#server), this.#largestPage()]);
      if (!current()) return;
      const open = () => new Sheet({ entity, enums });
      const loaded = await loadSheet({ source: this.#source(tab, effective), limit: this.#limit, pageSize, open, run: this.#run, onProgress: (progress) => show({ status: 'loading', ...progress }), signal: controller.signal });
      if (!current()) return;
      if (loaded.status === 'loaded') {
        const { sheet, base } = loaded;
        if (tab.kept && (base !== tab.kept.base || sheet.restore(tab.kept.work) > 0)) return this.#empty({ status: 'changed', entities: [titleOf(tab)] });
        this.#watched.set(
          tab.key,
          sheet.subscribe(({ rows, structure, marked }) => {
            if ((rows.size > 0 || structure) && !marked) this.#keep();
          }),
        );
        show({ status: 'ready', sheet, base });
        return this.#keep(false);
      }
      this.remove(tab.key);
      this.#put({ refusal: { kind: 'limit', entity: titleOf(tab), total: loaded.total, limit: this.#limit } });
    } catch (err) {
      show({ status: 'error', error: toApiError(err) });
    }
  }
}

function baseOf(tab: Tab) {
  return tab.load.status === 'ready' ? tab.load.base : tab.kept?.base;
}

function fits({ changed, deleted, added }: StoredSheet, { fields }: EntityDeclaration) {
  const names = new Set(fields.map(({ name }) => name));
  const keys = fields.filter(({ key }) => key).length;
  const placed = (cells: Record<string, unknown>) => Object.keys(cells).every((name) => names.has(name));
  return [...changed.map(({ key }) => key), ...deleted].every((key) => key.length === keys) && [...changed, ...added].every(({ cells }) => placed(cells));
}

function baseAt(changeSets: ChangeSet[], effective: Date) {
  return resolveChangeSet(changeSets, effective)?.id ?? null;
}

function effectiveOf({ date, time, zone }: Pick<Properties, 'date' | 'time' | 'zone'>) {
  return date === '' ? undefined : instantOf(date, time || MIDNIGHT, zone);
}
