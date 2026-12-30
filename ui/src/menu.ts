import { signal } from '@preact/signals';

const COLLAPSED = 'filby-ui:menu-collapsed';

const chosen = signal<boolean | undefined>(undefined);

export function isCollapsed() {
  return chosen.value ?? remembered();
}

export function collapseMenu(collapsed: boolean) {
  chosen.value = collapsed;
  try {
    if (collapsed) localStorage.setItem(COLLAPSED, 'true');
    else localStorage.removeItem(COLLAPSED);
  } catch {}
}

export function reset() {
  chosen.value = undefined;
}

function remembered() {
  try {
    return localStorage.getItem(COLLAPSED) !== null;
  } catch {
    return false;
  }
}
