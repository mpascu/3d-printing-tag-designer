import { beforeEach, describe, expect, it } from 'vitest';
import { toDocument } from '../src/model/document';
import { specFromPreset } from '../src/model/presets';
import { isEdited, useStore } from '../src/state/store';

/** Whether opening something else would lose work decides whether the visitor is asked. */
describe('work that is nowhere else', () => {
  const edited = () => isEdited(useStore.getState());
  beforeEach(() => useStore.getState().reset());

  it('is not the design everybody starts with, one just opened, or a new tag', () => {
    expect(edited()).toBe(false);
    useStore.getState().loadDocument(toDocument(specFromPreset({}, { text: 'Hi' }), { plate: null, text: null }));
    expect(edited()).toBe(false);
    useStore.getState().startTag(specFromPreset({ thickness: 2 }), { preset: 'keychain' });
    expect(edited()).toBe(false);
    expect(useStore.getState().preset).toBe('keychain');
  });
  it('is any change to it, until it is saved or taken back', () => {
    const before = useStore.getState().spec.text.content;
    useStore.getState().setText({ content: 'Changed' });
    expect(edited()).toBe(true);
    useStore.getState().setText({ content: before });
    expect(edited()).toBe(false);
    useStore.getState().setColour('plate', '#123456');
    expect(edited()).toBe(true);
    useStore.getState().markSaved();
    expect(edited()).toBe(false);
  });
  it('is a batch list, which no design holds', () => {
    useStore.getState().setBatch({ enabled: true, raw: 'Salt, Pepper' });
    expect(edited()).toBe(true);
  });
  it('remembers what it began as', () => {
    const began = () => useStore.getState().startedFrom;
    expect(began()).toBe('first');
    useStore.getState().startTag(specFromPreset({}), { from: 'ai' });
    useStore.getState().setText({ content: 'Changed' });
    expect(began()).toBe('ai');
    useStore.getState().loadDocument(toDocument(specFromPreset({}), { plate: null, text: null }));
    expect(began()).toBe('file');
  });
  it('remembers the gallery design it started from until another is opened', () => {
    const document = toDocument(specFromPreset({}), { plate: null, text: null });
    useStore.getState().loadDocument(document, { origin: { id: '1', name: 'Star', author: 'Mia' } });
    expect(useStore.getState().origin?.name).toBe('Star');
    useStore.getState().loadDocument(document);
    expect(useStore.getState().origin).toBeNull();
  });
});
