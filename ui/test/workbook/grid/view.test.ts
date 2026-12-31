import { describe, expect, it } from 'vitest';

import { PLAIN, keyFor, readView, writeView, zoomFrom } from '../../../src/workbook/grid/view';
import { columnsOf } from '../../../src/workbook/values';
import { ENUMS, FIELDS } from '../fixtures';

const PARK = { name: 'Park', version: 1 };
const columns = columnsOf({ fields: FIELDS }, ENUMS);

describe('the view of a sheet kept in the browser', () => {
  it('starts at 100%, with keys frozen and no widths set', () => {
    expect(readView(PARK, columns)).toEqual({ zoom: 100, freeze: true, widths: {} });
  });

  it('is read back as it was written', () => {
    const view = { zoom: 150, freeze: false, widths: { Name: 240, Price: 90 } };
    writeView(PARK, view);
    expect(readView(PARK, columns)).toEqual(view);
  });

  it('is kept for each entity and version under a key of its own', () => {
    expect(keyFor(PARK)).toBe('filby-ui-workbook-view:Park@1');
    writeView(PARK, { ...PLAIN, zoom: 200 });
    expect(readView({ name: 'Park', version: 2 }, columns).zoom).toBe(100);
    expect(readView({ name: 'Caravan', version: 1 }, columns).zoom).toBe(100);
    expect(JSON.parse(localStorage.getItem('filby-ui-workbook-view:Park@1') ?? '{}').zoom).toBe(200);
  });

  it('is not kept for a sheet that does not say which entity it is', () => {
    writeView(undefined, { ...PLAIN, zoom: 200 });
    expect(localStorage.length).toBe(0);
    expect(readView(undefined, columns)).toEqual(PLAIN);
  });

  it('drops a zoom that is not one of the steps', () => {
    localStorage.setItem(keyFor(PARK), JSON.stringify({ zoom: 130 }));
    expect(readView(PARK, columns).zoom).toBe(100);
  });

  it('drops widths for fields the entity no longer has, and widths too narrow to use', () => {
    localStorage.setItem(keyFor(PARK), JSON.stringify({ widths: { Name: 240, Gone: 120, Price: 5, Open: 'wide' } }));
    expect(readView(PARK, columns)).toEqual({ zoom: 100, freeze: true, widths: { Name: 240 } });
  });

  it('leaves out the hidden columns that a view stored before they stopped being kept still names', () => {
    localStorage.setItem(keyFor(PARK), JSON.stringify({ zoom: 125, freeze: false, widths: { Name: 240 }, hidden: ['Grade', 'Name'] }));
    expect(readView(PARK, columns)).toEqual({ zoom: 125, freeze: false, widths: { Name: 240 } });
  });

  it('starts afresh from a stored value that cannot be read', () => {
    localStorage.setItem(keyFor(PARK), '{not json');
    expect(readView(PARK, columns)).toEqual(PLAIN);
    localStorage.setItem(keyFor(PARK), '[1, 2]');
    expect(readView(PARK, columns)).toEqual(PLAIN);
  });
});

describe('zoom', () => {
  it('goes in steps from 50% to 200%', () => {
    const steps = [50];
    while (zoomFrom(steps.at(-1) ?? 0, 1) !== steps.at(-1)) steps.push(zoomFrom(steps.at(-1) ?? 0, 1));
    expect(steps).toEqual([50, 75, 100, 125, 150, 200]);
  });

  it('stops at the smallest and largest steps', () => {
    expect(zoomFrom(50, -1)).toBe(50);
    expect(zoomFrom(200, 1)).toBe(200);
    expect(zoomFrom(125, -1)).toBe(100);
  });
});
