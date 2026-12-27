import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, openSync, closeSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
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

function bump(version) {
  check(/^\d+\.\d+\.\d+$/.test(version), "Нужна версия X.Y.Z");
  return version.replace(/\d+$/, n => String(Number(n) + 1));
}

function versionFiles(from, to) {
  const changes = new Map();
  for (const path of ["package.json", "index.html", "src-installer/ui/index.html",
    ...["src-tauri", "src-installer"].flatMap(dir =>
      ["Cargo.toml", "Cargo.lock", "tauri.conf.json"].map(file => dir + "/" + file))]) {
    const text = read(path);
    const updated = path.endsWith(".lock")
      ? text.replace(/(name = "slate-(?:launcher|setup)"\r?\nversion = ")([^"]+)"/,
          (line, prefix, v) => v === from ? prefix + to + '"' : line)
      : text.replaceAll(from, to);
    check(updated !== text, "Не совпала версия в " + path);
    changes.set(path, updated);
  }
  return changes;
}

function release() {
  const version = JSON.parse(read("package.json")).version;
  const next = bump(version);
  const dry = process.argv[2] === "--dry-run";
  check(process.argv.length === 2 || dry, "Используй bun run release");
  check(git("branch", "--show-current") === "main", "Нужна ветка main");
  const origin = git("remote", "get-url", "--push", "origin");
  check(/^(https:\/\/github\.com\/|git@github\.com:)mozrg\/Slate(?:\.git)?$/i.test(origin),
    "Проверь origin, ожидается mozrg/Slate");
  run("fetch", "--tags", "origin", "main");
  const remote = git("rev-parse", "FETCH_HEAD");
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
    "package.json", "index.html", "bun.lock", "release.mjs", "tsconfig.json", "vite.config.ts"];
  const files = [...git("diff", "--name-only", "-z", remote, "--", ...paths).split("\0"),
    ...git("ls-files", "-z", "--others", "--exclude-standard", "--", ...paths).split("\0")].filter(Boolean);
  check(files.length, "Нет изменений для публикации");
  check(files.every(p => /\.(rs|js|lock|toml|json|tsx?|mjs|css|html|yml|png|ico|svg|bmp|nsh)$/.test(p)),
    "Обнаружены неожиданные файлы. Проверь git status");
  const updates = versionFiles(version, next);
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

try { release(); } catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
