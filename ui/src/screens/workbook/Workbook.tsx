import { useSignal } from '@preact/signals';
import { Check, ChevronLeft, ChevronRight, GripVertical, Maximize, Minimize, Plus, Trash2, TriangleAlert, X } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useLocation } from 'preact-iso';
import { useEffect, useId, useLayoutEffect, useMemo, useRef } from 'preact/hooks';

import './workbook.css';
import { ApiError } from '../../api/http';
import { Ask, type Asking } from '../../components/Ask';
import { Notice } from '../../components/Notice';
import { ErrorMessage, Loading } from '../../components/Status';
import { plural, timeZone } from '../../format';
import { useKeepAlive } from '../../keepAlive';
import { useLists } from '../../model';
import { releasesPath } from '../../routes';
import { useServer } from '../../server';
import { useDrivers } from '../../session';
import type { EntitySummary } from '../../types';
import { Create } from './Create';
import { MIDNIGHT, type Refusal, type Summary, type Tab, type Workbook, changesIn, dropFailed, keyOf, shownZone, titleOf, workbookOf } from './store';
import { SheetView } from '../../workbook/grid';
import { zoneNamed, zoneNames } from '../../workbook/zones';

type Draft = { date: string; time: string; zone: string };

const DRAG_THRESHOLD = 6;

export function WorkbookScreen() {
  const server = useServer();
  const [session] = useDrivers([server], server.id);
  const lists = useLists(server.id);
  useKeepAlive(server.driver, server.workbook?.keepAlive);
  if (!server.workbook || !session) return <NoScreen />;
  if (session.state.status === 'error') return <ErrorMessage error={session.state.error} />;
  if (lists.status === 'error') return <ErrorMessage error={lists.error} />;
  if (session.state.status === 'loading' || lists.status === 'loading') return <Loading />;
  const user = session.state.user?.id;
  if (!user || lists.data.entities.length === 0) return <NoScreen />;
  return <Page key={`${server.id}/${user}`} workbook={workbookOf(server.id, server.driver ?? '', user, server.workbook)} entities={lists.data.entities} proposeNow={server.workbook.proposeNow} />;
}

function NoScreen() {
  return <ErrorMessage error={new ApiError(404, `No screen for ${location.pathname}`)} />;
}

function Page({ workbook, entities, proposeNow }: { workbook: Workbook; entities: EntitySummary[]; proposeNow: boolean }) {
  const state = workbook.state.value;
  const maxed = useSignal(false);
  const asking = useSignal<Asking | undefined>(undefined);
  const creating = useSignal<{ summary: Summary; opener: HTMLElement } | undefined>(undefined);
  const preparing = useSignal(false);
  const changes = useSignal(workbook.changes);
  const { route } = useLocation();
  useEffect(() => () => dropFailed(workbook), [workbook]);
  useEffect(() => {
    const read = () => {
      changes.value = workbook.changes;
    };
    read();
    const stops = state.tabs.flatMap(({ load }) => (load.status === 'ready' ? [load.sheet.subscribe(read)] : []));
    return () => {
      for (const stop of stops) stop();
    };
  }, [state.tabs]);
  useEffect(() => {
    shownZone.value = state.zone;
    return () => {
      shownZone.value = undefined;
    };
  }, [state.zone]);

  const remove = (tab: Tab) => {
    const count = changesIn(tab);
    if (count === 0) return workbook.remove(tab.key);
    asking.value = { heading: 'Remove entity', line: `Do you really want to remove ${titleOf(tab)} from the workbook? You will lose changes to ${plural(count, 'row')}.`, verb: 'Remove', act: () => workbook.remove(tab.key) };
  };
  const discard = () => {
    asking.value = { heading: 'Discard workbook', line: 'Do you really want to discard the workbook?', verb: 'Discard', act: () => workbook.discard() };
  };

  const prepare = async (opener: HTMLElement) => {
    preparing.value = true;
    try {
      const summary = await workbook.prepare();
      if (summary) creating.value = { summary, opener };
    } finally {
      preparing.value = false;
    }
  };
  const create = async (proposed: boolean) => {
    const created = await workbook.create(proposed);
    if (created.status === 'refused') return created.message;
    creating.value = undefined;
    if (created.status === 'created') route(releasesPath(workbook.owner.server));
    return undefined;
  };
  const creator = (
    <button type="button" class="btn btn-sm btn-primary create" disabled={preparing.value || changes.value === 0 || !workbook.creatable} aria-busy={preparing.value} onClick={(event) => prepare(event.currentTarget)}>
      <Check size={14} aria-hidden="true" />
      Create change set
    </button>
  );

  const titled = (acts?: ComponentChildren) => (
    <header class="page-header compact">
      <div class="title">
        <h1>Workbook</h1>
      </div>
      {acts}
    </header>
  );
  const heading = titled();
  const active = state.tabs.find(({ key }) => key === state.active);
  const offered = entities.filter((entity) => !state.tabs.some(({ key }) => key === keyOf(entity)));
  const ready = workbook.effective !== undefined && state.description.trim() !== '';

  const { stage } = state;
  if (stage.status !== 'open') {
    return (
      <div class="workbook">
        {heading}
        {stage.status === 'opening' && <Loading />}
        {stage.status === 'failed' && <ErrorMessage error={stage.error} />}
        {stage.status === 'changed' && (
          <p class="workbook-refusal unrestored">
            <Notice kind="error" role="alert">
              The workbook was not restored. {listed(stage.entities)} {stage.entities.length === 1 ? 'has' : 'have'} different rows in force.
            </Notice>
            <button type="button" class="btn btn-sm" onClick={() => workbook.forget()}>
              Dismiss
            </button>
          </p>
        )}
      </div>
    );
  }

  return (
    <div class={maxed.value ? 'workbook maxed' : 'workbook'}>
      {titled(
        <span class="acts">
          {creator}
          <button type="button" class="btn btn-sm" disabled={!workbook.started} onClick={discard}>
            <Trash2 size={14} aria-hidden="true" />
            Discard
          </button>
        </span>,
      )}
      {asking.value && <Ask asking={asking.value} onDone={() => (asking.value = undefined)} />}
      {creating.value && <Create summary={creating.value.summary} proposeNow={proposeNow} opener={creating.value.opener} onCreate={create} onCancel={() => (creating.value = undefined)} />}
      <Properties workbook={workbook} />
      {state.refusal && (
        <p class="workbook-refusal">
          <Notice kind="error" role="alert">
            {refusalText(state.refusal)}
          </Notice>
        </p>
      )}
      <div class="workbook-tabs">
        <span class={ready && offered.length > 0 ? 'add' : 'add none'}>
          <Plus size={16} aria-hidden="true" />
          <select
            aria-label="Add an entity"
            title="Add an entity"
            disabled={!ready || offered.length === 0}
            value=""
            onChange={(event) => {
              const entity = offered.find((candidate) => keyOf(candidate) === event.currentTarget.value);
              event.currentTarget.value = '';
              if (entity) workbook.add(entity);
            }}
          >
            <option value="">Add an entity</option>
            {offered.map((entity) => (
              <option key={keyOf(entity)} value={keyOf(entity)}>
                {titleOf(entity)}
              </option>
            ))}
          </select>
        </span>
        <Strip workbook={workbook} onRemove={remove} />
        <span class="spacer" />
        {maxed.value && creator}
        <button type="button" class="slide" aria-label={maxed.value ? 'Restore' : 'Maximise'} title={maxed.value ? 'Restore' : 'Maximise'} aria-pressed={maxed.value} onClick={() => (maxed.value = !maxed.value)}>
          {maxed.value ? <Minimize size={16} aria-hidden="true" /> : <Maximize size={16} aria-hidden="true" />}
        </button>
      </div>
      {active && <Body key={active.key} tab={active} onCheck={() => workbook.check(active.key)} />}
    </div>
  );
}

function Properties({ workbook }: { workbook: Workbook }) {
  const state = workbook.state.value;
  const zones = useMemo(() => zoneNames(timeZone(), workbook.zone), [workbook.zone]);
  const list = useId();
  const locked = workbook.zoneLocked;
  const late = workbook.endsTooSoon || workbook.endSkipped;
  const skipped = workbook.startSkipped;
  const typed = useSignal<Partial<Draft>>({});
  const shown = { date: state.date, time: state.time, zone: state.zone, ...typed.value };
  const schedule = async (change: Partial<Draft>) => {
    typed.value = change;
    await workbook.schedule(change);
    typed.value = {};
  };
  const rezone = (text: string, settled: boolean) => {
    const zone = zoneNamed(text, zones);
    const longer = zones.some((name) => name.length > text.length && name.toLowerCase().startsWith(text.trim().toLowerCase()));
    if (zone && (settled || !longer)) return schedule({ zone });
    typed.value = settled ? {} : { zone: text };
  };
  return (
    <div class="workbook-properties">
      <label>
        Effective from
        <input type="date" class={skipped ? 'input input-sm input-error' : 'input input-sm'} aria-invalid={skipped} required disabled={state.checking} value={shown.date} onChange={(event) => schedule({ date: event.currentTarget.value })} />
      </label>
      <label>
        Time
        <input type="time" class={skipped ? 'input input-sm input-error' : 'input input-sm'} aria-invalid={skipped} required disabled={state.checking} value={shown.time} onChange={(event) => schedule({ time: event.currentTarget.value || MIDNIGHT })} />
      </label>
      <label>
        Effective until
        <input type="date" class={late ? 'input input-sm input-error' : 'input input-sm'} aria-invalid={late} value={state.endDate} onChange={(event) => workbook.end({ endDate: event.currentTarget.value })} />
      </label>
      <span class="field">
        <span aria-hidden="true">Time</span>
        <input type="time" class={late ? 'input input-sm input-error' : 'input input-sm'} aria-label="Effective until time" aria-invalid={late} value={state.endTime} onChange={(event) => workbook.end({ endTime: event.currentTarget.value || MIDNIGHT })} />
      </span>
      <label>
        Time zone
        <input type="text" class="input input-sm zone" readOnly={locked} size={locked ? shown.zone.length : undefined} list={locked ? undefined : list} autocomplete="off" spellcheck={false} disabled={state.checking} value={shown.zone} onInput={(event) => rezone(event.currentTarget.value, false)} onChange={(event) => rezone(event.currentTarget.value, true)} />
        {!locked && (
          <datalist id={list}>
            {zones.map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
        )}
      </label>
      <label class="wide">
        Description
        <input type="text" class="input input-sm" required value={state.description} onInput={(event) => workbook.describe(event.currentTarget.value)} />
      </label>
    </div>
  );
}

function Strip({ workbook, onRemove }: { workbook: Workbook; onRemove: (tab: Tab) => void }) {
  const { tabs, active } = workbook.state.value;
  const strip = useRef<HTMLDivElement>(null);
  const over = useSignal({ left: false, right: false });
  const carried = useSignal<string | undefined>(undefined);
  const dragging = useRef<{ key: string; from: number; moved: boolean } | undefined>(undefined);

  const measure = () => {
    const element = strip.current;
    if (!element) return;
    const left = element.scrollLeft > 1;
    const right = element.scrollLeft + element.clientWidth < element.scrollWidth - 1;
    if (left !== over.value.left || right !== over.value.right) over.value = { left, right };
  };
  const boxes = () => [...(strip.current?.querySelectorAll<HTMLElement>('.tab') ?? [])];
  const slide = (direction: 1 | -1) => {
    const element = strip.current;
    if (!element) return;
    const from = element.getBoundingClientRect().left;
    const to = from + element.clientWidth;
    const next = direction === 1 ? boxes().find((tab) => tab.getBoundingClientRect().right > to + 1) : boxes().findLast((tab) => tab.getBoundingClientRect().left < from - 1);
    next?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  useLayoutEffect(measure);
  useEffect(() => {
    addEventListener('resize', measure);
    return () => removeEventListener('resize', measure);
  }, []);
  useEffect(() => {
    strip.current?.querySelector('.tab.current')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    measure();
  }, [active, tabs.length]);

  const grab = (event: MouseEvent, key: string) => {
    if (event.button !== 0) return;
    dragging.current = { key, from: event.clientX, moved: false };
    const onMove = (moving: MouseEvent) => {
      const drag = dragging.current;
      if (!drag) return;
      if (!drag.moved && Math.abs(moving.clientX - drag.from) < DRAG_THRESHOLD) return;
      drag.moved = true;
      carried.value = drag.key;
      const at = workbook.state.value.tabs.findIndex((tab) => tab.key === drag.key);
      const rects = boxes().map((tab) => tab.getBoundingClientRect());
      const index = rects.findIndex((box) => moving.clientX >= box.left && moving.clientX <= box.right);
      const box = rects[index];
      if (!box || index === at) return;
      const middle = (box.left + box.right) / 2;
      if (index > at ? moving.clientX > middle : moving.clientX < middle) workbook.move(drag.key, index);
    };
    const onUp = () => {
      removeEventListener('mousemove', onMove);
      removeEventListener('mouseup', onUp);
      carried.value = undefined;
      setTimeout(() => {
        dragging.current = undefined;
      });
    };
    addEventListener('mousemove', onMove);
    addEventListener('mouseup', onUp);
  };

  return (
    <>
      {over.value.left && (
        <button type="button" class="slide" aria-label="Earlier tabs" title="Earlier tabs" onClick={() => slide(-1)}>
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
      )}
      <div class="strip" role="tablist" aria-label="Entities" ref={strip} onScroll={measure}>
        {tabs.map((tab) => (
          // biome-ignore lint/a11y/noStaticElementInteractions: the whole tab is the handle for dragging it, and its buttons do everything else
          <span key={tab.key} class={['tab', tab.key === active && 'current', carried.value === tab.key && 'carried'].filter(Boolean).join(' ')} onMouseDown={(event) => grab(event, tab.key)}>
            <GripVertical class="grip" size={12} aria-hidden="true" />
            <button type="button" role="tab" aria-selected={tab.key === active} onClick={() => !dragging.current?.moved && workbook.select(tab.key)}>
              {titleOf(tab)}
              <Marker tab={tab} />
            </button>
            <button type="button" class="close" aria-label={`Remove ${titleOf(tab)}`} title={`Remove ${titleOf(tab)}`} onClick={() => onRemove(tab)}>
              <X size={12} aria-hidden="true" />
            </button>
          </span>
        ))}
      </div>
      {over.value.right && (
        <button type="button" class="slide" aria-label="Later tabs" title="Later tabs" onClick={() => slide(1)}>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      )}
    </>
  );
}

function Marker({ tab }: { tab: Tab }) {
  const { load } = tab;
  const sheet = load.status === 'ready' ? load.sheet : undefined;
  const changed = useSignal(false);
  const failing = useSignal(false);
  useEffect(() => {
    const read = () => {
      changed.value = changesIn(tab) > 0;
      failing.value = sheet !== undefined && sheet.failureCount > 0;
    };
    read();
    return sheet?.subscribe(read);
  }, [sheet]);
  return (
    <span class="marker">
      {load.status === 'loading' && <Ring tab={tab} loaded={load.loaded} total={load.total} />}
      {load.status === 'error' && <TriangleAlert class="failed" size={12} role="img" aria-label="Could not be loaded" />}
      {load.status === 'ready' && failing.value && <TriangleAlert class="failing" size={12} role="img" aria-label="Has failures" />}
      {load.status === 'ready' && changed.value && !failing.value && <span class="dot" role="img" aria-label="Has changes" />}
    </span>
  );
}

function Ring({ tab, loaded, total }: { tab: Tab; loaded: number; total: number | undefined }) {
  const share = total ? loaded / total : 0;
  return (
    <svg class="ring" viewBox="0 0 12 12" role="progressbar" aria-label={`Loading ${titleOf(tab)}`} aria-valuemin={0} aria-valuenow={loaded} aria-valuemax={total}>
      <circle cx="6" cy="6" r="4.5" pathLength={100} />
      <circle class="done" cx="6" cy="6" r="4.5" pathLength={100} stroke-dasharray={`${share * 100} 100`} />
    </svg>
  );
}

function Body({ tab, onCheck }: { tab: Tab; onCheck: () => void }) {
  const { load } = tab;
  return (
    <div class="workbook-body" role="tabpanel" aria-label={titleOf(tab)}>
      {load.status === 'loading' && (
        <p class="workbook-progress">
          <progress class="progress progress-primary" value={load.total ? load.loaded : undefined} max={load.total || undefined} />
          {load.total !== undefined && (
            <span>
              {count(load.loaded)} of {count(load.total)} {load.total === 1 ? 'row' : 'rows'}
            </span>
          )}
        </p>
      )}
      {load.status === 'error' && <ErrorMessage error={load.error} />}
      {load.status === 'ready' && (
        <div class="workbook-sheet">
          <SheetView sheet={load.sheet} check={{ run: onCheck, ...(tab.checked && { state: tab.checked }) }} />
        </div>
      )}
    </div>
  );
}

function refusalText(refusal: Refusal) {
  if (refusal.kind === 'failed') return refusal.error.message;
  if (refusal.kind === 'limit') return `${refusal.entity} has ${count(refusal.total)} rows. The limit is ${count(refusal.limit)}.`;
  if (refusal.kind === 'type') return `${refusal.entity} cannot be opened. ${refusal.fields.map(({ name, type }) => `${name} is ${type}`).join(', ')}.`;
  if (refusal.kind === 'stale') return `${listed(refusal.entities)} ${refusal.entities.length === 1 ? 'has' : 'have'} different rows in force since the workbook loaded them`;
  if (refusal.kind === 'json') return `${refusal.entity} cannot be written. ${listed(refusal.fields)} ${refusal.fields.length === 1 ? 'holds' : 'hold'} JSON.`;
  if (refusal.kind === 'empty') return `${refusal.entity} cannot be written. ${listed(refusal.fields)} ${refusal.fields.length === 1 ? 'holds' : 'hold'} an empty value.`;
  if (refusal.kind === 'ends') return 'Effective until is not later than Effective from';
  if (refusal.kind === 'undeployed') return refusal.migrations.map(({ name, entities }) => (entities ? `${name} is awaiting deployment and changes ${listed(entities)}.` : `${name} is awaiting deployment, and Filby cannot tell what it changes.`)).join(' ');
  return `${refusal.entities.join(', ')} ${refusal.entities.length === 1 ? 'has' : 'have'} different rows in force on that date`;
}

function listed(names: string[]) {
  return new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(names);
}

function count(value: number) {
  return new Intl.NumberFormat(navigator.language).format(value);
}
