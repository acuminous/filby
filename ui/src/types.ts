export type Server = { id: string; name: string; migrationsUrl?: string };

export type Reference = { name: string; version: number };

export type ProjectionSummary = Reference & { description: string | null; root: Reference | null };

export type EntitySummary = Reference & { description: string | null };

export type EntityField = { name: string; type: string; key: boolean; nullable: boolean; since: number | null };

export type EntityDeclaration = EntitySummary & { fields: EntityField[]; checks: { name: string; expression: string }[]; projections: Reference[] };

export type EnumDeclaration = { name: string; declaredName?: string; values: { value: string; since: number | null }[] };

export type HookDeclaration = { name: string; description: string | null; event: string; projection: Reference | null };

export type PendingNotification = { status: 'PENDING' | 'CLAIMED'; scheduledFor: string; attempts: number; lastAttempted: string | null; exhausted: boolean };

export type HookDelivery = { projection: Reference; lastDelivered: string | null; pending: PendingNotification[] };

export type HookStatus = { name: string; event: string; projection: Reference | null; subscribers: number; deliveries: HookDelivery[] };

export type ChangeSet = { id: number; effective: string; description: string; lastModified: string; entityTag: string; reissuedFrom?: number };

export type ProjectionChangeSet = ChangeSet & { migration: string | null };

export type ProjectionField = { field: string; as: string; since: number | null };

export type ProjectionOrder = { field: string; direction: 'ASC' | 'DESC'; nulls: 'FIRST' | 'LAST' | null };

export type ProjectionParameter = { name: string; field: string; match: string; property: string[] | null; since: number | null };

export type ProjectionPaging = { pageSize: number; pageMax: number };

export type ProjectionJoin = { field: string; parentField: string };

export type ProjectionNest = { name: string; lookup: boolean; entity: Reference; on: ProjectionJoin[]; fields: ProjectionField[] | null; order: ProjectionOrder[]; nests: ProjectionNest[]; since: number | null };

export type ProjectionDeclaration = ProjectionSummary & { dependencies: Reference[]; fields: ProjectionField[] | null; order: ProjectionOrder[]; parameters: ProjectionParameter[]; paging: ProjectionPaging | null; nests: ProjectionNest[] };

export type Schema = {
  type?: string | string[];
  format?: string;
  enum?: string[];
  items?: Schema;
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean;
  anyOf?: Schema[];
  minimum?: number;
  maximum?: number;
  default?: number;
};

export type Parameter = { name: string; in: string; schema: Schema; required?: boolean; style?: string; explode?: boolean };

export type Operation = {
  operationId: string;
  summary: string;
  description?: string;
  parameters?: Parameter[];
  responses: Record<string, { description: string; content?: Record<string, { schema: Schema }> }>;
};

export type OpenApi = { openapi: string; paths: Record<string, { get: Operation }> };

export type Document = Record<string, unknown>;

export type Page = { documents: Document[]; total: number; next?: string; prev?: string };
