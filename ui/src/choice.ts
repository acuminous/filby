import type { Level } from './structure';

export const KINDS = ['include', 'exclude'] as const;

export type Kind = (typeof KINDS)[number];

export type Choice = { kind: Kind; names: string[] };

export type Offered = Record<Kind, string[]>;

export const NOTHING: Offered = { include: [], exclude: [] };

const SHALLOW = 'fby_shallow';

export function choicesIn(query: URLSearchParams): Choice[] {
  return KINDS.filter((kind) => query.has(`fby_${kind}`)).map((kind) => ({ kind, names: query.getAll(`fby_${kind}`) }));
}

export function withChoice(query: URLSearchParams, kind: Kind, names: string[]) {
  const next = new URLSearchParams(query);
  next.delete(`fby_${kind}`);
  for (const name of names) next.append(`fby_${kind}`, name);
  return next;
}

export function listed(names: string[]) {
  const shallows = names.filter(isShallow);
  const rest = names.filter((name) => !isShallow(name));
  return [...shallows.filter((name) => name === SHALLOW), ...rest.flatMap((name) => [name, ...shallows.filter((shallow) => shallow === join(name, SHALLOW))])];
}

export function labelled(name: string, projection: string) {
  if (!isShallow(name)) return name;
  return name === SHALLOW ? `${projection} (shallow)` : `${name.slice(0, -SHALLOW.length - 1)} (shallow)`;
}

export function settled(names: string[]) {
  return names.filter((name) => !covered(name, names));
}

export function covered(name: string, names: string[]) {
  return names.some((other) => !isShallow(other) && name.startsWith(`${other}.`));
}

export function narrow(level: Level, choices: Choice[]): Level {
  const [choice, ...others] = choices;
  if (!choice || others.length) return level;
  return choice.kind === 'include' ? included(level, choice.names, '') : excluded(level, choice.names, '');
}

export function refuses(level: Level, choices: Choice[]) {
  return emptied(level, narrow(level, choices));
}

function emptied(declared: Level, narrowed: Level): boolean {
  const holds = ({ fields, levels }: Level) => fields.length > 0 || levels.length > 0;
  if (holds(declared) && !holds(narrowed)) return true;
  return narrowed.levels.some((child) => declared.levels.some((other) => other.name === child.name && emptied(other, child)));
}

export function hasNests(level: Level): boolean {
  return level.levels.some((child) => child.kind === 'nest' || hasNests(child));
}

function included(level: Level, names: string[], path: string, whole = false): Level {
  const every = whole || names.includes(join(path, SHALLOW));
  const kept = (child: string) => whole || names.some((name) => name === child || name.startsWith(`${child}.`));
  return {
    ...level,
    fields: level.fields.filter(({ name, key }) => every || key || names.includes(join(path, name))),
    levels: level.levels.filter(({ name = '' }) => kept(join(path, name))).map((child) => included(child, names, join(path, child.name ?? ''), whole || names.includes(join(path, child.name ?? '')))),
  };
}

function excluded(level: Level, names: string[], path: string): Level {
  return {
    ...level,
    fields: level.fields.filter(({ name }) => !names.includes(join(path, name))),
    levels: level.levels.filter(({ name = '' }) => !names.includes(join(path, name))).map((child) => excluded(child, names, join(path, child.name ?? ''))),
  };
}

function isShallow(name: string) {
  return name === SHALLOW || name.endsWith(`.${SHALLOW}`);
}

function join(path: string, name: string) {
  return path === '' ? name : `${path}.${name}`;
}
