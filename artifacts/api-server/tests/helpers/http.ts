/**
 * The JSON body of an API answer. `fetch` types `res.json()` as `unknown`, so a test that reads `body.error` needs a
 * shape: by default a JSON object read field by field; pass `T` when the test reads deeper (`readJson<Sale>(res)`).
 */
export type JsonObject = Record<string, unknown>;

export async function readJson<T = JsonObject>(res: Response): Promise<T> {
  return (await res.json()) as T;
}
