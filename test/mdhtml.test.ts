/**
 * mdhtml basic conversion tests
 * 
 * This file covers main features of what mdhtml can do.
 * edge cases are not tested here.
 * 
 */
import chokidar from "chokidar";
import { vol } from "memfs";
import { afterEach, beforeEach, describe, expect, vi } from "vitest";
import { MdHtmlError } from "../src/mdhtml.js";
import { convIt, expectConvertLogPrinted, expectFileContents, expectFileExists, expectFileToContain, expectStdOutLines, expectWatchCalled } from "./test-utils.js";


vi.mock("node:fs", () => vi.importActual("./_mocks/fs.cjs"));
vi.mock("node:fs/promises", () => vi.importActual("./_mocks/fs/promises.cjs"));
vi.mock("chokidar", () => vi.importActual("./_mocks/chokidar.js"));

describe("mdhtml basic feature tests", { concurrent: false }, () => {

  beforeEach(async () => {
    vol.reset();
    vi.mocked(chokidar.watch).mockClear();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => vi.restoreAllMocks());

  // ======================================================================
  describe("input", () => {
    convIt({
      name: "convert file",
      files: { "file.md": "Hello World" },
      input: "file.md",
      verify: [
        expectFileExists("file.html"),
        expectFileToContain("file.html", "<p>Hello World</p>"),
        expectStdOutLines(1),
        expectConvertLogPrinted("file.html")
      ]
    });
    convIt({
      name: "convert directory",
      files: { "dir/file.md": "Hello World" },
      input: "dir",
      output: "build",
      options: {
        template: {
          file: "/absTemplate.html",
        }
      },
      verify: [
        expectFileExists("build/file.html"),
        expectFileToContain("build/file.html", "<p>Hello World</p>"),
        expectStdOutLines(3),
        expectConvertLogPrinted("file.html")
      ]
    });
  });

  // ======================================================================
  describe("output", () => {
    convIt({
      name: "is defined (file)",
      files: { "file.md": "Hello World" },
      input: "file.md",
      output: "file.ooo.html",
      verify: [
        expectFileExists("file.ooo.html"),
        expectFileToContain("file.ooo.html", "<p>Hello World</p>"),
        expectStdOutLines(1),
        expectConvertLogPrinted("file.ooo.html")
      ]
    });
    convIt({
      name: "is defined (dir)",
      files: { "dir/file.md": "Hello World" },
      input: "dir",
      output: "output",
      verify: [
        expectFileExists("output/file.html"),
        expectFileToContain("output/file.html", "<p>Hello World</p>"),
        expectStdOutLines(3),
        expectConvertLogPrinted("file.html"),
      ]
    });
    convIt({
      name: "is unset (file)",
      files: { "file.md": "Hello World" },
      input: "file.md",
      verify: [
        expectFileExists("file.html"),
        expectFileToContain("file.html", "<p>Hello World</p>"),
        expectStdOutLines(1),
        expectConvertLogPrinted("file.html")
      ]
    });
    convIt({
      name: "is unset (dir)",
      files: { "dir/file.md": "Hello World" },
      input: "dir",
      error: new MdHtmlError("output dir is not specified")
    });
  });
  
  // ======================================================================
  describe("template", () => {
    describe("file resolution", () => {
      convIt({
        name: "is defined",
        files: { "file.md": "Hello World" },
        input: "file.md",
        options: { template: { file: "/absTemplate.html" } },
        verify: [expectFileToContain("file.html", "abs:<p>Hello World</p>")]
      });
      convIt({
        name: "undefined (use default)",
        files: { "file.md": "Hello World" },
        input: "file.md",
        verify: [
          expectFileToContain("file.html", "<!DOCTYPE html>"),
          expectFileToContain("file.html", "<style>"),
          expectFileToContain("file.html", "<p>Hello World</p>")
        ]
      });
      convIt({
        name: "use preset",
        files: { "file.md": "Hello World" },
        input: "file.md",
        options: { 
          template: { file: "plain" }
        },
        verify: [
          expectFileContents("file.html", contents => {
            expect(contents).toContain("<!DOCTYPE html>");
            expect(contents).toContain("<p>Hello World</p>");
            expect(contents).not.toContain("<style>");
          })
        ]
      });
      convIt({
        name: "change template directory",
        files: {
          "file.md": "Hello World",
          "layouts/template.html": "<main>{{{content}}}</main>"
        },
        input: "file.md",
        options: { 
          template: { 
            file: "template.html", 
            directory: "layouts"
          }
        },
        verify: [expectFileToContain("file.html", "<main><p>Hello World</p>")]
      });
      convIt({
        name: "file selects template",
        files: {
          "input/fileA.md": "---\ntemplate: sub.html\n---\nHello World",
          "input/fileB.md": "Hello World",
          "input/fileC.md": "---\nlayout: sub.html\n---\nHello World"
        },
        input: "input",
        output: "build",
        options: {
          template: { 
            file: "index.html",
            directory: "templates"
          }
        },
        verify: [
          expectFileToContain("build/fileA.html", "sub:"),
          expectFileToContain("build/fileB.html", "index:"),
          expectFileToContain("build/fileC.html", "sub:")
        ]
      });
    });
    describe("rendering", () => {
      convIt({
        name: "renders HTML",
        files: { "file.md": "Hello **World**" },
        input: "file.md",
        options: { template: { file: "template.html" } },
        verify: [expectFileToContain("file.html", "<p>Hello <strong>World</strong></p>")]
      });
      convIt({
        name: "renders metadata",
        files: { "file.md": "---\ntitle: Page title\n---\nHello World" },
        input: "file.md",
        options: { template: { file: "plain" } },
        verify: [expectFileToContain("file.html", "<title>Page title</title>")]
      });
      convIt({
        name: "renders global metadata",
        files: { "file.md": "Hello World" },
        input: "file.md",
        options: { template: { file: "plain" }, meta: { title: "Site title" } },
        verify: [expectFileToContain("file.html", "<title>Site title</title>")]
      });
    });
  });

  // ======================================================================
  describe("clean", () => {
    convIt({
      name: "clean removes folder",
      files: { 
        "dir/file.md": "Hello World", 
        "build/stale/old.html": "Old output"
      },
      input: "dir",
      output: "build",
      options: { clean: true },
      verify: [
        expectFileExists("build/stale", false),
        expectFileToContain("build/file.html", "<p>Hello World</p>")
      ]
    });
  });

  // ======================================================================
  describe("filter/ignore", () => {
    convIt({
      name: "filter selects input files",
      files: { 
        "dir/keep.md": "Keep", 
        "dir/skip.md": "Skip"
      },
      input: "dir",
      output: "build",
      options: { filter: ["keep*.md"] },
      verify: [
        expectFileExists("build/keep.html"),
        expectFileExists("build/skip.html", false)
      ]
    });
    convIt({
      name: "ignore excludes input files",
      files: { 
        "dir/keep.md": "Keep",
        "dir/skip.md": "Skip"
      },
      input: "dir",
      output: "build",
      options: { ignore: ["skip*.md"] },
      verify: [
        expectFileExists("build/keep.html"),
        expectFileExists("build/skip.html", false)
      ]
    });
  });

  // ======================================================================
  describe("math option", () => {
    convIt({
      name: "if mathcss is set, emits mathcss (file)",
      files: { "file.md": "$$\nx^2\n$$" },
      input: "file.md",
      options: { 
        markdown: { mathcss: "math.css" }, 
      },
      verify: [
        expectFileToContain("math.css", "mjx-container"),
        expectFileToContain("file.html", "<mjx-container"),
        expectStdOutLines(2),
      ]
    });
    convIt({
      name: "if mathcss is set, emits mathcss (dir)",
      files: { "dir/file.md": "$$\nx^2\n$$" },
      input: "dir",
      output: "build",
      options: { 
        markdown: { mathcss: "math.css" }, 
        template: { file: "plain" }
      },
      verify: [
        expectFileToContain("build/math.css", "mjx-container"),
        expectFileToContain("build/file.html", "<mjx-container"),
        expectStdOutLines(4),
      ]
    });
    convIt({
      // template supports embeddedMathcss + mathcss is unset + input uses math.
      name: "mathcss embedded in html",
      files: {
        "file.md": "$$\nx^2\n$$",
        "math-template.html": "<style>{{{mathcss}}}</style>{{{content}}}"
      },
      input: "file.md",
      options: { template: { file: "math-template.html" } },
      verify: [
        expectStdOutLines(1),
        expectFileContents("file.html", contents => {
          expect(contents).toMatch(/<style>[^<]*mjx-container[^<]*<\/style>/);
          expect(contents).toContain("<mjx-container");
        })
      ]
    });
    convIt({
      name: "mathcss not embedded in html (file don't use math)",
      files: {
        "file.md": "Hello",
        "math-template.html": "<style>{{{mathcss}}}</style>{{{content}}}"
      },
      input: "file.md",
      options: { template: { file: "math-template.html" } },
      verify: [
        expectStdOutLines(1),
        expectFileContents("file.html", contents => {
          expect(contents).toContain("Hello");
          expect(contents).not.toMatch(/<style>[^<]*mjx-container[^<]*<\/style>/);
          expect(contents).not.toContain("<mjx-container");
        })
      ]
    });
  });

  // ======================================================================
  describe("watch option", () => {
    convIt({
      name: "watch mode monitors file",
      files: { "file.md": "Hello World" },
      input: "file.md",
      options: { watch: true },
      verify: [
        expectFileExists("file.html"), 
        expectWatchCalled("file.md")
      ]
    });
    convIt({
      name: "watch mode monitors dir",
      files: { "dir/file.md": "Hello World" },
      input: "dir",
      output: "build",
      options: { watch: true },
      verify: [
        expectFileExists("build/file.html"), 
        expectWatchCalled("dir")
      ]
    });
  });
}); 



