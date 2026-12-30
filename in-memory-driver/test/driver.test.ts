import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ChangeListing, interfaceVersion, RefusalReason, SignInMethod, SignInStatus } from '@filby/driver-interface';
import { createFixture } from '../src/fixture.js';
import { createDriver } from '../src/index.js';
import { accepted, everything, quiet, refused, roles, signIn } from './support.js';

describe('Creating a driver', () => {
  it('warns once that it keeps everything in memory', () => {
    const warnings: string[] = [];
    createDriver(everything, {}, { warn: (message) => warnings.push(message) });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0] ?? '', /in-memory driver keeps every draft, change and release in memory/);
    assert.match(warnings[0] ?? '', /examples and tests/);
  });

  it('warns on the console when it is given nowhere else to warn', (context) => {
    const warn = context.mock.method(console, 'warn', () => {});
    createDriver(everything);
    createDriver(everything, {}, {});
    assert.equal(warn.mock.callCount(), 2);
    assert.match(String(warn.mock.calls[0]?.arguments[0]), /in-memory driver/);
  });

  it('warns once for a fixture, however often the fixture is reset', async () => {
    const warnings: string[] = [];
    const fixture = createFixture(everything, roles, { warn: (message) => warnings.push(message) });
    await fixture.reset();
    await fixture.reset();
    assert.equal(warnings.length, 1);
  });
});

describe('The driver', () => {
  it('states the version of the interface package it was built against', () => {
    assert.equal(createDriver(everything, {}, quiet).interfaceVersion, interfaceVersion);
  });

  it('signs in with a password and is named In-Memory Stub unless the configuration names it', async () => {
    assert.deepEqual(await createDriver(everything, {}, quiet).capabilities(), { name: 'In-Memory Stub', signIn: SignInMethod.PASSWORD, mergesOnApproval: false, createsDrafts: true });
    assert.deepEqual(await createDriver({ ...everything, name: 'Holiday Park' }, {}, quiet).capabilities(), { name: 'Holiday Park', signIn: SignInMethod.PASSWORD, mergesOnApproval: false, createsDrafts: true });
  });

  it('names the branch of a server after the server unless the configuration names it', async () => {
    const driver = createDriver({ ...everything, servers: [{ name: 'Staging', branch: 'main' }, { name: 'Production', upstream: 'Staging' }] }, {}, quiet);
    assert.deepEqual(accepted(await driver.branch({ server: 'Staging' })), { name: 'main' });
    assert.deepEqual(accepted(await driver.branch({ server: 'Production' })), { name: 'Production' });
    refused(await driver.branch({ server: 'Preview' }), RefusalReason.NOT_FOUND);
  });
});

describe('Signing in', () => {
  it('gives each sign-in a session of its own for the user the configuration lists', async () => {
    const driver = createDriver(everything, {}, quiet);
    const first = accepted(await driver.signIn({ method: SignInMethod.PASSWORD, userName: 'ada', password: 'ada-secret' }));
    const second = accepted(await driver.signIn({ method: SignInMethod.PASSWORD, userName: 'ada', password: 'ada-secret' }));
    if (first.status !== SignInStatus.SIGNED_IN || second.status !== SignInStatus.SIGNED_IN) assert.fail('Expected both to be signed in');
    assert.deepEqual(first.user, { id: 'ada', name: 'Ada Example' });
    assert.notEqual(first.session, second.session);
    await driver.signOut({ session: first.session });
    refused(await driver.whoAmI({ session: first.session }), RefusalReason.NOT_SIGNED_IN);
    assert.deepEqual(accepted(await driver.whoAmI({ session: second.session })), { id: 'ada', name: 'Ada Example' });
  });

  it('is refused for a user the configuration does not list, without saying which part was wrong', async () => {
    const driver = createDriver(everything, {}, quiet);
    const unknown = refused(await driver.signIn({ method: SignInMethod.PASSWORD, userName: 'dee', password: 'ada-secret' }), RefusalReason.CREDENTIALS_REJECTED);
    const wrong = refused(await driver.signIn({ method: SignInMethod.PASSWORD, userName: 'ada', password: 'ben-secret' }), RefusalReason.CREDENTIALS_REJECTED);
    assert.equal(unknown.message, wrong.message);
    refused(await driver.signIn({ method: SignInMethod.PASSWORD, userName: 'constructor', password: '' }), RefusalReason.CREDENTIALS_REJECTED);
  });

  it('is refused by any other method', async () => {
    const driver = createDriver(everything, {}, quiet);
    refused(await driver.signIn({ method: SignInMethod.DEVICE }), RefusalReason.OTHER);
    refused(await driver.signIn({ method: SignInMethod.REDIRECT, returnTo: 'https://filby.example.com/signed-in' }), RefusalReason.OTHER);
    refused(await driver.continueSignIn({ attempt: 'an attempt the driver never started' }), RefusalReason.NOT_FOUND);
  });
});

describe('A fixture', () => {
  it('is left with no drafts, changes, releases or sessions when it is reset', async () => {
    const fixture = createFixture(everything, roles, quiet);
    const session = await fixture.signIn('one');
    await fixture.draftArrives({ author: 'one', title: 'A draft', comment: '', migrations: [], changeTypes: ['CODE'], packageVersion: '1.0.0' });
    const change = await fixture.changeArrives({ author: 'two', title: 'A change', comment: '', migrations: [], changeTypes: ['CODE'], packageVersion: '1.0.0' });
    accepted(await fixture.driver.proposeRelease({ session, server: 'Production', upTo: change }));
    await fixture.reset();
    refused(await fixture.driver.whoAmI({ session }), RefusalReason.NOT_SIGNED_IN);
    const again = await signIn(fixture.driver, 'ada');
    const page = { number: 1, size: 10 };
    assert.equal(accepted(await fixture.driver.listDrafts({ session: again, server: 'Staging', page })).items.length, 0);
    assert.equal(accepted(await fixture.driver.listChanges({ session: again, server: 'Staging', listing: ChangeListing.PRESENT, page })).items.length, 0);
    assert.equal(accepted(await fixture.driver.listReleases({ session: again, server: 'Production', page })).items.length, 0);
    assert.deepEqual(fixture.password?.('two'), { userName: 'ben', password: 'ben-secret' });
    assert.deepEqual(fixture.servers, { first: 'Staging', second: 'Production' });
  });
});
