import { throws, doesNotThrow } from 'node:assert';
import { describe, it } from 'node:test';

import { Filby } from '../index.js';

describe('Config', () => {

  it('should accept a valid config', () => {
    doesNotThrow(() => new Filby({
      database: { user: 'fby_test', password: 'fby_test' },
      migrations: ['test/migrations', 'test/data'],
      notifications: { interval: '1m', initialDelay: '1s', maxAttempts: 10, maxRescheduleDelay: '1h', handlerTimeout: '30s', listen: true },
    }));
  });

  it('should accept an empty config', () => {
    doesNotThrow(() => new Filby({}));
  });

  it('should reject unknown notifications keys', () => {
    throws(() => new Filby({ notifications: { intialDelay: '1s' } }), { message: "Invalid config: /notifications must NOT have additional property 'intialDelay'" });
  });

  it('should reject unknown top level keys', () => {
    throws(() => new Filby({ notification: {} }), { message: "Invalid config: / must NOT have additional property 'notification'" });
  });

  it('should accept a migrations directory with the address its files can be read at', () => {
    doesNotThrow(() => new Filby({ migrations: ['test/migrations', { path: 'test/data', url: 'https://github.com/acme/refdata/blob/4f2a9c1/data' }, { path: 'test/local', url: 'http://localhost:8080/migrations/' }] }));
  });

  it('should reject migrations that are neither a path nor a path with an address', () => {
    throws(() => new Filby({ migrations: [42] }), { message: 'Invalid config: /migrations/0 must be string or object' });
    throws(() => new Filby({ migrations: [{ url: 'https://github.com/acme/refdata/blob/main/migrations' }] }), { message: "Invalid config: /migrations/0 must have required property 'path'" });
    throws(() => new Filby({ migrations: ['migrations', { path: 'data' }] }), { message: "Invalid config: /migrations/1 must have required property 'url'" });
    throws(() => new Filby({ migrations: [{ path: 42, url: 'https://github.com/acme/refdata/blob/main/migrations' }] }), { message: 'Invalid config: /migrations/0/path must be string' });
    throws(() => new Filby({ migrations: [{ path: 'migrations', url: 'https://github.com/acme/refdata/blob/main/migrations', permissions: ['ALL'] }] }), { message: "Invalid config: /migrations/0 must NOT have additional property 'permissions'" });
  });

  it('should reject a migrations directory given with permissions', () => {
    throws(() => new Filby({ migrations: [{ path: 'migrations', permissions: ['ALL'] }] }), { message: "Invalid config: /migrations/0 must have required property 'url'\nInvalid config: /migrations/0 must NOT have additional property 'permissions'" });
  });

  for (const url of ['ftp://example.com/migrations', 'file:///srv/refdata/migrations', 'javascript:alert(1)', 'github.com/acme/refdata/blob/main/migrations', '/migrations', 'http://', '']) {
    it(`should reject a migrations address of '${url}'`, () => {
      throws(() => new Filby({ migrations: [{ path: 'migrations', url }] }), { message: 'Invalid config: /migrations/0/url must be an http:// or https:// address' });
    });
  }

  it('should reject a migrations address that is not a string', () => {
    throws(() => new Filby({ migrations: [{ path: 'migrations', url: 42 }] }), { message: 'Invalid config: /migrations/0/url must be string' });
  });

  it('should report a bad migrations address with the other schema problems', () => {
    throws(() => new Filby({ migrations: ['migrations', { path: 'data', url: 'data' }], notification: {} }), { message: "Invalid config: / must NOT have additional property 'notification'\nInvalid config: /migrations/1/url must be an http:// or https:// address" });
  });

  it('should allow any database keys', () => {
    doesNotThrow(() => new Filby({ database: { connectionString: 'postgres://localhost/fby_test', max: 5 } }));
  });

  for (const key of ['interval', 'initialDelay', 'maxRescheduleDelay', 'handlerTimeout']) {
    it(`should reject an unparseable ${key}`, () => {
      throws(() => new Filby({ notifications: { [key]: 'soon' } }), { message: `Invalid config: /notifications/${key} must be a duration such as '30s'` });
    });
  }

  for (const duration of ['5s', '1m', '1h']) {
    it(`should accept a duration of ${duration}`, () => {
      doesNotThrow(() => new Filby({ notifications: { interval: duration, initialDelay: duration, maxRescheduleDelay: duration, handlerTimeout: duration } }));
    });
  }

  for (const key of ['initialDelay', 'maxRescheduleDelay']) {
    it(`should accept a zero ${key}`, () => {
      doesNotThrow(() => new Filby({ notifications: { [key]: '0ms' } }));
    });
  }

  for (const key of ['interval', 'handlerTimeout']) {
    it(`should reject a zero ${key}`, () => {
      throws(() => new Filby({ notifications: { [key]: '0s' } }), { message: `Invalid config: /notifications/${key} must be greater than zero` });
    });
  }

  it('should report zero and unparseable durations together', () => {
    throws(() => new Filby({ notifications: { interval: '0ms', initialDelay: 'soon', handlerTimeout: '0s' } }), { message: "Invalid config: /notifications/interval must be greater than zero\nInvalid config: /notifications/initialDelay must be a duration such as '30s'\nInvalid config: /notifications/handlerTimeout must be greater than zero" });
  });

  it('should reject a negative duration', () => {
    throws(() => new Filby({ notifications: { handlerTimeout: '-5s' } }), { message: "Invalid config: /notifications/handlerTimeout must be a duration such as '30s'" });
  });

  it('should report every unparseable duration', () => {
    throws(() => new Filby({ notifications: { handlerTimeout: '', interval: '5 bananas' } }), { message: "Invalid config: /notifications/interval must be a duration such as '30s'\nInvalid config: /notifications/handlerTimeout must be a duration such as '30s'" });
  });

  it('should reject durations that are not strings', () => {
    throws(() => new Filby({ notifications: { handlerTimeout: 30000 } }), { message: 'Invalid config: /notifications/handlerTimeout must be string' });
  });

  it('should reject a listen flag that is not a boolean', () => {
    throws(() => new Filby({ notifications: { listen: 'yes' } }), { message: 'Invalid config: /notifications/listen must be boolean' });
  });

  it('should accept a page cap for the entity data routes', () => {
    doesNotThrow(() => new Filby({ admin: { entityPageMax: 1 } }));
    doesNotThrow(() => new Filby({ admin: { entityPageMax: 50000 } }));
    doesNotThrow(() => new Filby({ admin: {} }));
  });

  it('should reject a page cap for the entity data routes that is not a positive integer', () => {
    throws(() => new Filby({ admin: { entityPageMax: 0 } }), { message: 'Invalid config: /admin/entityPageMax must be >= 1' });
    throws(() => new Filby({ admin: { entityPageMax: 1.5 } }), { message: 'Invalid config: /admin/entityPageMax must be integer' });
    throws(() => new Filby({ admin: { entityPageMax: '1000' } }), { message: 'Invalid config: /admin/entityPageMax must be integer' });
  });

  it('should reject unknown admin keys', () => {
    throws(() => new Filby({ admin: { pageMax: 1000 } }), { message: "Invalid config: /admin must NOT have additional property 'pageMax'" });
  });

  it('should reject maxAttempts below 1', () => {
    throws(() => new Filby({ notifications: { maxAttempts: 0 } }), { message: 'Invalid config: /notifications/maxAttempts must be >= 1' });
    throws(() => new Filby({ notifications: { maxAttempts: -1 } }), { message: 'Invalid config: /notifications/maxAttempts must be >= 1' });
  });

  it('should accept a maxAttempts of 1', () => {
    doesNotThrow(() => new Filby({ notifications: { maxAttempts: 1 } }));
  });
});
