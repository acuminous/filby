import { type Signal, signal } from '@preact/signals';

import { getAggregatePage, getEntity, getEntityChangeSets, getPageMax } from '../../api/entities';
import { listEnums } from '../../api/enums';
import type { ApiError } from '../../api/http';
import { timeZone } from '../../format';
import { toApiError } from '../../hooks';
import { resolveChangeSet } from '../../resolveChangeSet';
import type { ChangeSet, Reference } from '../../types';
import { type Progress, type Source, createQueue, loadSheet } from '../../workbook/load';
import { Sheet } from '../../workbook/sheet';
import { instantOf } from '../../workbook/zones';

export type TabLoad = ({ status: 'loading' } & Progress) | { status: 'ready'; sheet: Sheet; base: number | null } | { status: 'error'; error: ApiError };

export type Tab = Reference & { key: string; load: TabLoad };

export type Properties = { date: string; time: string; zone: string; description: string };

export type Refusal = { kind: 'limit'; entity: string; total: number; limit: number } | { kind: 'moved'; entities: string[] } | { kind: 'failed'; error: ApiError };

export type State = Properties & { tabs: Tab[]; active: string | undefined; refusal: Refusal | undefined; checking: boolean };

export const MIDNIGHT = '00:00';

export const shownZone = signal<string | undefined>(undefined);

const workbooks = new Map<string, Workbook>();

export function workbookOf(server: string, user: string, limit: number) {
  const key = `${server}/${user}`;
  const held = workbooks.get(key);
  if (held) return held;
  const workbook = new Workbook(server, limit);
  workbooks.set(key, workbook);
  return workbook;
}

export function reset() {
  for (const workbook of workbooks.values()) workbook.discard();
  workbooks.clear();
  shownZone.value = undefined;
}

export function keyOf({ name, version }: Reference) {
  return `${name}@${version}`;
}

export function titleOf({ name, version }: Reference) {
  return version > 1 ? `${name} v${version}` : name;
}

export function changesIn({ load }: Tab) {
  if (load.status !== 'ready') return 0;
  const { added, changed, deleted } = load.sheet.counts;
  return added + changed + deleted;
}

function blank(): State {
  return { date: '', time: MIDNIGHT, zone: timeZone(), description: '', tabs: [], active: undefined, refusal: undefined, checking: false };
}

export class Workbook {
  readonly state: Signal<State> = signal(blank());

  #server: string;
  #limit: number;
  #run = createQueue();
  #loads = new Map<string, AbortController>();
  #pageSize: Promise<number> | undefined;
  #rescheduling = 0;

  constructor(server: string, limit: number) {
    this.#server = server;
    this.#limit = limit;
  }

  get effective() {
    return effectiveOf(this.state.value);
  }

  get started() {
    const { date, description, tabs } = this.state.value;
    return date !== '' || description !== '' || tabs.length > 0;
  }

  describe(description: string) {
    this.#put({ description });
  }

  async schedule(when: Partial<Pick<Properties, 'date' | 'time' | 'zone'>>) {
    const before = this.state.value;
    const wanted = { date: before.date, time: before.time, zone: before.zone, ...when };
    const effective = effectiveOf(wanted);
    if (before.tabs.length === 0) return this.#put({ ...wanted, refusal: undefined });
    if (!effective || effective.getTime() === this.effective?.getTime()) return this.#put(effective ? { ...wanted, refusal: undefined } : {});
    const attempt = ++this.#rescheduling;
    this.#put({ checking: true });
    try {
      const settled = before.tabs.filter((tab) => tab.load.status === 'ready');
      const bases = await Promise.all(settled.map((tab) => this.#source(tab, effective).base(new AbortController().signal)));
      if (attempt !== this.#rescheduling) return;
      const open = this.state.value.tabs;
      const moved = settled.filter((tab, index) => open.some(({ key }) => key === tab.key) && tab.load.status === 'ready' && bases[index] !== tab.load.base);
      if (moved.length > 0) return this.#put({ checking: false, refusal: { kind: 'moved', entities: moved.map(titleOf) } });
      this.#put({ ...wanted, checking: false, refusal: undefined });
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
    this.#load(tab);
  }

  remove(key: string) {
    const { tabs, active } = this.state.value;
    const index = tabs.findIndex((tab) => tab.key === key);
    if (index === -1) return;
    this.#stop(key);
    const kept = tabs.filter((tab) => tab.key !== key);
    this.#put({ tabs: kept, active: active === key ? kept[Math.min(index, kept.length - 1)]?.key : active });
  }

  move(key: string, to: number) {
    const { tabs } = this.state.value;
    const from = tabs.findIndex((tab) => tab.key === key);
    const moved = tabs[from];
    if (!moved || from === to || to < 0 || to >= tabs.length) return;
    const order = tabs.filter((tab) => tab.key !== key);
    order.splice(to, 0, moved);
    this.#put({ tabs: order });
  }

  select(key: string) {
    if (this.state.value.tabs.some((tab) => tab.key === key)) this.#put({ active: key });
  }

  dismiss() {
    this.#put({ refusal: undefined });
  }

  discard() {
    for (const key of [...this.#loads.keys()]) this.#stop(key);
    this.#rescheduling++;
    this.state.value = blank();
  }

  #put(change: Partial<State>) {
    this.state.value = { ...this.state.value, ...change };
  }

  #stop(key: string) {
    this.#loads.get(key)?.abort();
    this.#loads.delete(key);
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
      if (current()) this.#put({ tabs: this.state.value.tabs.map((other) => (other.key === tab.key ? { ...other, load } : other)) });
    };
    show({ status: 'loading', loaded: 0, total: undefined });
    try {
      const [entity, enums, pageSize] = await Promise.all([getEntity(this.#server, tab.name, tab.version), listEnums(this.#server), this.#largestPage()]);
      if (!current()) return;
      const open = () => new Sheet({ entity, enums, effective: effective.toISOString() });
      const loaded = await loadSheet({ source: this.#source(tab, effective), limit: this.#limit, pageSize, open, run: this.#run, onProgress: (progress) => show({ status: 'loading', ...progress }), signal: controller.signal });
      if (!current()) return;
      if (loaded.status === 'loaded') return show({ status: 'ready', sheet: loaded.sheet, base: loaded.base });
      this.remove(tab.key);
      this.#put({ refusal: { kind: 'limit', entity: titleOf(tab), total: loaded.total, limit: this.#limit } });
    } catch (err) {
      show({ status: 'error', error: toApiError(err) });
    }
  }
}

function baseAt(changeSets: ChangeSet[], effective: Date) {
  return resolveChangeSet(changeSets, effective)?.id ?? null;
}

function effectiveOf({ date, time, zone }: Pick<Properties, 'date' | 'time' | 'zone'>) {
  return date === '' ? undefined : instantOf(date, time || MIDNIGHT, zone);
}
