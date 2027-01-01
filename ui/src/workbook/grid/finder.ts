import type { Sheet } from '../sheet';
import { type Found, type Query, type Sought, type Target, readable } from './finding';
import type { Answered, Asked, Loaded } from './findingWork';

export type Looked = { found: Found; veiled: boolean };

export type Finder = {
  search(rows: readonly number[], veiled: readonly number[], query: Query): Promise<Looked | undefined>;
  replace(targets: readonly Target[], query: Sought, replacement: string): Promise<readonly string[] | 'abandoned' | undefined>;
  close(): void;
};

export type Working = { postMessage(asked: Asked): void; terminate(): void; addEventListener(type: 'message', heard: (event: { data: Answered }) => void): void };

export type Spawn = () => Working;

type Request = Asked extends infer Each ? (Each extends Asked ? Omit<Each, 'id' | 'load'> : never) : never;

type Job = { id: number; request: Request; settle: (answer: Answered | 'abandoned' | undefined) => void };

export const PATIENCE = 2000;
export const GRACE = 250;

function newWorker(): Working {
  return new Worker(new URL('./findWorker.ts', import.meta.url), { type: 'module' });
}

function snapshot(sheet: Sheet): Loaded {
  return { rows: sheet.rows, cells: sheet.rows.map((row) => sheet.cells(row)), lists: sheet.columns.map(({ list }) => list) };
}

export function createFinder(sheet: Sheet, spawn: Spawn = newWorker): Finder {
  let worker: Working | undefined;
  let loaded: number | undefined;
  let job: Job | undefined;
  let started = 0;
  let next = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let due = Number.POSITIVE_INFINITY;

  const rest = () => {
    clearTimeout(timer);
    timer = undefined;
    due = Number.POSITIVE_INFINITY;
  };

  const stop = () => {
    rest();
    worker?.terminate();
    worker = undefined;
    loaded = undefined;
  };

  const overrun = () => {
    const stuck = job;
    stop();
    if (!stuck) return;
    if (started !== stuck.id) return post(stuck, false);
    job = undefined;
    stuck.settle('abandoned');
  };

  const watch = (time: number) => {
    clearTimeout(timer);
    timer = setTimeout(overrun, time);
    due = Date.now() + time;
  };

  const hear = (from: Working, answer: Answered) => {
    if (from !== worker) return;
    if (answer.kind === 'started') {
      started = answer.id;
      return watch(PATIENCE);
    }
    if (answer.id !== job?.id) return;
    const done = job;
    job = undefined;
    rest();
    done.settle(answer);
  };

  const post = ({ id, request }: Job, overtaking: boolean) => {
    if (!worker) {
      const made = spawn();
      made.addEventListener('message', ({ data }) => hear(made, data));
      worker = made;
    }
    const load = loaded === sheet.version ? undefined : snapshot(sheet);
    loaded = sheet.version;
    worker.postMessage({ ...request, id, ...(load && { load }) });
    if (overtaking && !load) {
      if (Date.now() + GRACE < due) watch(GRACE);
    } else if (timer === undefined) watch(PATIENCE);
  };

  const ask = (request: Request) =>
    new Promise<Answered | 'abandoned' | undefined>((settle) => {
      const overtaken = job;
      overtaken?.settle(undefined);
      job = { id: ++next, request, settle };
      post(job, overtaken !== undefined);
    });

  const drop = () => {
    job?.settle(undefined);
    job = undefined;
  };

  return {
    async search(rows, veiled, query) {
      const none = { codes: [], width: sheet.columns.length };
      if (query.text === '' || !readable(query)) {
        drop();
        return { found: none, veiled: false };
      }
      const answer = await ask({ kind: 'search', rows, veiled, query });
      if (answer === 'abandoned') return { found: { ...none, abandoned: true }, veiled: false };
      return answer?.kind === 'found' ? { found: answer.found, veiled: answer.veiled } : undefined;
    },
    async replace(targets, query, replacement) {
      const answer = await ask({ kind: 'replace', targets, query, replacement });
      if (answer === 'abandoned') return answer;
      return answer?.kind === 'replaced' ? answer.values : undefined;
    },
    close() {
      drop();
      stop();
    },
  };
}
