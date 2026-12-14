import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/backend/auth', () => ({
  ensureSession: async () => 'token-1',
  getAccessToken: async () => 'token-1',
  isCurrentSessionAnonymous: async () => true,
  renewAnonymousSession: async () => 'token-2',
}));

import { generateArtwork } from '../src/backend/client';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('generateArtwork', () => {
  it('sends the prompt with the chosen style and room for text', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.test/');
    const sent: { url: string; method?: string; body: unknown; auth?: string }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      sent.push({ url, method: init.method, body: JSON.parse(String(init.body)), auth: (init.headers as Record<string, string>).Authorization });
      return new Response(JSON.stringify({ artwork: { id: 'a1' }, quota: { remaining: 2 } }), { status: 201, headers: { 'Content-Type': 'application/json' } });
    });

    const result = await generateArtwork('a sitting cat', { style: 'detailed', textRoom: false });
    await generateArtwork('a rocket', { style: 'bold', textRoom: true });

    expect(sent).toEqual([
      { url: 'https://api.test/api/artworks/generate', method: 'POST', body: { prompt: 'a sitting cat', style: 'detailed', textRoom: false }, auth: 'Bearer token-1' },
      { url: 'https://api.test/api/artworks/generate', method: 'POST', body: { prompt: 'a rocket', style: 'bold', textRoom: true }, auth: 'Bearer token-1' },
    ]);
    expect(result.artwork.id).toBe('a1');
  });
});
