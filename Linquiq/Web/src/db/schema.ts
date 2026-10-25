export const COLLECTIONS = {
  ENTRIES: "entries",
  LINKS: "links",
} as const;

export interface EntryRow {
  _key?: string;
  _id?: string;
  _rev?: string;
  id: string;
  owner_id: string;
  creator_id: string;
  name: string;
  type: string;
  file_id: string | null;
  creator_email: string;
  description?: string | null;
  created_at?: string;
  createdAt?: string; // For compatibility with older code that uses camelCase (I think the UI?)
}

export interface EntryInsert {
  _key?: string;
  id?: string;
  owner_id: string;
  creator_id: string;
  name: string;
  type: string;
  file_id?: string | null;
  creator_email: string;
  description?: string | null;
  created_at?: string;
}

export interface LinkRow {
  _key?: string;
  _id?: string;
  _rev?: string;
  _from: string; // "entries/<from_id>"
  _to: string;   // "entries/<to_id>"
  from_id: string;
  to_id: string;
}

export interface LinkInsert {
  _key?: string;
  _from?: string;
  _to?: string;
  from_id: string;
  to_id: string;
}

// Preserves compatibility with `typeof entryTable.$inferSelect` across components
export const entryTable = {
  $inferSelect: {} as EntryRow,
  $inferInsert: {} as EntryInsert,
};

export const linkTable = {
  $inferSelect: {} as LinkRow,
  $inferInsert: {} as LinkInsert,
};

export type entryTable = typeof entryTable;
export type linkTable = typeof linkTable;