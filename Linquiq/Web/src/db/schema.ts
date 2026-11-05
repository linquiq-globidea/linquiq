export const COLLECTIONS = {
  ENTRIES: "entries",
  LINKS: "links",
} as const;

export type EdgeRelationship = 
  | "CONTAINS" 
  | "TRANSCRIPT_OF" 
  | "RELATED_TO";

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
  createdAt?: string;       
  embedding?: number[] | null; 
  tags?: string[];              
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
  createdAt?: string; 
  embedding?:  number[] | null;
  tags?: string[];
}

export interface LinkRow {
  _key?: string;
  _id?: string;
  _rev?: string;
  _from: string;      
  _to: string;        
  from_id: string;
  to_id: string;
  owner_id: string; 
  relationship?: EdgeRelationship;
}

export interface LinkInsert {
  _key?: string;
  _from?: string;
  _to?: string;
  from_id: string;
  to_id: string;
  owner_id: string; 
  relationship?: EdgeRelationship;
}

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