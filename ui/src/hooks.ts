import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { useLocation } from 'preact-iso';

import { ApiError } from './api/http';

export type Resource<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; error: ApiError };

// What was loaded for another key is not this key's resource, so the render between a change of key and the start of its load reads as loading.
export function useResource<T>(load: () => Promise<T>, key: string): Resource<T> {
  const state = useSignal<Resource<T>>({ status: 'loading' });
  const loaded = useRef(key);
  useEffect(() => {
    let current = true;
    loaded.current = key;
    state.value = { status: 'loading' };
    load().then(
      (data) => {
        if (current) state.value = { status: 'ready', data };
      },
      (err) => {
        if (current) state.value = { status: 'error', error: toApiError(err) };
      },
    );
    return () => {
      current = false;
    };
  }, [key]);
  const resource = state.value;
  return loaded.current === key ? resource : { status: 'loading' };
}

export function both<A, B>(first: Resource<A>, second: Resource<B>): Resource<[A, B]> {
  if (first.status === 'error') return first;
  if (second.status === 'error') return second;
  if (first.status === 'loading' || second.status === 'loading') return { status: 'loading' };
  return { status: 'ready', data: [first.data, second.data] };
}

export function useEscape(href: string | undefined) {
  const { route } = useLocation();
  useEffect(() => {
    if (!href) return;
    const listener = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return target.blur();
      route(href);
    };
    addEventListener('keydown', listener);
    return () => removeEventListener('keydown', listener);
  }, [href, route]);
}

// Escape closes the menu and goes no further, so that it does not also leave the page.
export function usePopover<T extends HTMLElement>() {
  const open = useSignal(false);
  const anchor = useRef<T>(null);
  useEffect(() => {
    if (!open.value) return;
    const press = (event: Event) => {
      if (!anchor.current?.contains(event.target as Node | null)) open.value = false;
    };
    const leave = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      open.value = false;
    };
    addEventListener('pointerdown', press);
    addEventListener('keydown', leave, true);
    return () => {
      removeEventListener('pointerdown', press);
      removeEventListener('keydown', leave, true);
    };
  }, [open.value]);
  return { open, anchor };
}

export function useQuery() {
  const { url } = useLocation();
  return new URLSearchParams(new URL(url, location.origin).search);
}

export function toApiError(err: unknown) {
  if (err instanceof ApiError) return err;
  return new ApiError(0, err instanceof Error ? err.message : String(err));
}
