import * as pg from 'pg';
import { PoolClient } from 'pg';

type Handler<T> = (notification: T, context: HandlerContext) => void | Promise<void>;
declare class Filby {
    static readonly HOOK_MAX_ATTEMPTS_EXHAUSTED: "HOOK_MAX_ATTEMPTS_EXHAUSTED";
    static readonly NOTIFICATION_ERROR: "NOTIFICATION_ERROR";
    static readonly STALE_INSTANCE_REAPED: "STALE_INSTANCE_REAPED";
    static MIGRATION_LOCK_KEY: number;
    constructor(config: Config);
    get config(): Config;
    init(options?: {
        migrate?: boolean;
    }): Promise<void>;
    startNotifications(): Promise<void>;
    stopNotifications(): Promise<void>;
    subscribe(event: "NOTIFICATION_ERROR", handler: (event: NotificationError) => void): void;
    subscribe(event: "HOOK_MAX_ATTEMPTS_EXHAUSTED", handler: (event: MaxAttemptsExhausted) => void): void;
    subscribe(event: "STALE_INSTANCE_REAPED", handler: (event: StaleInstanceReaped) => void): void;
    subscribe<T = Notification>(event: string, handler: Handler<T>): void;
    unsubscribe(event: "NOTIFICATION_ERROR", handler?: (event: NotificationError) => void): void;
    unsubscribe(event: "HOOK_MAX_ATTEMPTS_EXHAUSTED", handler?: (event: MaxAttemptsExhausted) => void): void;
    unsubscribe(event: "STALE_INSTANCE_REAPED", handler?: (event: StaleInstanceReaped) => void): void;
    unsubscribe<T = Notification>(event: string, handler?: Handler<T>): void;
    unsubscribeAll(event?: string): void;
    stop(): Promise<void>;
    withTransaction<T>(callback: (client: PoolClient) => Promise<T>): Promise<T>;
    getProjections(): Promise<Projection[]>;
    getProjection(name: string, version: number): Promise<Projection | undefined>;
    getChangeLog(projection: Projection, { since }?: {
        since?: number;
    }): Promise<ChangeSet[]>;
    getCurrentChangeSet(projection: Projection): Promise<ChangeSet | undefined>;
    getChangeSetInForce(options?: {
        projection?: Projection;
        at?: Date | string;
    }): Promise<ChangeSet | undefined>;
    getChangeSet(changeSetId: number): Promise<ChangeSet | undefined>;
    getNotificationStatus(): Promise<NotificationStatus>;
    getAggregates<T>(changeSetId: number, entityName: string, entityVersion: number): Promise<T[]>;
    getDocuments<T>(projection: Projection, changeSetId: number, options?: DocumentOptions): Promise<Documents<T>>;
    fetchProjections(request: Request, options?: FetchOptions): Promise<Response>;
    fetchAdmin(request: Request, options?: FetchOptions): Promise<Response>;
    export(projection: Projection): Promise<Bundle>;
    #private;
}

declare function getTouchedEntities(filename: string, content: string): TouchedEntities;

declare function renderMigrationFile(directory: string, filename: string, options?: {
    csv?: {
        rowLimit?: number;
        byteLimit?: number;
    };
}): string;

type PoolConfig = pg.PoolConfig;
type Config = {
    database?: PoolConfig;
    localDateTypes?: "string" | "pg";
    version?: string;
    migrations?: (string | {
        path: string;
        url: string;
    })[];
    csv?: {
        rowLimit?: number;
        byteLimit?: number;
    };
    admin?: {
        entityPageMax?: number;
    };
    notifications?: {
        interval?: string;
        initialDelay?: string;
        maxAttempts?: number;
        maxRescheduleDelay?: string;
        handlerTimeout?: string;
        listen?: boolean;
    };
};
type HandlerContext = {
    signal: AbortSignal;
};
type Projection = {
    id: number;
    name: string;
    version: number;
    key: string;
};
type DocumentOptions = {
    parameters?: Record<string, unknown>;
    pageOffset?: number;
    pageSize?: number;
    include?: string[];
    exclude?: string[];
};
type FetchOptions = {
    basePath?: string;
    info?: {
        title: string;
        version: string;
        description?: string;
    };
};
type ChangeSet = {
    id: number;
    effective: Date;
    description: string;
    lastModified: Date;
    entityTag: string;
    reissuedFrom?: number;
};
type Hook = {
    name: string;
    event: string;
};
type Notification = {
    id: number;
    hook: Hook;
    projection: Omit<Projection, "id">;
    attempts: number;
};
type NotificationError = {
    error: Error;
    notification?: Notification;
};
type MaxAttemptsExhausted = {
    error: Error;
    notification: Notification;
};
type InstanceRecord = {
    id: string;
    version: string | null;
    started: Date;
    refreshed: Date;
};
type StaleInstanceReaped = {
    instance: InstanceRecord;
};
type NotificationStatus = {
    started: boolean;
    poller?: "idle" | "running" | "stopped";
    lastSuccessfulPollAt?: Date;
    failuresSinceLastSuccess: number;
    lastError?: {
        at: Date;
        message: string;
    };
    pending: number;
    claimed: number;
    overdue: number;
    exhausted: number;
};
type BundleChangeSet = {
    id: number;
    effective: string;
    description: string;
    lastModified: string;
    entityTag: string;
    reissuedFrom?: number;
};
type Bundle = {
    format: 1;
    filby: string;
    name: string;
    version: number;
    description: string | null;
    schema: Record<string, unknown>;
    changeSets: BundleChangeSet[];
    documents: Record<string, Record<string, unknown>[]>;
};
type TouchedEntity = {
    name: string;
    version: number;
};
type ChangeSetTouch = {
    operation: "ADD_CHANGE_SET";
    description: string;
    effective: Date;
    entities: TouchedEntity[];
};
type EntityTouch = {
    operation: "ALTER_ENTITY" | "DROP_ENTITY";
    entities: TouchedEntity[];
};
type KnownTouchedEntities = {
    known: true;
    operations: (ChangeSetTouch | EntityTouch)[];
};
type UnknownTouchedEntities = {
    known: false;
};
type TouchedEntities = KnownTouchedEntities | UnknownTouchedEntities;
type Documents<T> = {
    documents: T[];
    total: number;
};

export { Filby, getTouchedEntities, renderMigrationFile };
export type { Bundle, BundleChangeSet, ChangeSet, ChangeSetTouch, Config, DocumentOptions, Documents, EntityTouch, FetchOptions, HandlerContext, Hook, InstanceRecord, KnownTouchedEntities, MaxAttemptsExhausted, Notification, NotificationError, NotificationStatus, PoolConfig, Projection, StaleInstanceReaped, TouchedEntities, TouchedEntity, UnknownTouchedEntities };
