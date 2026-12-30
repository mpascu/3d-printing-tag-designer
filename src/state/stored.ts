/**
 * Everything the app keeps in the browser's storage, as the privacy page
 * lists it. The keys are written out here, not read from the code that uses
 * them, because some of that code is only loaded in connected builds; a test
 * reads the source and fails when a key is used that is not listed.
 */
export interface StoredItem {
  /** The name it is stored under. */
  key: string;
  /** Which sentence of the privacy page says what it is. */
  what: 'design' | 'language' | 'tour' | 'artworks' | 'library' | 'session' | 'ticket' | 'return';
  /** Only kept by a build with a backend. */
  connected?: true;
}

export const STORED: StoredItem[] = [
  { key: 'tag-generator:v1', what: 'design' },
  { key: 'tag-generator:lang', what: 'language' },
  { key: 'tag-generator:tour:v1', what: 'tour' },
  { key: 'tag-generator:artworks:v1', what: 'artworks' },
  { key: 'tag-generator:library:v1', what: 'library', connected: true },
  // The sign-in service names it after the project it belongs to.
  { key: 'sb-…-auth-token', what: 'session', connected: true },
  { key: 'tag-generator:claim-ticket:v1', what: 'ticket', connected: true },
  // Kept for the length of a trip to the sign-in service and back.
  { key: 'tag-generator:return:v1', what: 'return', connected: true },
];
