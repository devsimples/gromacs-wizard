import { createServer, type Server } from "node:http";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { downloadFile, md5File, runCommand } from "./exec.js";

const node = process.execPath;

describe("runCommand", () => {
  it("streams output line by line and returns the exit code", async () => {
    const lines: string[] = [];
    const r = await runCommand(node, ["-e", "console.log('one'); console.error('two'); process.exit(3)"], {
      onLine: (l) => lines.push(l),
    });
    expect(r.code).toBe(3);
    expect(lines.sort()).toEqual(["one", "two"]);
  });

  it("stops the process when the signal is aborted", async () => {
    const ac = new AbortController();
    const p = runCommand(node, ["-e", "setTimeout(() => {}, 60000)"], { signal: ac.signal, onLine: () => {} });
    setTimeout(() => ac.abort(), 100);
    const r = await p;
    expect(r.cancelled).toBe(true);
  });
});

describe("md5File", () => {
  it("computes the md5 of the contents", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gw-"));
    const f = join(dir, "a.txt");
    await writeFile(f, "hello\n");
    expect(await md5File(f)).toBe("b1946ac92492d2347c6235b4d2611184");
  });
});

describe("downloadFile", () => {
  let server: Server;
  let base = "";
  const body = Buffer.alloc(200_000, 7);

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/ok") {
        res.writeHead(200, { "content-length": String(body.length) });
        res.end(body);
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const addr = server.address();
    base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
  });
  afterAll(() => server.close());

  it("writes the file and reports progress up to 100%", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gw-"));
    const dest = join(dir, "sub", "f.bin");
    const progress: number[] = [];
    await downloadFile(`${base}/ok`, dest, { onProgress: (p) => progress.push(p) });
    expect((await readFile(dest)).equals(body)).toBe(true);
    expect(progress.at(-1)).toBe(1);
  });

  it("fails with a clear message on an HTTP error", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gw-"));
    await expect(downloadFile(`${base}/missing`, join(dir, "x"), {})).rejects.toThrow(/404/);
  });
});
