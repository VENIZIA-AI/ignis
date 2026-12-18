import type { CollectionSchema } from 'typesense/lib/Typesense/Collection';
import type { CollectionCreateSchema } from 'typesense/lib/Typesense/Collections';

import type { TImportResponse } from './search.ts';

/** One Typesense server node; `protocol` falls back to `http` when omitted. */
export interface ITypesenseNode {
  host: string;
  port: number;
  protocol?: string;
}

// Narrow structural view of the client surface this connector needs - both the real Client and the in-test fake satisfy it without `as any`.
interface ITypesenseDocumentsAPI {
  create(document: unknown, options?: unknown): Promise<unknown>;
  upsert(document: unknown, options?: unknown): Promise<unknown>;
  update(document: unknown, options: unknown): Promise<unknown>;
  delete(query?: unknown): Promise<unknown>;
  import(documents: unknown[], options?: unknown): Promise<TImportResponse[]>;
  search(searchParameters: unknown, options?: unknown): Promise<unknown>;
  export(options?: unknown): Promise<string>;
  /** The export as a stream of NDJSON text: a Node `Readable` (`typesense-js`), which is async-iterable. */
  exportStream(options?: unknown): Promise<AsyncIterable<string | Uint8Array>>;
}

interface ITypesenseDocumentAPI {
  retrieve(): Promise<unknown>;
  update(partialDocument: unknown, options?: unknown): Promise<unknown>;
  delete(options?: unknown): Promise<unknown>;
}

interface ITypesenseSynonymSetAPI {
  upsert(params: unknown): Promise<unknown>;
  retrieve(): Promise<unknown>;
  delete(): Promise<unknown>;
}

interface ITypesenseSynonymSetsAPI {
  retrieve(): Promise<unknown>;
}

interface ITypesenseCollectionAPI {
  documents(): ITypesenseDocumentsAPI;
  documents(documentId: string): ITypesenseDocumentAPI;
  retrieve(): Promise<CollectionSchema>;
  update(schema: unknown): Promise<unknown>;
  delete(options?: unknown): Promise<unknown>;
  exists(): Promise<boolean>;
}

interface ITypesenseCollectionsAPI {
  create(schema: CollectionCreateSchema): Promise<CollectionSchema>;
  retrieve(options?: unknown): Promise<CollectionSchema[]>;
}

interface ITypesenseAliasAPI {
  retrieve(): Promise<unknown>;
}

interface ITypesenseAliasesAPI {
  upsert(name: string, mapping: unknown): Promise<unknown>;
}

/** Narrow structural view of the Typesense client the connector needs, so a test fake can stand in for the real `Client`. */
export interface ITypesenseClientLike {
  collections(): ITypesenseCollectionsAPI;
  collections(collectionName: string): ITypesenseCollectionAPI;
  aliases(): ITypesenseAliasesAPI;
  aliases(aliasName: string): ITypesenseAliasAPI;
  synonymSets(): ITypesenseSynonymSetsAPI;
  synonymSets(synonymSetName: string): ITypesenseSynonymSetAPI;
  health: { retrieve(): Promise<unknown> };
  multiSearch: {
    perform(searchRequests: unknown, commonParams?: unknown, options?: unknown): Promise<unknown>;
  };
}
