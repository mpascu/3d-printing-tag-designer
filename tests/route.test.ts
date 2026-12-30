import { afterEach, describe, expect, it, vi } from 'vitest';
import { pageAt } from '../src/state/route';

describe('which page an address shows', () => {
  it('is each page at its own address, in every language', () => {
    expect(pageAt('/', true, '/')).toBe('app');
    expect(pageAt('/gallery/', true, '/')).toBe('gallery');
    expect(pageAt('/de/ai-creator/', true, '/')).toBe('create');
    expect(pageAt('/pt-br/workshop', true, '/')).toBe('workshop');
    expect(pageAt('/nowhere/', true, '/')).toBe('app');
  });
  it('is always the Workshop in a build with no backend', () => {
    for (const path of ['/', '/de/', '/gallery/', '/ai-creator/']) expect(pageAt(path, false, '/'), path).toBe('workshop');
  });
});

describe('coming back from the sign-in service', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('leads once to where the visitor was, and nowhere they were not', async () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
    const { rememberTrip, takeTrip } = await import('../src/state/account');
    rememberTrip({ page: 'workshop', then: 'publish' });
    expect(takeTrip()).toEqual({ page: 'workshop', then: 'publish' });
    expect(takeTrip()).toBeNull();
    kept.set('tag-generator:return:v1', JSON.stringify({ page: 'https://elsewhere.test', then: 'x' }));
    expect(takeTrip()).toBeNull();
  });
});
