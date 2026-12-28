import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, openSync, closeSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const read = path => readFileSync(path, "utf8");
// Some Windows environments deny child-process pipes.
function git(...args) {
  const file = join(tmpdir(), "slate-" + randomUUID());
  const fd = openSync(file, "wx");
  try {
    execFileSync("git", args, { stdio: ["inherit", fd, "inherit"] });
    return read(file).replace(/[\r\n]+$/, "");
  } finally {
    closeSync(fd);
    unlinkSync(file);
  }
}
const run = (...args) => execFileSync("git", args, { stdio: "inherit" });
const check = (ok, message) => { if (!ok) throw new Error(message); };

export function bump(version) {
  if (/^0\.\d+\.\d+$/.test(version)) return "1.0.0";
  check(/^[1-9]\d*\.\d\.\d$/.test(version), "Нужна версия X.Y.Z с однозначными Y и Z");
  const [major, minor, patch] = version.split(".").map(Number);
  if (patch < 9) return `${major}.${minor}.${patch + 1}`;
  if (minor < 9) return `${major}.${minor + 1}.0`;
  return `${major + 1}.0.0`;
}

export function versionFiles(from, to) {
  const changes = new Map();
  for (const path of ["package.json", "index.html", "src-installer/ui/index.html",
    ...["src-tauri", "src-installer"].flatMap(dir =>
      ["Cargo.toml", "Cargo.lock", "tauri.conf.json"].map(file => dir + "/" + file))]) {
    const text = read(path);
    // Only update Slate's own version, even if a dependency has the same number.
    const pattern = path.endsWith(".lock") ? /(name = "slate-(?:launcher|setup)"\r?\nversion = ")([^"]+)/
      : path.endsWith(".toml") ? /^(version = ")([^"]+)/m
      : path.endsWith(".json") ? /("version":\s*")([^"]+)/
      : path === "index.html" ? /(id="boot-splash-ver">)([\d.]+)/
      : /(Setup v|v(?=[\d.]+ · Windows x64)|version: ")([\d.]+)/g;
    let matches = 0;
    const updated = text.replace(pattern, (_, prefix, v) => {
      check(v === from, "Не совпала версия в " + path);
      matches++;
      return prefix + to;
    });
    check(matches === (path === "src-installer/ui/index.html" ? 3 : 1), "Проверь версию в " + path);
    changes.set(path, updated);
  }
  return changes;
}

function release() {
  process.chdir(fileURLToPath(new URL(".", import.meta.url)));
  const version = JSON.parse(git("show", "HEAD:package.json")).version;
  const local = JSON.parse(read("package.json")).version;
  const next = bump(version);
  check(local === version || local === next, "Проверь локальную версию Slate");
  const dry = process.argv[2] === "--dry-run";
  check(process.argv.length === 2 || dry, "Используй bun run release");
  check(git("branch", "--show-current") === "main", "Нужна ветка main");
  const origin = git("remote", "get-url", "--push", "origin");
  check(/^(https:\/\/github\.com\/|git@github\.com:)mozrg\/Slate(?:\.git)?$/i.test(origin),
    "Проверь origin, ожидается mozrg/Slate");
  if (dry) console.log("Локальная проверка по сохранённой origin/main и локальным тегам");
  else run("fetch", "--tags", "origin", "main");
  const remote = git("rev-parse", dry ? "refs/remotes/origin/main" : "FETCH_HEAD");
  const head = git("rev-parse", "HEAD");
  const tag = "v" + version;
  const push = () => {
    if (!dry) run("push", "--atomic", "origin", "main", "refs/tags/" + tag);
    console.log("https://github.com/mozrg/Slate/actions");
  };
  // Retry a failed push without incrementing the version again.
  if (head !== remote && git("tag", "--points-at", head).split("\n").includes(tag)
      && git("log", "-1", "--format=%s") === "Release Slate " + tag
      && git("rev-parse", "HEAD^") === remote) {
    check(!git("status", "--porcelain"), "После коммита появились новые изменения");
    return push();
  }
  check(!git("diff", "--cached", "--name-only"), "Сначала проверь уже подготовленные файлы в Git");
  const firstSync = head === "e8cc84a2f4e9242e49b6f2d31270b496cf02117d"
    && remote === "cf40e48704c2eeb3e427207f235c2789f7f6960f";
  check(head === remote || firstSync, "Локальная main разошлась с GitHub. Проверь историю.");
  check(git("rev-parse", tag + "^{commit}") === remote, "Проверь текущую версию и тег " + tag);
  check(!git("tag", "--list", "v" + next), "Тег уже существует");
  const paths = ["api", "website/api", "website/curse-handler.mjs", "website/package.json", "src", "src-tauri", "src-installer", ".github/workflows/release.yml",
    ".github/workflows/checks.yml", "tests",
    "package.json", "index.html", "bun.lock", "release.mjs", "tsconfig.json", "vite.config.ts"];
  const files = [...git("diff", "--name-only", "-z", remote, "--", ...paths).split("\0"),
    ...git("ls-files", "-z", "--others", "--exclude-standard", "--", ...paths).split("\0")].filter(Boolean);
  check(files.length, "Нет изменений для публикации");
  check(files.every(p => /\.(rs|js|lock|toml|json|tsx?|mjs|css|html|yml|png|ico|svg|bmp|nsh)$/.test(p)),
    "Обнаружены неожиданные файлы. Проверь git status");
  const updates = versionFiles(local, next);
  const originals = new Map([...updates.keys()].map(path => [path, read(path)]));
  console.log("Slate v" + next, [...new Set([...files, ...updates.keys()])]);
  if (dry) return;
  execFileSync("bun", ["run", "tsc"], { stdio: "inherit" });
  // v0.3.3 was pushed from another clone. Keep the worktree intact.
  if (firstSync) run("reset", "--mixed", remote);
  try {
    for (const [path, content] of updates) writeFileSync(path, content);
    run("add", "--", ...paths);
    run("diff", "--cached", "--check");
    run("commit", "-m", "Release Slate v" + next);
  } catch (error) {
    if (git("rev-parse", "HEAD") === remote) {
      run("restore", "--staged", "--", ...paths);
      for (const [path, content] of originals) writeFileSync(path, content);
    }
    throw error;
  }
  run("tag", "v" + next);
  run("push", "--atomic", "origin", "main", "refs/tags/v" + next);
  console.log("https://github.com/mozrg/Slate/actions");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { release(); } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
