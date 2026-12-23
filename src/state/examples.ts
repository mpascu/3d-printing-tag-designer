import type { DesignDocument } from '../model/document';
import type en from '../i18n/locales/en.json';
import examples from './examples.json';

export type ExampleId = keyof typeof en.designs.examples.names;

/**
 * Designs everyone finds in "My designs", to start from. They come with the
 * app and are not saved anywhere: opening one gives a design of the visitor's
 * own, which becomes a saved one when they save it. Their names are in the
 * language files. The one with the extruder leaves its artwork out, because
 * that shape always comes with the app.
 */
export const EXAMPLES = examples as unknown as { id: ExampleId; document: DesignDocument }[];
