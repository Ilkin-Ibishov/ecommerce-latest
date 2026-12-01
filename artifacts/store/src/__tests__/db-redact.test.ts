import { describe, it, expect } from "vitest";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const redactModuleUrl = pathToFileURL(
  path.resolve(import.meta.dirname, "../../../../scripts/db/redact.mjs"),
).href;

const CHILD_RUNNER = `
const mod = await import(process.argv[1]);
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
const out = payload.mode === "sanitize"
  ? mod.sanitize(payload.text, payload.secrets)
  : mod.redactText(payload.text);
process.stdout.write(out);
`;

function runRedact(
  text: string,
  mode: "redactText" | "sanitize" = "redactText",
  secrets?: { anonKey?: string; serviceRoleKey?: string; sessionSecret?: string },
): string {
  const res = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", CHILD_RUNNER, redactModuleUrl],
    {
      input: JSON.stringify({ mode, text, secrets }),
      encoding: "utf8",
    },
  );
  expect(res.status).toBe(0);
  expect(res.stderr).toBe("");
  return res.stdout;
}

describe("scripts/db/redact.mjs", () => {
  it("hides secret values across table rows, env/json/colon pairs, tokens, and postgres URLs", () => {
    const cases: Array<[string, string, string]> = [
      ["table Access Key", "│ Access Key │ ak_fake_short_11          │", "ak_fake_short_11"],
      ["table Secret Key", "│ Secret Key │ sk_fake_much_longer_val_222 │", "sk_fake_much_longer_val_222"],
      ["JWT_SECRET env", 'JWT_SECRET="unit_fake_jwt_secret_01"', "unit_fake_jwt_secret_01"],
      ["S3_PROTOCOL_ACCESS_KEY_ID env", "S3_PROTOCOL_ACCESS_KEY_ID=unit_fake_s3_id_02", "unit_fake_s3_id_02"],
      [
        "S3_PROTOCOL_ACCESS_KEY_SECRET env",
        'S3_PROTOCOL_ACCESS_KEY_SECRET="unit_fake_s3_secret_03"',
        "unit_fake_s3_secret_03",
      ],
      ["Secret Key colon", "Secret Key: unit_fake_colon_secret_04", "unit_fake_colon_secret_04"],
      ["jwt_secret json", '"jwt_secret": "unit_fake_json_jwt_05"', "unit_fake_json_jwt_05"],
      ["JWT token", "Bearer eyJfakeHeader00.eyJfakePayload00.fakeSig00", "eyJfakeHeader00.eyJfakePayload00.fakeSig00"],
      ["sb_secret key", "sb_secret_fake_unit_test_06", "sb_secret_fake_unit_test_06"],
      ["sb_publishable key", "sb_publishable_fake_unit_test_07", "sb_publishable_fake_unit_test_07"],
      [
        "postgres URL password",
        "postgresql://postgres:unit_fake_pg_pass_08@127.0.0.1:5432/postgres",
        "unit_fake_pg_pass_08",
      ],
    ];

    for (const [label, input, secret] of cases) {
      const output = runRedact(input);
      expect(output, `${label}: secret leaked`).not.toContain(secret);
      expect(output, `${label}: missing REDACTED`).toContain("REDACTED");
    }
  });

  it("preserves table layout with row names and closing box-drawing separator", () => {
    const table = [
      "│ Access Key │ ak_fake_short_11          │",
      "│ Secret Key │ sk_fake_much_longer_val_222 │",
      "│ Secret Key │ sk_fake_tight_closing_333│",
    ].join("\n");

    const output = runRedact(table);
    const lines = output.split("\n");

    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("Access Key");
    expect(lines[0]).toContain("REDACTED");
    expect(lines[0]).not.toContain("ak_fake_short_11");
    expect(lines[0].endsWith("│")).toBe(true);

    expect(lines[1]).toContain("Secret Key");
    expect(lines[1]).toContain("REDACTED");
    expect(lines[1]).not.toContain("sk_fake_much_longer_val_222");
    expect(lines[1].endsWith("│")).toBe(true);

    expect(lines[2]).toContain("Secret Key");
    expect(lines[2]).toContain("REDACTED");
    expect(lines[2]).not.toContain("sk_fake_tight_closing_333");
    expect(lines[2].endsWith("│")).toBe(true);
  });

  it("leaves non-secret database errors and ASCII-pipe catalog lines unchanged", () => {
    const unchangedLines = [
      'ERROR: duplicate key value violates unique constraint "payment_methods_pkey" (SQLSTATE 23505)',
      "Key (slug)=(terms) already exists.",
      'DETAIL:  Key (method)=(cash) is not present in table "payment_methods".',
      'insert or update on table "a" violates foreign key constraint "b_fkey"',
      "grant function | is_admin() | anon:EXECUTE, postgres:EXECUTE",
      "Access Key | kept_after_ascii_pipe",
    ];

    for (const line of unchangedLines) {
      expect(runRedact(line)).toBe(line);
    }
  });

  it("sanitizes unnamed known secrets alongside table rows", () => {
    const secrets = {
      anonKey: "fake_anon_opaque_val_111",
      serviceRoleKey: "fake_service_opaque_val_222",
      sessionSecret: "fake_session_opaque_val_333",
    };
    const input = [
      `plain ${secrets.anonKey} middle ${secrets.serviceRoleKey} end ${secrets.sessionSecret}`,
      "│ Access Key │ ak_fake_table_in_sanitize_444 │",
    ].join("\n");

    const output = runRedact(input, "sanitize", secrets);
    expect(output).not.toContain(secrets.anonKey);
    expect(output).not.toContain(secrets.serviceRoleKey);
    expect(output).not.toContain(secrets.sessionSecret);
    expect(output).not.toContain("ak_fake_table_in_sanitize_444");
    expect(output).toContain("[REDACTED_ANON_KEY]");
    expect(output).toContain("[REDACTED_SERVICE_KEY]");
    expect(output).toContain("[REDACTED_SESSION_SECRET]");
    expect(output).toContain("[REDACTED]");

    const tableLine = output.split("\n")[1];
    expect(tableLine).toContain("Access Key");
    expect(tableLine.endsWith("│")).toBe(true);
  });
});
