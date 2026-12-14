import { describe, it, expect } from "vitest";
import { dummyVerify, hashPassword, needsRehash, passwordProblem, verifyPassword } from "../../src/lib/password";
import { COMMON_PASSWORDS } from "../../src/lib/common-passwords";

const PHONE = "+994551234567";

describe("password hashing", () => {
  it("verifies the right password only, with a fresh salt each time", async () => {
    const a = await hashPassword("Lemon-Tree-42");
    const b = await hashPassword("Lemon-Tree-42");
    expect(a).toMatch(/^scrypt\$14\$8\$5\$[\w-]+\$[\w-]+$/);
    expect(a).not.toBe(b);
    expect(await verifyPassword("Lemon-Tree-42", a)).toBe(true);
    expect(await verifyPassword("lemon-tree-42", a)).toBe(false);
    expect(needsRehash(a)).toBe(false);
  });

  it("never matches a malformed or tampered hash, and asks to rewrite it", async () => {
    const good = await hashPassword("Lemon-Tree-42");
    const [, , , , salt, key] = good.split("$");
    const bad = [
      "",
      "plain",
      ["bcrypt", "14", "8", "5", salt, key].join("$"),
      ["scrypt", "30", "8", "5", salt, key].join("$"),
      ["scrypt", "14", "8", "5", salt, "AAAA"].join("$"),
    ];
    for (const stored of bad) {
      expect(await verifyPassword("Lemon-Tree-42", stored)).toBe(false);
      expect(needsRehash(stored)).toBe(true);
    }
    expect(needsRehash(["scrypt", "13", "8", "5", salt, key].join("$"))).toBe(true);
  });

  it("treats the same text in another Unicode form as the same password", async () => {
    const stored = await hashPassword("Şəki-Ｓ2024x");
    expect(await verifyPassword("Şəki-S2024x", stored)).toBe(true);
  });

  it("dummyVerify runs without an account", async () => {
    await expect(dummyVerify("anything")).resolves.toBeUndefined();
  });
});

describe("password rules", () => {
  it("accepts an ordinary strong password", () => {
    expect(passwordProblem("Lemon-Tree-42", PHONE)).toBeNull();
  });

  it("names each refused case", () => {
    expect(passwordProblem("short1", PHONE)).toBe("too_short");
    expect(passwordProblem("x".repeat(129), PHONE)).toBe("too_long");
    expect(passwordProblem("Password123", PHONE)).toBe("too_common");
    expect(passwordProblem("my551234567pw", PHONE)).toBe("contains_phone");
    expect(passwordProblem("0551234567", PHONE)).toBe("contains_phone");
    expect(passwordProblem("zzzzzzzzzz", PHONE)).toBe("too_simple");
    expect(passwordProblem("lmnopqrst", PHONE)).toBe("too_simple");
    expect(passwordProblem("3456789012", PHONE)).toBeNull();
  });

  it("the common list holds only lower-case entries of at least eight characters", () => {
    expect(COMMON_PASSWORDS.size).toBeGreaterThan(2000);
    for (const p of COMMON_PASSWORDS) {
      expect(p).toBe(p.toLowerCase());
      expect([...p].length).toBeGreaterThanOrEqual(8);
    }
  });
});
