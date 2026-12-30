import type { DesignDocument } from '../model/document';
import examples from './examples.json';

/**
 * The designs the gallery starts with. The server keeps its own copies, made
 * from this file; it is here because the tests hold the editor to being able
 * to open and build every one. The one with the extruder leaves its artwork
 * out, because that shape always comes with the app.
 */
export const EXAMPLES = examples as unknown as { id: string; document: DesignDocument }[];
