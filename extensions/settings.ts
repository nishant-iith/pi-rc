import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout } from "node:timers/promises";
import lockfile from "proper-lockfile";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

type Settings = ReturnType<ExtensionAPI["getSettings"]>;

// Match Pi's lock and re-read inside it, so concurrent native settings changes survive.
export async function updateSettings(path: string, change: (settings: Settings) => boolean | void, backupSuffix = ".pi-rc.bak") {
  mkdirSync(dirname(path), { recursive: true });
  let release: (() => void) | undefined;
  for (let attempt = 0; !release; attempt++) {
    try { release = lockfile.lockSync(path, { realpath: false }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ELOCKED" || attempt >= 9) throw error;
      await setTimeout(20);
    }
  }
  // Stay synchronous while locked so same-process lockSync writers cannot block our unlock.
  try {
    let original: string;
    try { original = readFileSync(path, "utf8"); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      original = "{}";
    }
    const settings = JSON.parse(original.replace(/^\uFEFF/, "")) as Settings;
    if (change(settings) === false) return;
    const temporary = `${path}.pi-rc-${process.pid}.tmp`;
    try {
      writeFileSync(temporary, JSON.stringify(settings, null, 2) + "\n", { mode: 0o600 });
      try { copyFileSync(path, `${path}${backupSuffix}`); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      renameSync(temporary, path);
    } finally {
      rmSync(temporary, { force: true });
    }
  } finally {
    release();
  }
}
