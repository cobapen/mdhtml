import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

describe("directory CLI", () => {
  let root: string;
  let cli: string;
  let input: string;
  let output: string;

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "mdhtml2-test-"));
    cli = path.join(root, "cli.mjs");
    await build({
      entryPoints: ["src/index.ts"],
      outfile: cli,
      bundle: true,
      platform: "node",
      format: "esm",
      banner: { js: "import { createRequire } from \"node:module\"; const require = createRequire(import.meta.url);" },
      logLevel: "silent",
    });
  });

  beforeEach(async () => {
    input = await mkdtemp(path.join(root, "input-"));
    output = await mkdtemp(path.join(root, "output-"));
  });

  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  function run(...args: string[]) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
    if (result.error) throw result.error;
    return result;
  }

  it("converts nested markdown with metadata and template, copies assets, ignores files, and cleans", async () => {
    await mkdir(path.join(input, "nested"));
    await writeFile(path.join(input, "nested", "guide.MD"), "---\ntitle: Guide\ncontent: not the page\n---\n# Hello\n\n[Home](@/index.html)");
    await writeFile(path.join(input, "asset.bin"), Buffer.from([0, 1, 255]));
    await writeFile(path.join(input, "skip.tmp"), "ignored");
    await writeFile(path.join(output, "old.txt"), "old");
    const template = path.join(root, "template.html");
    await writeFile(template, "<title>{{title}}</title>{{{content}}}");

    const result = run(input, "-o", output, "-t", template, "--ignore", "*.tmp", "--clean", "--quiet");
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe("");
    const html = await readFile(path.join(output, "nested", "guide.html"), "utf8");
    expect(html).toContain("<title>Guide</title>");
    expect(html).toContain("<h1");
    expect(html).toContain("href=\"../index.html\"");
    expect(await readFile(path.join(output, "asset.bin"))).toEqual(Buffer.from([0, 1, 255]));
    await expect(readFile(path.join(output, "skip.tmp"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(path.join(output, "old.txt"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("generates math CSS and uses the selected preset", async () => {
    await writeFile(path.join(input, "index.md"), "# Test\n\n$x$");
    await writeFile(path.join(input, "raw.md"), "---\nlayout: none\n---\n# Raw");
    const result = run(input, "-o", output, "-t", "plain", "--math", "css/math.css", "--math-font-url", "https://example.test/fonts");
    expect(result.status, result.stderr).toBe(0);
    expect(await readFile(path.join(output, "index.html"), "utf8")).toContain("<!DOCTYPE html>");
    expect(await readFile(path.join(output, "raw.html"), "utf8")).not.toContain("<!DOCTYPE html>");
    expect(await readFile(path.join(output, "css", "math.css"), "utf8")).toContain("https://example.test/fonts");
  });

  it("embeds math CSS in the default layout", async () => {
    await writeFile(path.join(input, "index.md"), "$x$");
    const result = run(input, "-o", output);
    expect(result.status, result.stderr).toBe(0);
    const html = await readFile(path.join(output, "index.html"), "utf8");
    expect(html).toContain("<mjx-");
    expect(html).toContain("mjx-container");
  });

  it("does not clean when the input, template, or destination is invalid", async () => {
    const marker = path.join(output, "keep.txt");
    await writeFile(marker, "keep");
    const badTemplate = run(input, "-o", output, "--clean", "-t", path.join(root, "missing.html"));
    expect(badTemplate.status).not.toBe(0);
    expect(badTemplate.stderr).toContain("Template file not found");
    expect(await readFile(marker, "utf8")).toBe("keep");
    const nested = run(input, "-o", path.join(input, "out"), "--clean");
    expect(nested.status).not.toBe(0);
    expect(nested.stderr).toContain("input dir contains output");
    const file = path.join(input, "file.md");
    await writeFile(file, "# File");
    const single = run(file, "-o", output, "--clean");
    expect(single.status).not.toBe(0);
    expect(single.stderr).toContain("input must be a directory");
    expect(await readFile(marker, "utf8")).toBe("keep");
    const templateInOutput = path.join(output, "template.html");
    await writeFile(templateInOutput, "{{{content}}}");
    const cleanedTemplate = run(input, "-o", output, "--clean", "-t", templateInOutput);
    expect(cleanedTemplate.status).not.toBe(0);
    expect(cleanedTemplate.stderr).toContain("cannot clean output containing the template");
    expect(await readFile(marker, "utf8")).toBe("keep");
  });

  it("rejects unsupported modes and requires an output", () => {
    expect(run(input, "-o", output, "--watch").status).not.toBe(0);
    expect(run(input).stderr).toContain("output dir is not specified");
  });
});
