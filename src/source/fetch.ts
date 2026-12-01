export const USER_AGENT = 'WarehouseDiscordBot/1.0 (+https://github.com/MaxVzl/warehouse-discord-bot)';

const TIMEOUT_MS = 20_000;

export class HttpError extends Error {
  override name = 'HttpError';
  constructor(
    readonly url: string,
    readonly status: number,
  ) {
    super(`HTTP ${status} sur ${url}`);
  }
}

export type Fetcher = { getText(url: string): Promise<string> };

/** Client HTTP poli : User-Agent identifiable et au moins `minDelayMs` entre deux requêtes. */
export function createFetcher(opts: {
  userAgent: string;
  minDelayMs: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}): Fetcher {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let lastRequestAt: number | null = null;

  return {
    async getText(url) {
      if (lastRequestAt !== null) {
        const wait = lastRequestAt + opts.minDelayMs - Date.now();
        if (wait > 0) await sleep(wait);
      }
      try {
        const res = await fetchImpl(url, {
          headers: { 'User-Agent': opts.userAgent },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!res.ok) throw new HttpError(url, res.status);
        return await res.text();
      } finally {
        lastRequestAt = Date.now(); // la pause se compte à partir de la fin de la requête
      }
    },
  };
}
