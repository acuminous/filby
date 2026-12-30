import type { Reference } from '../../types';
import type { Column } from '../values';
import { NARROWEST } from './columns';

export const ZOOMS = [50, 75, 100, 125, 150, 200];

export type View = { zoom: number; freeze: boolean; widths: Record<string, number>; hidden: string[] };

const PREFIX = 'filby-ui-workbook-view:';

export const PLAIN: View = { zoom: 100, freeze: true, widths: {}, hidden: [] };

export function keyFor({ name, version }: Reference) {
  return `${PREFIX}${name}@${version}`;
}

export function zoomFrom(zoom: number, direction: 1 | -1) {
  return ZOOMS[ZOOMS.indexOf(zoom) + direction] ?? zoom;
}

function held(entity: Reference): Partial<Record<keyof View, unknown>> {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(keyFor(entity)) ?? 'null');
    return found !== null && typeof found === 'object' ? found : {};
  } catch {
    return {};
  }
}

export function readView(entity: Reference | undefined, columns: readonly Column[]): View {
  if (!entity) return PLAIN;
  const { zoom, freeze, widths, hidden } = held(entity);
  const named = widths !== null && typeof widths === 'object' ? (widths as Record<string, unknown>) : {};
  const unseen = Array.isArray(hidden) ? hidden : [];
  return {
    zoom: typeof zoom === 'number' && ZOOMS.includes(zoom) ? zoom : PLAIN.zoom,
    freeze: freeze !== false,
    widths: Object.fromEntries(columns.flatMap(({ name }) => (typeof named[name] === 'number' && named[name] >= NARROWEST ? [[name, named[name]]] : []))),
    hidden: columns.filter(({ name, key }) => !key && unseen.includes(name)).map(({ name }) => name),
  };
}

export function writeView(entity: Reference | undefined, view: View) {
  if (!entity) return;
  try {
    localStorage.setItem(keyFor(entity), JSON.stringify(view));
  } catch {}
}
