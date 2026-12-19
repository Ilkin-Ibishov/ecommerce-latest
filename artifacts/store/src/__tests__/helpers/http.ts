/** A JSON `Response` for mocked fetch, adminFetch and apiFetch calls. */
export const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
