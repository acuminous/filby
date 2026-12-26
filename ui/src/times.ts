import { signal } from '@preact/signals';

export type TimeFormat = 'relative' | 'precise';

export const timeFormat = signal<TimeFormat>('relative');

export function flipTimeFormat() {
  timeFormat.value = timeFormat.value === 'relative' ? 'precise' : 'relative';
}
