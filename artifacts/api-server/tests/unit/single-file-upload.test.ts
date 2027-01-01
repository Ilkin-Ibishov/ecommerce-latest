import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createSingleFileUpload } from "../../src/lib/single-file-upload";

/** Tiny app mounting the shared upload middleware; real HTTP via app.listen(0) + fetch. */
const app = express();
app.post("/upload", createSingleFileUpload(10, "10 B"), (_req, res) => {
  res.json({ ok: true });
});

let server: Server;
let base: string;

beforeAll(async () => {
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("createSingleFileUpload", () => {
  it("returns 413 with the size label when the file exceeds the limit", async () => {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(11)]), "big.bin");

    const res = await fetch(`${base}/upload`, { method: "POST", body: form });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "File exceeds the maximum allowed size of 10 B" });
  });

  it("returns 400 when more than one file is sent", async () => {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(1)]), "a.bin");
    form.append("file", new Blob([new Uint8Array(1)]), "b.bin");

    const res = await fetch(`${base}/upload`, { method: "POST", body: form });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBeTruthy();
  });
});
