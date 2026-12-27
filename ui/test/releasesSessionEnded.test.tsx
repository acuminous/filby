import { fireEvent, screen, waitFor } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { userOf } from '../src/session';
import { type Setup, applied, change, open, table } from './pipeline';

const DRIVER = 'filby-in-memory-driver';
const SIGN_OUT = `/drivers/${DRIVER}/sign-out`;
const AVAILABLE: Setup = { changes: [change(17, '2026-12-08T16:40:00.000Z')], applied: { development: applied(17), staging: [] }, user: 'ada' };

async function endSession() {
  await fetch(SIGN_OUT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
}

function refresh() {
  fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
}

describe('a session that ends while the Releases page is open', () => {
  it('asks the user to sign in at the next refresh, where nothing can be read without a user', async () => {
    await open({ ...AVAILABLE, nobody: {} });
    await table();
    expect(document.querySelector('.signed-out')).toBeNull();
    await endSession();
    refresh();
    await waitFor(() => expect(document.querySelector('.signed-out')).not.toBeNull());
    expect(document.querySelector('table.releases')).toBeNull();
  });

  it('shows the user as signed out at the next refresh, where changes can still be read without a user', async () => {
    await open(AVAILABLE);
    await table();
    expect(userOf(DRIVER)).toMatchObject({ id: 'ada' });
    await endSession();
    refresh();
    await waitFor(() => expect(userOf(DRIVER)).toBeNull());
    await table();
  });
});
