import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpCheckoutService } from './httpCheckoutService';

describe('HttpCheckoutService returnableOnly', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends returnableOnly=true only when requested', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ items: [], page: 1, pageSize: 20, total: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);
    const service = new HttpCheckoutService();
    await service.searchOrderPage({ returnableOnly: true, page: 1, pageSize: 20 });
    await service.searchOrderPage({ page: 1, pageSize: 20 });
    const urls = fetchMock.mock.calls.map((call) => String((call as unknown[])[0]));
    expect(urls[0]).toContain('returnableOnly=true');
    expect(urls[1]).not.toContain('returnableOnly');
  });
});
