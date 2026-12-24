/** A JSON `Response` for mocked fetch, adminFetch and apiFetch calls. */
export const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** `adminJson` on top of a test's mocked `adminFetch`: the parsed body, or an error with the API's text. */
export const adminJsonOver = (adminFetch: (url: string, init?: RequestInit) => Promise<Response>) =>
  async (url: string, init?: RequestInit): Promise<unknown> => {
    const res = await adminFetch(url, init);
    const body = (await res.json()) as { error?: string };
    if (!res.ok) throw new Error(body.error);
    return body;
  };
