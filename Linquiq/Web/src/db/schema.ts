// Collection Names
export const COLLECTIONS = {
  FILES: 'files',
  FILE_CONNECTIONS: 'file_connections', 
} as const;

// Document schema for stored file metadata
export interface FileDocument {
  _key?: string;
  _id?: string;
  _rev?: string;
  fileName: string;
  fileSize?: number;
  mimeType?: string;
  s3Key: string;
  userId?: string;
  createdAt: string;
}

// Edge schema for connecting files (hyper-linqs)
export interface FileConnectionEdge {
  _key?: string;
  _id?: string;
  _from: string; 
  _to: string;   
  bundleName?: string;
  createdAt: string;
}

// Add these aliases at the bottom of schema.ts to resolve component type errors from migration
export type Entry = FileDocument;
export type entryTable = FileDocument;

export type Link = FileConnectionEdge;
export type linkTable = FileConnectionEdge;