// Copies a Unity web build into public/demos/<game>, replacing the one there:
//   npm run demo:add -- "<build folder>" <game>
// Cloudflare refuses files over 25 MiB, so bigger ones are split, and the demo's page joins them as they download.
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const PART_SIZE = 20 * 1024 * 1024;
const LIMIT = 25 * 1024 * 1024;

const [build, game] = process.argv.slice(2);
if (!build || !/^[a-z0-9-]+$/.test(game ?? "")) {
  console.error('Usage: npm run demo:add -- "<build folder>" <game>');
  process.exit(1);
}
if (!existsSync(join(build, "index.html"))) {
  console.error(`No index.html in ${build}. Has the build finished?`);
  process.exit(1);
}

const target = fileURLToPath(new URL(`../public/demos/${game}`, import.meta.url));
rmSync(target, { recursive: true, force: true });
cpSync(build, target, { recursive: true });

/** Path from the demo's page to each split file, with its size and number of parts. */
const split = {};
for (const entry of readdirSync(target, { recursive: true, withFileTypes: true })) {
  const file = join(entry.parentPath, entry.name);
  if (!entry.isFile() || statSync(file).size <= LIMIT) continue;
  const bytes = readFileSync(file);
  const parts = Math.ceil(bytes.length / PART_SIZE);
  for (let i = 0; i < parts; i++) writeFileSync(`${file}.part${i}`, bytes.subarray(i * PART_SIZE, (i + 1) * PART_SIZE));
  rmSync(file);
  split[relative(target, file).replaceAll("\\", "/")] = { size: bytes.length, parts };
}

/** Runs in the demo's page: answers a request for a split file with its parts, one after another. */
function joinParts(files) {
  const byUrl = new Map(Object.entries(files).map(([path, file]) => [new URL(path, document.baseURI).href, file]));
  const realFetch = window.fetch;
  window.fetch = async (resource, init) => {
    const url = new URL(resource instanceof Request ? resource.url : resource, document.baseURI).href;
    const file = byUrl.get(url);
    if (!file) return realFetch(resource, init);
    const responses = await Promise.all(Array.from({ length: file.parts }, (_, i) => realFetch(`${url}.part${i}`)));
    const failed = responses.find((response) => !response.ok);
    if (failed) return failed;
    const body = new ReadableStream({
      async start(controller) {
        try {
          for (const response of responses) {
            const reader = response.body.getReader();
            for (let read; !(read = await reader.read()).done; ) controller.enqueue(read.value);
          }
          controller.close();
        } catch (error) {
          controller.error(error);
        }
      },
    });
    return new Response(body, { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(file.size) } });
  };
}

if (Object.keys(split).length) {
  const page = join(target, "index.html");
  const html = readFileSync(page, "utf8");
  if (!html.includes("<head>")) throw new Error("The build's index.html has no <head> to add the joining script to.");
  writeFileSync(page, html.replace("<head>", () => `<head>\n    <script>(${joinParts})(${JSON.stringify(split)});</script>`));
}
console.log(`Copied to ${target}`, split);
