import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { bump, versionFiles } from "../release.mjs";

test("release numbering carries both digits and allows multi-digit major versions", () => {
  let version = "0.3.31";
  for (let n = 100; n <= 1001; n++) {
    version = bump(version);
    expect(version).toBe([Math.floor(n / 100), Math.floor(n / 10) % 10, n % 10].join("."));
  }
  expect(() => bump("1.0.10")).toThrow();
});

test("a prepared release stays in sync across launcher, splash and installer", () => {
  const current = JSON.parse(readFileSync("package.json", "utf8")).version;
  const prepared = versionFiles(current, current);
  expect(prepared.size).toBe(9);
  for (const [file, contents] of versionFiles(current, bump(current))) {
    expect(prepared.get(file)).toEqual(readFileSync(file, "utf8"));
    expect(contents).not.toEqual(prepared.get(file));
  }
});
