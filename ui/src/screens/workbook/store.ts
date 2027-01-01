import { type Signal, signal } from '@preact/signals';

import { getAggregatePage, getEntity, getEntityChangeSets, getPageMax, preprocessRows } from '../../api/entities';
import { listEnums } from '../../api/enums';
import { ApiError, UnservableError } from '../../api/http';
import { createDraft, getAccess, getApplied, getUndeployed } from '../../api/releases';
import { basePath } from '../../base';
import { toApiError } from '../../hooks';
import { resolveChangeSet } from '../../resolveChangeSet';
import { setUser, userOf } from '../../session';
import type { ChangeSet, EntityDeclaration, Reference } from '../../types';
import { type Rows, type Unchecked, checkSheet } from '../../workbook/check';
import { type Progress, type Source, createQueue, loadSheet } from '../../workbook/load';
import { type Counts, Sheet, type StoredSheet } from '../../workbook/sheet';
import { type Holder, type Kept, type Owner, SHAPE, type StoredTab, type Work, type WorkStore, createStash, indexedDbStore, rowsIn } from '../../workbook/stash';
import { type Counting, countingAgainst, highestApplied } from '../../workbook/undeployed';
import { unhandledFields } from '../../workbook/values';
import { EXPIRY, type Frame, frameOf, writeChangeSet } from '../../workbook/write';
import { instantOf, isAcceptedZone } from '../../workbook/zones';

export type TabLoad = ({ status: 'loading' } & Progress) | { status: 'ready'; sheet: Sheet; base: number | null } | { status: 'error'; error: ApiError };

export type Checked = { status: 'checking' } | { status: 'passed'; version: number; others: string } | { status: 'failed'; error: ApiError; version: number };

export type Tab = Reference & { key: string; load: TabLoad; kept?: Kept; checked?: Checked };

export type Properties = { date: string; time: string; zone: string; description: string; endDate: string; endTime: string };

export type Settings = { timezone: string; lockTimezone: boolean; rowLimit: number; textTypes?: readonly string[] };

export type Awaiting = { name: string; link?: string; entities: string[] | undefined };

export type Refusal = { kind: 'limit'; entity: string; total: number; limit: number } | { kind: 'type'; entity: string; fields: { name: string; type: string }[] } | { kind: 'value'; entity: string; field: string; value: string } | { kind: 'moved'; entities: string[] } | { kind: 'failed'; error: ApiError } | { kind: 'stale'; entities: string[] } | { kind: 'undeployed'; migrations: Awaiting[] } | { kind: 'ends' };

export type Later = { id: number; description: string; effective: string };

export type Summarised = { description: string; date: string; time: string; entities: { key: string; title: string; counts: Counts }[] };

export type Summary = { changeSets: Summarised[]; zone: string; later: Later[]; mayPropose: boolean };

export type Created = { status: 'created'; draft: string } | { status: 'unready' } | { status: 'refused'; message: string };

export type Stage = { status: 'opening' } | { status: 'open' } | { status: 'changed'; entities: string[] } | { status: 'failed'; error: ApiError };

export type State = Properties & { tabs: Tab[]; active: string | undefined; refusal: Refusal | undefined; checking: boolean; stage: Stage };

export const MIDNIGHT = '00:00';
export const SAVE_DELAY = 250;

const CHANNEL = 'filby-ui:workbook';
const APPLIED_TIMEOUT = 30000;
const OPEN: Stage = { status: 'open' };

export const shownZone = signal<string | undefined>(undefined);

const workbooks = new Map<string, Workbook>();

let stash = createStash(indexedDbStore());
let channel: BroadcastChannel | undefined;
let attending: (() => void) | undefined;
let gone = false;

export function workbookOf(server: string, driver: string, user: string, settings: Settings) {
  const key = `${server}/${user}`;
  const held = workbooks.get(key);
  if (held) return held;
  const workbook = new Workbook({ scope: basePath(), server, driver, user }, settings);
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
  return { date: '', time: MIDNIGHT, zone, description: '', endDate: '', endTime: MIDNIGHT, tabs: [], active: undefined, refusal: undefined, checking: false, stage: OPEN };
}

export class Workbook {
  readonly state: Signal<State>;
  readonly owner: Owner;
  readonly zone: string;
  readonly zoneLocked: boolean;

  #server: string;
  #limit: number;
  #textTypes: readonly string[];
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

  constructor(owner: Owner, { timezone, lockTimezone, rowLimit, textTypes = [] }: Settings) {
    this.owner = owner;
    this.zone = timezone;
    this.zoneLocked = lockTimezone;
    this.#server = owner.server;
    this.#limit = rowLimit;
    this.#textTypes = textTypes;
    this.state = signal({ ...blank(timezone), stage: stash.enabled ? { status: 'opening' } : OPEN });
    if (stash.enabled) this.#reopen();
  }

  get effective() {
    return effectiveOf(this.state.value);
  }

  get ending() {
    const { endDate, endTime, zone } = this.state.value;
    return effectiveOf({ date: endDate, time: endTime, zone });
  }

  get endsTooSoon() {
    const { effective, ending } = this;
    return effective !== undefined && ending !== undefined && ending.getTime() <= effective.getTime();
  }

  get startSkipped() {
    return this.state.value.date !== '' && this.effective === undefined;
  }

  get endSkipped() {
    return this.state.value.endDate !== '' && this.ending === undefined;
  }

  get started() {
    const { date, description, endDate, tabs } = this.state.value;
    return date !== '' || description !== '' || endDate !== '' || tabs.length > 0;
  }

  get changes() {
    return this.state.value.tabs.reduce((sum, tab) => sum + changesIn(tab), 0);
  }

  describe(description: string) {
    this.#put({ description });
    this.#keep();
  }

  end(when: Partial<Pick<Properties, 'endDate' | 'endTime'>>) {
    this.#put({ ...when, ...(this.state.value.refusal?.kind === 'ends' && { refusal: undefined }) });
    this.#keep();
  }

  async schedule(when: Partial<Pick<Properties, 'date' | 'time' | 'zone'>>) {
    const before = this.state.value;
    const wanted = { date: before.date, time: before.time, zone: before.zone, ...when, ...(this.zoneLocked && { zone: this.zone }) };
    const effective = effectiveOf(wanted);
    const settle = (change: Partial<State>) => {
      this.#put(change);
      for (const { load } of this.state.value.tabs) if (load.status === 'ready') load.sheet.rezone(this.state.value.zone);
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
    const { failures, at } = await this.#check(key);
    if (at !== key && this.state.value.active === key) this.select(at);
    return failures;
  }

  async #check(key: string): Promise<{ failures: number | undefined; at: string }> {
    const tab = this.state.value.tabs.find((each) => each.key === key);
    const { effective, ending } = this;
    if (tab?.load.status !== 'ready' || tab.checked?.status === 'checking' || !effective) return { failures: undefined, at: key };
    const { sheet } = tab.load;
    const show = (checked?: Checked) => {
      const shown = ({ checked: _, ...other }: Tab): Tab => ({ ...other, ...(checked && { checked }) });
      this.#put({ tabs: this.state.value.tabs.map((other) => (other.load.status === 'ready' && other.load.sheet === sheet ? shown(other) : other)) });
    };
    show({ status: 'checking' });
    const unchecked: Unchecked[] = [];
    const send = async (rows: Rows) => {
      const answer = await preprocessRows(this.#server, tab.name, tab.version, rows);
      unchecked.splice(0, unchecked.length, ...(Array.isArray(answer?.unchecked) ? answer.unchecked : []));
      return answer;
    };
    try {
      const failures = await checkSheet(sheet, { effective, others: this.#others(key).map((other) => other.sheet), ...(ending && { until: { effective: ending, description: `${this.state.value.description.trim()} ${EXPIRY}` } }), send });
      show(failures === 0 && unchecked.length === 0 ? { status: 'passed', version: sheet.version, others: this.#othersVersion(key) } : undefined);
      if (failures > 0 || unchecked.length === 0) return { failures, at: key };
      return { failures: undefined, at: (await this.#checkEach(unchecked)) ?? key };
    } catch (err) {
      show({ status: 'failed', error: toApiError(err), version: sheet.version });
      return { failures: undefined, at: key };
    }
  }

  async #checkEach(entities: Unchecked[]) {
    let failing: string | undefined;
    for (const { key } of this.state.value.tabs.filter((tab) => entities.some(({ name, version }) => name === tab.name && version === tab.version))) {
      if ((await this.check(key)) !== 0) failing ??= key;
    }
    return failing;
  }

  checked(key: string): Checked | undefined {
    const checked = this.state.value.tabs.find((each) => each.key === key)?.checked;
    return checked?.status === 'passed' && checked.others !== this.#othersVersion(key) ? undefined : checked;
  }

  #others(key: string) {
    return this.state.value.tabs.flatMap((other) => (other.key !== key && other.load.status === 'ready' ? [{ key: other.key, sheet: other.load.sheet }] : []));
  }

  #othersVersion(key: string) {
    return [`${this.ending?.getTime()}`, ...this.#others(key).map((other) => `${other.key} ${other.sheet.content}`)].join('\n');
  }

  get creatable() {
    const { description, tabs } = this.state.value;
    return this.effective !== undefined && !this.endSkipped && description.trim() !== '' && this.changes > 0 && tabs.every(({ load }) => load.status === 'ready');
  }

  async prepare(): Promise<Summary | undefined> {
    const prepared = await this.#prepare();
    return prepared?.summary;
  }

  async create(proposed: boolean): Promise<Created> {
    const prepared = await this.#prepare();
    if (!prepared) return { status: 'unready' };
    try {
      const answer = await createDraft(this.#server, { ...writeChangeSet(prepared.properties, prepared.frames), proposed });
      if (!answer.ok) return { status: 'refused', message: answer.refusal.message };
      await this.discard();
      return { status: 'created', draft: answer.value.id };
    } catch (err) {
      return { status: 'refused', message: toApiError(err).message };
    }
  }

  async #prepare(): Promise<{ summary: Summary; properties: Properties; frames: Frame[] } | undefined> {
    const { effective, ending } = this;
    if (!effective || !this.creatable) return undefined;
    this.#put({ refusal: undefined });
    const refuse = (refusal: Refusal, key?: string) => {
      this.#put({ refusal, ...(key !== undefined && { active: key }) });
      return undefined;
    };
    if (this.endsTooSoon) return refuse({ kind: 'ends' });
    const { date, time, zone, description, endDate, endTime } = this.state.value;
    const properties = { date, time, zone, description, endDate, endTime };
    try {
      for (const { key } of this.state.value.tabs) {
        const { failures, at } = await this.#passes(key);
        if (failures !== 0) {
          this.select(at);
          return undefined;
        }
      }
      const tabs = this.state.value.tabs.flatMap((tab) => (tab.load.status === 'ready' ? [{ tab, sheet: tab.load.sheet, base: tab.load.base }] : []));
      if (tabs.length !== this.state.value.tabs.length || effective.getTime() !== this.effective?.getTime() || ending?.getTime() !== this.ending?.getTime()) return undefined;
      const written = tabs.flatMap(({ tab, sheet }) => {
        const frame = frameOf(sheet);
        return frame ? [{ tab, frame }] : [];
      });
      if (written.length === 0) return undefined;
      const changeSets = await Promise.all(tabs.map(({ tab }) => getEntityChangeSets(this.#server, tab.name, tab.version)));
      const stale = tabs.filter(({ base }, index) => baseAt(changeSets[index] ?? [], effective) !== base);
      if (stale.length > 0) return refuse({ kind: 'stale', entities: stale.map(({ tab }) => titleOf(tab)) });
      const undeployed = await getUndeployed(this.#server, highestApplied(await getApplied(this.#server, APPLIED_TIMEOUT)));
      if (!undeployed.ok) return refuse({ kind: 'failed', error: new ApiError(0, undeployed.refusal.message) });
      const counting = countingAgainst(undeployed.value.items, written.map(({ frame }) => frame.entity), ending ?? effective);
      if (counting.length > 0) return refuse({ kind: 'undeployed', migrations: counting.map(awaiting) });
      const access = await getAccess(this.#server);
      const later = new Map<number, Later>();
      for (const [index, { tab }] of tabs.entries()) {
        if (!written.some((each) => each.tab === tab)) continue;
        for (const { id, description, effective: from } of changeSets[index] ?? []) if (Date.parse(from) > effective.getTime()) later.set(id, { id, description, effective: from });
      }
      const counted = (counts: (frame: Frame) => Counts) => written.map(({ tab, frame }) => ({ key: tab.key, title: titleOf(tab), counts: counts(frame) }));
      const first = { description: description.trim(), date, time: time || MIDNIGHT, entities: counted((frame) => frame.counts) };
      const second = ending && { description: `${first.description} ${EXPIRY}`, date: endDate, time: endTime || MIDNIGHT, entities: counted((frame) => frame.reverse.counts) };
      return {
        properties,
        frames: written.map(({ frame }) => frame),
        summary: { changeSets: [first, ...(second ? [second] : [])], zone, later: [...later.values()].sort((a, b) => Date.parse(a.effective) - Date.parse(b.effective) || a.id - b.id), mayPropose: access.includes('PROPOSE_DRAFT') },
      };
    } catch (err) {
      return refuse({ kind: 'failed', error: toApiError(err) });
    }
  }

  async #passes(key: string) {
    const tab = this.state.value.tabs.find((each) => each.key === key);
    const checked = this.checked(key);
    if (tab?.load.status === 'ready' && checked?.status === 'passed' && checked.version === tab.load.sheet.version && tab.load.sheet.failureCount === 0) return { failures: 0, at: key };
    return this.#check(key);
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
    const { date, time, zone, description, endDate, endTime, active, tabs } = this.state.value;
    const stored = tabs.map((tab): StoredTab => {
      const kept = this.#keptOf(tab);
      return { name: tab.name, version: tab.version, ...(kept && { kept }) };
    });
    return { shape: SHAPE, edited: this.#edited, date, time, zone, description, ...(endDate !== '' && { endDate, endTime }), active, tabs: stored };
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
      const zone = this.zoneLocked || !isAcceptedZone(stored.zone) ? this.zone : stored.zone;
      const effective = effectiveOf({ ...stored, zone });
      const kept = stored.tabs;
      const changed = effective ? await Promise.all(kept.map((tab) => this.#changed(tab, effective))) : [];
      if (this.#closed) return;
      const entities = kept.filter((_, index) => changed[index]).map(titleOf);
      if (entities.length > 0) return this.#put({ stage: { status: 'changed', entities } });
      this.#edited = stored.edited;
      const tabs = kept.map((tab): Tab => ({ key: keyOf(tab), name: tab.name, version: tab.version, load: { status: 'loading', loaded: 0, total: undefined }, ...(tab.kept && { kept: tab.kept }) }));
      const active = tabs.some(({ key }) => key === stored.active) ? stored.active : tabs[0]?.key;
      this.state.value = { ...blank(zone), date: stored.date, time: stored.time, description: stored.description, ...(typeof stored.endDate === 'string' && { endDate: stored.endDate }), ...(typeof stored.endTime === 'string' && { endTime: stored.endTime }), tabs, active };
      if (effective) for (const tab of tabs) this.#load(tab);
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
      page: (changeSetId, after, size, signal) => getAggregatePage(this.#server, name, version, changeSetId, after, size, signal),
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
      const unhandled = unhandledFields(entity, enums, this.#textTypes);
      if (unhandled.length > 0) {
        this.remove(tab.key);
        return this.#put({ refusal: { kind: 'type', entity: titleOf(tab), fields: unhandled.map(({ name, type }) => ({ name, type })) } });
      }
      const open = () => new Sheet({ entity, enums, zone: this.state.value.zone });
      const loaded = await loadSheet({ source: this.#source(tab, effective), limit: this.#limit, pageSize, open, run: this.#run, onProgress: (progress) => show({ status: 'loading', ...progress }), signal: controller.signal, lasting: (err) => err instanceof UnservableError });
      if (!current()) return;
      if (loaded.status === 'loaded') {
        const { sheet, base } = loaded;
        sheet.rezone(this.state.value.zone);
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
      if (!(err instanceof UnservableError)) return show({ status: 'error', error: toApiError(err) });
      if (!current()) return;
      this.remove(tab.key);
      this.#put({ refusal: { kind: 'value', entity: titleOf(tab), field: String(err.path[1]), value: err.value } });
    }
  }
}

function awaiting({ name, link, entities }: Counting): Awaiting {
  return { name, ...(link !== undefined && { link }), entities: entities?.map(titleOf) };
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
