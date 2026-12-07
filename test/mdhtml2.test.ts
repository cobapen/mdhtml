import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MdHtmlApp } from "../src/mdhtml.js";

const cli = fileURLToPath(new URL("../dist/index.js", import.meta.url));

let cwd: string;
let input: string;
let output: string;

beforeEach(async () => {
  cwd = await mkdtemp(path.join(tmpdir(), "mdhtml2-test-"));
  input = path.join(cwd, "source");
  output = path.join(cwd, "output");
  await mkdir(input);
  await writeFile(path.join(input, "index.md"), "# Example page");
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

describe("JavaScript and TypeScript configuration", () => {
  it.each([
    ["js", "const output"],
    ["ts", "const output: string"],
  ])("loads %s configuration from disk", async (extension, declaration) => {
    const config = path.join(cwd, `config.${extension}`);
    await writeFile(path.join(cwd, "package.json"), "{\"type\":\"module\"}");
    await writeFile(config, `${declaration} = ${JSON.stringify(output)}; export default { input: ${JSON.stringify(input)}, output };`);
    await MdHtmlApp.runFromCLI(undefined, { config, quiet: true });
    expect(await readFile(path.join(output, "index.html"), "utf8")).toContain("Example page");
  });
});

describe.skipIf(!existsSync(cli))("built CLI", () => {
  function run(directory: string, ...args: string[]) {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: directory, encoding: "utf8", timeout: 10_000 });
    if (result.error) throw result.error;
    return result;
  }

  it.each([
    [[], "index.html"],
    [["-o", "result/aaa.html"], "result/aaa.html"],
  ])("converts a Markdown file to %j (%s)", async (args, destination) => {
    const result = run(cwd, "source/index.md", ...args);
    expect(result.status, result.stderr).toBe(0);
    expect(await readFile(path.join(cwd, destination), "utf8")).toMatch(/<h1\b[^>]*>Example page<\/h1>/);
    await expect(readFile(path.join(cwd, "aaa.html"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("converts a directory with repeated filters and copies a matching asset", async () => {
    await writeFile(path.join(input, "asset.txt"), "asset");
    await writeFile(path.join(input, "skip.md"), "# Skip");
    const result = run(cwd, "source", "--output", "output", "--filter", "index.md", "--filter", "asset.txt", "--quiet");
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe("");
    expect(await readFile(path.join(output, "index.html"), "utf8")).toMatch(/<h1\b[^>]*>Example page<\/h1>/);
    expect(await readFile(path.join(output, "asset.txt"), "utf8")).toBe("asset");
    await expect(readFile(path.join(output, "skip.html"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it.each([".", ".."]) ("rejects --clean when output is %s relative to the working directory", async (destination) => {
    const workingDir = path.join(cwd, "work", "nested");
    await mkdir(workingDir, { recursive: true });
    const marker = path.join(workingDir, "keep.txt");
    await writeFile(marker, "keep");
    const result = run(workingDir, input, "-o", destination, "--clean");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("cannot use --clean when output contains current directory");
    expect(await readFile(marker, "utf8")).toBe("keep");
  });
});
