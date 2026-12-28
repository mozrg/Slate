import { expect, test } from "bun:test";
import { within } from "../src/startup";
import { validGroups } from "../src/components/FriendGroups";
import { validLayout } from "../src/components/LibraryLayout";
import { repair } from "../src/diagnostics";

test("startup timeout, late answer, rejection and retry are independent", async () => {
  let finish!: (value: string) => void;
  const pending = new Promise<string>(resolve => { finish = resolve; });
  await expect(within(pending, 5, "timeout")).rejects.toThrow("timeout");
  finish("stale");
  await expect(within(Promise.reject(Error("IPC")), 100, "timeout")).rejects.toThrow("IPC");
  expect(await within(Promise.resolve("ready"), 100, "timeout")).toBe("ready");
});

test("only suggest file verification for main class errors", () => {
  expect(repair("Error: Could not find or load main class net.minecraft.client.main.Main")).toBe("files");
  expect(repair("java.lang.ClassNotFoundException: net.minecraft.client.main.Main")).toBe("files");
  expect(repair("java.lang.ClassNotFoundException: example.mod.Client")).toBeNull();
});

test("library sections are optional, unique and known", () => {
  expect(validLayout([])).toBe(true);
  expect(validLayout(["running", "recent"])).toBe(true);
  expect(validLayout(["recent", "recent"])).toBe(false);
  expect(validLayout(["constructor"])).toBe(false);
});

test("corrupt friend groups are ignored", () => {
  expect(validGroups([{name:"Team", members:["Player"]}])).toBe(true);
  expect(validGroups([{name:"Team", members:[null]}])).toBe(false);
  expect(validGroups([null])).toBe(false);
  expect(validGroups({})).toBe(false);
});
