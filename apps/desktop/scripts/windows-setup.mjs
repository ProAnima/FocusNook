#!/usr/bin/env node
// Packs the built app into the Windows installer with ProAnima Setup, the studio's shared
// installer (brand rule `inst-source`, proanima-brand/setup; ADR 0020). Result:
// <target>/release/bundle/setup/FocusNook-Setup-<version>.exe. What it does for FocusNook is
// written in packaging/windows/setup.toml.
//
//   npm run tauri build -- --no-bundle
//   node scripts/windows-setup.mjs [--brand <proanima-brand checkout>]
//
// The brand checkout is --brand, else PROANIMA_BRAND, else proanima-brand next to the
// repository's main checkout. ProAnima Setup is taken from it at the pinned commit below (with
// `git archive` unless the checkout is at the pin), so it may be on any branch and is never
// changed. Cargo's target folder is CARGO_TARGET_DIR, else src-tauri/target. CI checks out the
// brand at SETUP_COMMIT read from this file (.github/workflows/ci.yml, job windows-installer).

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Brand 2.17.0: an uninstall no longer touches a new install in the same folder, and a folder
// that held the person's files before the install is not removed whole. Moving the pin is a change of its own (ADR 0020).
const SETUP_COMMIT = "6304cdc4c252fc733ddde38df53322d684f26da4";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = args.indexOf("--brand");
// Next to the main checkout, also when this runs in a git worktree of it.
const commonGit = execFileSync("git", ["-C", app, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" }).trim();
const brand = resolve(
  flag >= 0 ? (args[flag + 1] ?? "") : process.env.PROANIMA_BRAND || join(dirname(commonGit), "..", "proanima-brand"),
);
if (!existsSync(join(brand, ".git"))) {
  throw new Error(`proanima-brand was not found at ${brand}: pass --brand <path> or set PROANIMA_BRAND`);
}

const { version } = JSON.parse(readFileSync(join(app, "src-tauri", "tauri.conf.json"), "utf8"));
const target = resolve(process.env.CARGO_TARGET_DIR || join(app, "src-tauri", "target"));
const release = join(target, "release");
const work = join(target, "proanima-setup");

// The pinned setup/ only: a later brand commit never changes a FocusNook installer silently.
// A checkout already at the pin with setup/ untouched (CI) is used as it is.
const git = (...a) => execFileSync("git", ["-C", brand, ...a], { encoding: "utf8" }).trim();
let setup = join(brand, "setup");
if (git("rev-parse", "HEAD") !== SETUP_COMMIT || git("status", "--porcelain", "--", "setup") !== "") {
  const source = join(work, "source");
  rmSync(source, { recursive: true, force: true });
  mkdirSync(source, { recursive: true });
  git("archive", "--format=tar", "-o", join(work, "setup.tar"), SETUP_COMMIT, "setup");
  // A relative name: GNU tar (Git for Windows) reads "D:" in a path as a remote host.
  execFileSync("tar", ["-xf", "../setup.tar"], { cwd: source, stdio: "inherit" });
  setup = join(source, "setup");
}

// What goes into the install folder.
const stage = join(work, "stage");
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
const exe = join(release, "focusnook-desktop.exe");
if (!existsSync(exe)) throw new Error(`${exe} is missing: run \`npm run tauri build -- --no-bundle\` first`);
copyFileSync(exe, join(stage, "focusnook-desktop.exe"));

// ProAnima Setup with FocusNook built in: the manifest, its icon, the version and the year.
execFileSync(
  "cargo",
  ["build", "--release", "--locked", "--manifest-path", join(setup, "Cargo.toml"), "--target-dir", join(work, "target")],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      PROANIMA_SETUP_MANIFEST: join(app, "packaging", "windows", "setup.toml"),
      PROANIMA_SETUP_VERSION: version,
      PROANIMA_SETUP_YEAR: String(new Date().getUTCFullYear()),
    },
  },
);

const out = join(release, "bundle", "setup", `FocusNook-Setup-${version}.exe`);
mkdirSync(dirname(out), { recursive: true });
rmSync(out, { force: true });
execFileSync(join(work, "target", "release", "proanima-setup.exe"), ["--pack", out, stage], { stdio: "inherit" });
console.log(`${out} (${(statSync(out).size / 1048576).toFixed(1)} MB)`);
