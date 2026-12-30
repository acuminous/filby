import { PoolClient } from 'pg';
import { Bundle, BundleChangeSet, ChangeSet, Config, DocumentOptions, Documents, FetchOptions, Filby, HandlerContext, Hook, InstanceRecord, MaxAttemptsExhausted, Notification, NotificationError, NotificationStatus, StaleInstanceReaped, PoolConfig, Projection, ChangeSetTouch, EntityTouch, TouchedEntities, TouchedEntity, getTouchedEntities } from '../../index.js';

const database: PoolConfig = { host: 'localhost', port: 5432 };

const config: Config = {
  database,
  localDateTypes: 'string',
  migrations: ['migrations', { path: 'data', url: 'https://github.com/acme/refdata/blob/main/data' }],
  notifications: {
    interval: '1m',
    initialDelay: '10s',
    maxAttempts: 10,
    maxRescheduleDelay: '1h',
    handlerTimeout: '30s',
    listen: true,
  },
};

type Park = { code: string; name: string };

async function usage(): Promise<void> {
  const filby = new Filby(config);
  const sameConfig: Config = filby.config;
  const events: string[] = [Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED, Filby.NOTIFICATION_ERROR];
  const exhaustedEvent: 'HOOK_MAX_ATTEMPTS_EXHAUSTED' = Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED;
  const errorEvent: 'NOTIFICATION_ERROR' = Filby.NOTIFICATION_ERROR;
  const lockKey: number = Filby.MIGRATION_LOCK_KEY;

  await filby.init();
  await filby.init({ migrate: false });
  await filby.startNotifications();
  await filby.stopNotifications();
  const status: NotificationStatus = await filby.getNotificationStatus();

  const handler = (notification: Notification, { signal }: HandlerContext) => {
    const hook: Hook = notification.hook;
    signal.throwIfAborted();
  };
  const onError = async ({ error, notification }: NotificationError) => {};
  filby.subscribe('park-change', handler);
  filby.subscribe(Filby.NOTIFICATION_ERROR, onError);
  filby.unsubscribe('park-change', handler);
  filby.unsubscribe(Filby.NOTIFICATION_ERROR);
  filby.unsubscribe(Filby.NOTIFICATION_ERROR, onError);

  filby.subscribe('park-change', async (notification, { signal }) => {
    const defaulted: Notification = notification;
    signal.throwIfAborted();
  });
  filby.subscribe(Filby.NOTIFICATION_ERROR, ({ error, notification }) => {
    const payload: NotificationError = { error, notification };
    // @ts-expect-error
    const missing: Notification = notification;
  });
  filby.subscribe(Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED, ({ error, notification }) => {
    const present: Notification = notification;
    const failure: Error = error;
  });
  const onExhausted = ({ notification }: MaxAttemptsExhausted) => {};
  filby.subscribe(Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED, onExhausted);
  filby.unsubscribe(Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED, onExhausted);
  filby.subscribe<NotificationError & { notification: Notification }>(Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED, ({ notification }) => {});
  const reapedEvent: 'STALE_INSTANCE_REAPED' = Filby.STALE_INSTANCE_REAPED;
  filby.subscribe(Filby.STALE_INSTANCE_REAPED, ({ instance }) => {
    const reaped: InstanceRecord = instance;
    const version: string | null = instance.version;
    const refreshed: Date = instance.refreshed;
  });
  const onReaped = ({ instance }: StaleInstanceReaped) => {};
  filby.subscribe(Filby.STALE_INSTANCE_REAPED, onReaped);
  filby.unsubscribe(Filby.STALE_INSTANCE_REAPED, onReaped);
  filby.unsubscribeAll('park-change');
  filby.unsubscribeAll();

  const count: number = await filby.withTransaction(async (client: PoolClient) => (await client.query('SELECT 1')).rowCount ?? 0);

  const projections: Projection[] = await filby.getProjections();
  const projection: Projection | undefined = await filby.getProjection('Parks', 1);
  if (!projection) return;
  const changeLog: ChangeSet[] = await filby.getChangeLog(projection);
  const since: ChangeSet[] = await filby.getChangeLog(projection, { since: 1 });
  const current: ChangeSet | undefined = await filby.getCurrentChangeSet(projection);
  const inForce: ChangeSet | undefined = await filby.getChangeSetInForce({ projection, at: new Date() });
  const inForceAcrossProjections: ChangeSet | undefined = await filby.getChangeSetInForce({ at: '2026-01-01T00:00:00Z' });
  const inForceNow: ChangeSet | undefined = await filby.getChangeSetInForce();
  const changeSet: ChangeSet | undefined = await filby.getChangeSet(1);
  const aggregates: Park[] = await filby.getAggregates<Park>(1, 'Park', 1);
  const options: DocumentOptions = { parameters: { code: 'DC' }, pageOffset: 0, pageSize: 10 };
  const { documents, total }: Documents<Park> = await filby.getDocuments<Park>(projection, 1, options);
  const bundle: Bundle = await filby.export(projection);
  const bundled: BundleChangeSet[] = bundle.changeSets;
  const effective: string = bundled[0].effective;
  const bundledDocuments: Record<string, unknown>[] | undefined = bundle.documents[bundled[0].id];

  const fetchOptions: FetchOptions = { basePath: '/api', info: { title: 'Parks', version: '1.0.0', description: 'Holiday parks' } };
  const response: Response = await filby.fetchProjections(new Request('http://localhost/api/projections'), fetchOptions);
  const admin: Response = await filby.fetchAdmin(new Request('http://localhost/admin/projections'), fetchOptions);

  await filby.stop();

  const touched: TouchedEntities = getTouchedEntities('001.rates.yaml', '- operation: DROP_ENTITY');
  if (!touched.known) return;
  for (const touch of touched.operations) {
    const entities: TouchedEntity[] = touch.entities;
    const { name, version }: { name: string; version: number } = entities[0];
    if (touch.operation === 'ADD_CHANGE_SET') {
      const changeSetTouch: ChangeSetTouch = touch;
      const instant: Date = changeSetTouch.effective;
      const touchDescription: string = changeSetTouch.description;
    } else {
      const entityTouch: EntityTouch = touch;
      const operation: 'ALTER_ENTITY' | 'DROP_ENTITY' = entityTouch.operation;
    }
  }
}
