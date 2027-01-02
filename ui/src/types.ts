export type TourStep = { path: string; target?: string; title: string; text: string; server?: string; signIn?: string };

export type Tour = { steps: TourStep[] };

export type ReleaseTimings = { refreshInterval: number; retryInterval: number; retryTimeout: number; pageSize: number };

export type WorkbookSettings = { timezone: string; lockTimezone: boolean; rowLimit: number; textTypes?: string[]; keepAlive?: number };

export type HookTimings = { refreshInterval: number };

export type Server = { id: string; name: string; space: string; environment: string; apiUrl?: string; tour?: Tour; driver?: string; upstream?: string; hooks?: HookTimings; releases?: ReleaseTimings; workbook?: WorkbookSettings };

export type Reference = { name: string; version: number };

export type ProjectionSummary = Reference & { description: string | null; root: Reference | null };

export type EntitySummary = Reference & { description: string | null };

export type EntityField = { name: string; declaredName?: string; type: string; json?: 'string' | 'number' | null; key: boolean; nullable: boolean; since: number | null };

export type EntityReference = { entity: Reference; on: { field: string; key: string }[] };

export type EntityDeclaration = EntitySummary & { fields: EntityField[]; checks: { name: string; expression: string }[]; references?: EntityReference[]; referencedBy?: EntityReference[]; projections: Reference[] };

export type EnumDeclaration = { name: string; declaredName?: string; values: { value: string; since: number | null }[] };

export type HookDeclaration = { name: string; description: string | null; event: string; projection: Reference | null };

export type PendingNotification = { status: 'PENDING' | 'CLAIMED'; scheduledFor: string; attempts: number; lastAttempted: string | null; exhausted: boolean };

export type HookDelivery = { projection: Reference; lastDelivered: string | null; pending: PendingNotification[] };

export type HookStatus = { name: string; event: string; projection: Reference | null; subscribers: number; maxAttempts: number; deliveries: HookDelivery[] };

export type Polling = { started: boolean; lastSuccessfulPollAt: string | null; failuresSinceLastSuccess: number; lastError: { at: string; message: string } | null };

export type Status = { hooks: HookStatus[]; polling: Polling; readAt: number };

export type ChangeSet = { id: number; effective: string; description: string; lastModified: string; entityTag: string; reissuedFrom?: number };

export type Migration = { name: string; url: string | null };

export type ProjectionChangeSet = ChangeSet & { migration: Migration | null };

export type EntityChangeSet = ProjectionChangeSet & { set: number; deleted: number };

export type ProjectionField = { field: string; as: string; since: number | null };

export type ProjectionOrder = { field: string; direction: 'ASC' | 'DESC'; nulls: 'FIRST' | 'LAST' | null };

export type ProjectionParameter = { name: string; field: string; match: string; property: string[] | null; since: number | null };

export type ProjectionPaging = { pageSize: number; pageMax: number };

export type ProjectionJoin = { field: string; parentField: string };

export type ProjectionNest = { name: string; lookup: boolean; entity: Reference; on: ProjectionJoin[]; fields: ProjectionField[] | null; order: ProjectionOrder[]; nests: ProjectionNest[]; since: number | null };

export type ProjectionColumn = { name: string; type: string };

export type ProjectionDeclaration = ProjectionSummary & { dependencies: Reference[]; fields: ProjectionField[] | null; order: ProjectionOrder[]; parameters: ProjectionParameter[]; paging: ProjectionPaging | null; nests: ProjectionNest[]; query: string | null; columns: ProjectionColumn[] | null };

export type Document = Record<string, unknown>;

export type DeltaEntry = { action: 'SET' | 'DELETE'; record: Document; previous: Document | null };

export type Page = { body: string; total: number; prev: boolean; next: boolean };
