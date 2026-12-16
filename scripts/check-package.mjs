// Verifies that the published package contains every resource the manifest declares.
// Runs `npm pack --dry-run` so nothing is published, installed or downloaded.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
// Windows needs an interpreter for npm.cmd; keep its command string fixed, without interpolated paths or input.
const npm = process.platform === "win32" ? process.env.ComSpec || "cmd.exe" : "npm";
const args = process.platform === "win32"
  ? ["/d", "/s", "/c", "npm.cmd pack --dry-run --json --ignore-scripts"]
  : ["pack", "--dry-run", "--json", "--ignore-scripts"];
const [packed] = JSON.parse(execFileSync(npm, args, {
  cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"],
}));

const files = packed.files.map((file) => file.path);
const shipped = new Set(files);
const problems = [];
const check = (ok, message) => { if (!ok) problems.push(message); };

const normalize = (path) => path.replace(/^\.\//, "");
// A declared skill may be a directory; the tarball lists the files inside it.
const present = (path) => shipped.has(path) || files.some((file) => file.startsWith(`${path}/`));
const declared = [...(manifest.pi?.extensions ?? []), ...(manifest.pi?.skills ?? [])].map(normalize);
check(declared.length > 0, "package.json declares no Pi extensions or skills");

for (const path of declared) {
  check(existsSync(join(root, path)), `${path} is declared in package.json but missing from the checkout`);
  check(present(path), `${path} is declared in package.json but missing from the packed tarball`);
}

for (const doc of ["README.md", "LICENSE", "CHANGELOG.md", "SOURCES.md"]) {
  check(shipped.has(doc), `${doc} is not published`);
}

for (const entry of manifest.files ?? []) {
  const prefix = normalize(entry);
  if (!prefix.endsWith("/")) continue;
  check(files.some((path) => path.startsWith(prefix)), `no published file matches the "${entry}" entry in files`);
}

const unwanted = [/^node_modules\//, /^\.git\//, /^\.github\//, /\.(bak|tmp|tgz|log)$/, /(^|\/)\.env/];
for (const path of files) {
  const match = unwanted.find((pattern) => pattern.test(path));
  check(!match, `unexpected file in the tarball: ${path}`);
}

const size = (bytes) => `${(bytes / 1024).toFixed(1)} kB`;
if (problems.length) {
  for (const problem of problems) console.error(`::error::${problem}`);
  process.exit(1);
}
console.log(`ok: ${packed.name}@${packed.version} packs ${files.length} files (${size(packed.unpackedSize)} unpacked) with ` +
  `${declared.length} declared Pi resources: ${declared.join(", ")}`);
