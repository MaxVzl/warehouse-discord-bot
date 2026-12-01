import { describe, expect, it, vi } from 'vitest';
import { createFetcher, HttpError } from '../../src/source/fetch.js';

const ok = (body = 'ok') => new Response(body, { status: 200 });

function setup(responses: Response[] = [ok(), ok()]) {
  const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => responses.shift() ?? ok());
  const sleep = vi.fn(async (_ms: number) => {});
  const fetcher = createFetcher({
    userAgent: 'TestBot/1.0',
    minDelayMs: 1500,
    fetchImpl: fetchImpl as unknown as typeof fetch,
    sleep,
  });
  return { fetcher, fetchImpl, sleep };
}

describe('createFetcher', () => {
  it('renvoie le corps et envoie le User-Agent', async () => {
    const { fetcher, fetchImpl } = setup([ok('<html>')]);
    await expect(fetcher.getText('https://x/a')).resolves.toBe('<html>');
    const init = fetchImpl.mock.calls[0][1];
    expect(new Headers(init?.headers).get('User-Agent')).toBe('TestBot/1.0');
  });

  it('attend entre deux requêtes, mais pas avant la première', async () => {
    const { fetcher, sleep } = setup();
    await fetcher.getText('https://x/a');
    expect(sleep).not.toHaveBeenCalled();
    await fetcher.getText('https://x/b');
    expect(sleep).toHaveBeenCalledTimes(1);
    const waited = sleep.mock.calls[0][0];
    expect(waited).toBeGreaterThan(0);
    expect(waited).toBeLessThanOrEqual(1500);
  });

  it('lève HttpError avec le status sur une réponse non ok', async () => {
    const { fetcher } = setup([new Response('down', { status: 503 })]);
    const error = await fetcher.getText('https://x/a').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 503 });
  });
});
