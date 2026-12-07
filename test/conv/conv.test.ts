import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import { join, resolve } from "node:path";
import chokidar from "chokidar";
import { DirectoryJSON, vol, Volume } from "memfs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CliOptions } from "../../src/config.js";
import { MdHtmlApp, MdHtmlError } from "../../src/mdhtml.js";

vi.mock("node:fs", () => vi.importActual("../_mocks/fs.cjs"));
vi.mock("node:fs/promises", () => vi.importActual("../_mocks/fs/promises.cjs"));
vi.mock("chokidar", () => vi.importActual("../_mocks/chokidar.js"));

const fpath = {
  file_md:"file.md",
  file_html: "file.html",
  test_md: "test.md",
  test_html: "test.html",
  input_dir: "input",
  child_dir: "input/child",
  template_html:"template.html",
  abs_file_md:"/test/absFile.md",
  abs_template_html:"/test/absTemplate.html",
  output: "output",
  output_html: "output.html",
  output_xxx: "output.xxx",
};

const fpath2 = {
  file: {
    path: "file.md",
    dst: "file.html",
    content: "{{{content}}}",
  }
};


describe("Conversion Tests", { concurrent: false }, () => {
  beforeEach(async () => {
    vol.reset();

    const structure = {
      [fpath.file_md]: "This is file",
      [fpath.template_html]: "{{{content}}}",
      [fpath.abs_file_md]: "abyss",
      [fpath.abs_template_html]: "abs:{{{content}}}",
      [join(fpath.input_dir, fpath.file_md)]: "Hello World!",
      [join(fpath.input_dir, fpath.test_md)]: "This is test",
    } satisfies DirectoryJSON;

    // node:process is not mocked, so currentDir initially not exist in memfs.
    vol.fromJSON(structure, process.cwd());

    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => vi.restoreAllMocks());

  type Verifier = () => Promise<void> | void;
  type ValidateFn<T> = (value: T) => void;

  type TestPatterns = {
    name: string,
    input?: string,
    output?: string,
    template?: string,
    options?: CliOptions,
    setup?: Verifier,
    error?: string | Error,
    verify?: Verifier[],
  };

  function _expectVolume(cb: ValidateFn<Volume>): Verifier {
    return () => cb(vol);
  }

  function expectFileExists(filepath: string, exist: boolean = true): Verifier {
    return () => expect(existsSync(filepath)).toBe(exist);
  }

  function expectFileContents(filepath: string, expected: string|ValidateFn<string>): Verifier {
    return async () => {
      const contents = await fs.readFile(filepath, { encoding: "utf-8" });
      expected instanceof Function
        ? expected(contents)
        : expect(contents).toEqual(expected);
    };
  }

  function expectFileToContain(filepath: string, expected: string): Verifier {
    return async () => {
      const contents = await fs.readFile(filepath, { encoding: "utf-8" });
      expect(contents).toContain(expected);
    };
  }

  function expectStdOutLines(n: number): Verifier {
    return () => expect(console.log).toHaveBeenCalledTimes(n);
  }

  function expectConvertLogPrinted(filename: string, flag: boolean = true): Verifier {
    return () => {
      if (flag) {
        expect(console.log).toHaveBeenCalledWith("wrote:", filename);
      } else {
        expect(console.log).not.toHaveBeenCalledWith("wrote:", filename);
      }
    };
  }

  function _expectWatchCalled(input: string | string[]): Verifier {
    return () => {
      expect(chokidar.watch).toHaveBeenCalledWith(input, { persistent: true, ignoreInitial: true });
    };
  }
  
  /**
   * Test Patterns
   * 
   * mdhtml <input> --output <output> --template <template> [+other options]
   * mdhtml --config <config-file> [+other options]
   * 
   * <input>
   * - input is file
   * - input is dir
   * 
   * <input-path>
   * - file.md    (file)
   * - /file.md   (file, absPath)
   * - input      (dir)
   * - /input     (dir, absPath)
   * 
   * <string-pattern>
   * - ascii alpha-num only
   * - ascii with-symbols
   * - ascii with space
   * - ascii with escape letters (regex)
   * - unicode utf-8
   * - unicode utf-8 invalid
   * - unicode utf-16
   * - unicode utf-16 invalid
   * - unicode utf-32
   * - unicode utf-32 invalid
   * 
   * <output>
   * - defined
   * - unset
   * - file-like in dir-mode (with ext)
   * - dir-like in file-mode (no ext)
   * 
   * <output-path>
   * - output     (file)
   * - output.x   (file)
   * - /output.x  (file, absPath)
   * - output     (dir)
   * - output.x   (dir)
   * - /output.x  (dir, absPath)
   * - none       
   * - collide    (already exists as invalid type)
   * 
   * <template>
   * - unset (use default)
   * - defined (exist)
   * - defined (no exist)
   * 
   * <template-path>
   * - name     (embed)
   * - path     (file)
   * - /path    (file, absPath)
   * - @/path   (file, underDir)
   * - none     (use default)
   * - not-found
   * 
   * <template-dir>
   * - unset (current)
   * - defined (exist)
   * 
   * <template-meta>
   * - file meta is used
   * - specify template by meta
   * - global meta (config)
   * - file meta overrides global
   * - embbed mathcss
   * 
   * <clean>
   * - in file mode
   * - in dir mode
   * - output owns current dir
   * - output owns upper upper
   * - output owns input
   * 
   * <filter>
   * - filter include files (glob)
   * - ignore exclude files (glob)
   * 
   * <math>
   * - set or unset
   * - template have embedded-mathcss (or not)
   * - source have mathjax node (or not)
   * - :full option
   * 
   * <watch>
   * - disabled
   * - update file to generate 1
   * - update math to generate 2 (with --math)
   * - update template to re-render
   * - update option to re-render
   * 
   * 
   */
  const convertedFile = join(fpath.output, fpath.file_html);
  const nonMathFile = join(fpath.output, fpath.test_html);
  const cleanMarker = join(fpath.output, "keep.txt");
  const templateInOutput = join(fpath.output, fpath.template_html);
  const defaultPresetFile = join("default-preset", fpath.file_html);
  const mathFontUrl = "https://example.test/fonts";

  function writeMathSource() {
    return fs.writeFile(join(fpath.input_dir, fpath.file_md), "$x$");
  }

  async function seedOutput() {
    await fs.mkdir(fpath.output);
    await fs.writeFile(cleanMarker, "keep");
  }

  function buildDefaultPreset() {
    return MdHtmlApp.runFromCLI(fpath.input_dir, { output: "default-preset" });
  }

  const testPatterns: TestPatterns[] = [
    {
      name: "single file with output unspecified",
      input: fpath.file_md,
      template: fpath.template_html,
      verify: [
        expectFileExists(fpath.file_html),
        expectConvertLogPrinted(fpath.file_html),
      ]
    },
    {
      name: "single file with output (no ext)",
      input: fpath.file_md,
      output: fpath.output,
      template: undefined,
      verify: [
        expectFileExists(fpath.output),
        expectConvertLogPrinted(fpath.output),
      ]
    },
    {
      name: "single file --> output.html",
      input: fpath.file_md,
      output: fpath.output_html,
      template: undefined,
      verify: [
        expectFileExists(fpath.output_html),
        expectConvertLogPrinted(fpath.output_html),
        expectFileContents(fpath.output_html, contents => expect(contents).toContain("<p>This is file</p>")),
      ]
    },
    {
      name: "single file --> output.xxx",
      input: fpath.file_md,
      output: fpath.output_xxx,
      template: undefined,
      verify: [
        expectFileExists(fpath.output_xxx),
        expectConvertLogPrinted(fpath.output_xxx),
      ]
    },
    {
      name: "single file --> /output.html (abs path)",
      input: fpath.file_md,
      output: "/xxx/output.html",
      template: undefined,
      verify: [
        expectFileExists(resolve("/xxx/output.html")),
        expectConvertLogPrinted(fpath.output_html),
      ]
    },
    {
      name: "single file --> file.html with template",
      input: fpath.file_md,
      output: fpath.file_html,
      template: fpath.template_html,
      verify: [
        expectFileExists(fpath.file_html),
        expectConvertLogPrinted(fpath.file_html),
        expectFileContents(fpath.file_html, "<p>This is file</p>\n"),
      ]
    },
    {
      name: "single file with template (absolute)",
      input: fpath.file_md,
      output: fpath.file_html,
      template: fpath.abs_template_html,
      verify: [
        expectFileExists(fpath.file_html),
        expectConvertLogPrinted(fpath.file_html),
        expectFileContents(fpath.file_html, "abs:<p>This is file</p>\n"),
      ]
    },
    {
      name: "single file with quiet mode",
      input: fpath.file_md,
      output: fpath.file_html,
      template: undefined,
      options: { quiet: true },
      verify: [
        expectFileExists(fpath.file_html),
        expectConvertLogPrinted(fpath.file_html, false),
        expectStdOutLines(0),
      ]
    },
    {
      name: "single file with math option",
      input: fpath.file_md,
      output: fpath.file_html,
      template: undefined,
      options: { math: "math.css" },
      verify: [
        expectFileExists(fpath.file_html),
        expectConvertLogPrinted(fpath.file_html),
        expectFileExists("math.css"),
        expectConvertLogPrinted("math.css"),
        expectStdOutLines(2),
      ]
    },
    {
      name: "single file, absolute output + math option",
      input: "/test/absFile.md",
      output: "/test2/output.txt",
      template: fpath.abs_template_html,
      options: { math: "math.css" /* math.css:full */ },
      verify: [
        expectFileExists("/test2/output.txt"),
        expectFileExists("/test2/math.css"),
      ],
    },
    // "input",
    // "input -q/--quiet",
    // "input -w/--watch",
    // "input --clean",
    // "input --math",
    // "input --math math.css",
    // "input --math math.css:full",
    {
      name: "input directory (no template)",
      input: fpath.input_dir,
      output: fpath.output,
      template: undefined,
      verify: [
        expectFileExists(resolve(fpath.output, fpath.test_html)),
        expectFileToContain(resolve(fpath.output, fpath.test_html), "<p>This is test</p>"),
        
      ]
    },
    {
      name: "input directory with ignore (skip test.md)",
      input: fpath.input_dir,
      output: fpath.output,
      template: undefined,
      options: { ignore: [fpath.test_md] },
      verify: [
        expectFileExists(resolve(fpath.output, fpath.test_html), false),
        expectFileExists(resolve(fpath.output, fpath.file_html)),
      ]
    },
    {
      name: "input directory with filter (include only test.md)",
      input: fpath.input_dir,
      output: fpath.output,
      options: { filter: [fpath.test_md] },
      verify: [
        expectFileExists(join(fpath.output, fpath.file_html), false),
        expectFileContents(join(fpath.output, fpath.test_html), contents => expect(contents).toContain("<p>This is test</p>")),
      ]
    },
    {
      name: "input directory with template",
      input: fpath.input_dir,
      output: fpath.output,
      template: fpath.template_html,
      verify: [
        expectFileExists("output/test.html"),
        expectFileContents("output/test.html", "<p>This is test</p>\n"),
      ]
    },
    // {
    //   name: "input directory with math option",
    //   input: fpath.subdir_name,
    //   output: fpath.output,
    //   template: undefined,
    //   options: { math: "math.css" },
    //   verify: [
    //     expectFileExists("output/_template.html"),
    //     expectFileExists("output/test.html"),
    //     expectFileExists("output/math.css"),
    //   ]
    // },
    // {
    //   name: "input directory with math option (full)",
    //   input: fpath.subdir_name,
    //   output: fpath.output,
    //   template: undefined,
    //   options: { math: "math.css:full" },
    //   verify: [
    //     expectFileExists("output/_template.html"),
    //     expectFileExists("output/test.html"),
    //     expectFileExists("output/math.css"),
    //   ]
    // }
    {
      name: "treats regex and replacement characters in filenames literally",
      input: "guide[1].md",
      output: "guide-$&.html",
      setup: () => fs.writeFile("guide[1].md", "# Special filename"),
      verify: [
        expectFileToContain("guide-$&.html", "Special filename")
      ],
    },
    { name: "rejects missing input", error: "<input> is not specified" },
    {
      name: "rejects directory input without an output",
      input: fpath.input_dir,
      error: "output dir is not specified",
    },
    {
      name: "preserves existing output files without --clean",
      input: fpath.input_dir,
      output: fpath.output,
      setup: seedOutput,
      verify: [
        expectFileToContain(cleanMarker, "keep"),
        expectFileToContain(convertedFile, "Hello World!"),
      ],
    },
    ...["default", "plain"].map((template): TestPatterns => ({
      name: `selects the ${template} preset explicitly`,
      input: fpath.input_dir,
      output: fpath.output,
      template,
      setup: buildDefaultPreset,
      verify: [async () => {
        const implicitDefault = await fs.readFile(defaultPresetFile, "utf8");
        const selected = await fs.readFile(convertedFile, "utf8");
        expect(implicitDefault).toContain("<!DOCTYPE html>");
        expect(selected).toContain("<!DOCTYPE html>");
        expect(selected).toContain("Hello World!");
        if (template === "default") expect(selected).toBe(implicitDefault);
        else expect(selected).not.toBe(implicitDefault);
      }],
    })),
    {
      name: "loads a file template from --template-dir",
      input: fpath.input_dir,
      output: fpath.output,
      template: fpath.template_html,
      options: { templateDir: "layouts" },
      setup: async () => {
        await fs.mkdir("layouts");
        await fs.writeFile(join("layouts", fpath.template_html), "<main>{{{content}}}</main>");
      },
      verify: [expectFileToContain(convertedFile, "<main><p>Hello World!</p>")],
    },
    {
      name: "does not convert or copy files matching --ignore",
      input: fpath.input_dir,
      output: fpath.output,
      options: { ignore: ["skip.*"] },
      setup: async () => {
        await fs.writeFile(join(fpath.input_dir, "skip.md"), "# Skip");
        await fs.writeFile(join(fpath.input_dir, "skip.txt"), "skip");
      },
      verify: [
        expectFileExists(convertedFile),
        expectFileExists(join(fpath.output, "skip.html"), false),
        expectFileExists(join(fpath.output, "skip.txt"), false),
      ],
    },
    ...[
      ["config.json", JSON.stringify({ input: fpath.input_dir, output: fpath.output })],
      ["config.yaml", `input: ${fpath.input_dir}\noutput: ${fpath.output}`],
    ].map(([config, contents]): TestPatterns => ({
      name: `gets input and output from ${config}`,
      options: { config },
      setup: () => fs.writeFile(config, contents),
      verify: [expectFileToContain(convertedFile, "Hello World!")],
    })),
    {
      name: "gives explicit CLI input and output precedence over config",
      input: fpath.input_dir,
      output: fpath.output,
      options: { config: "config.json" },
      setup: () => fs.writeFile("config.json", JSON.stringify({ input: "missing", output: "configured" })),
      verify: [
        expectFileToContain(convertedFile, "Hello World!"),
        expectFileExists("configured", false),
      ],
    },
    {
      name: "exposes config metadata and file frontmatter to the template",
      input: fpath.input_dir,
      output: fpath.output,
      options: { config: "config.json" },
      setup: async () => {
        await fs.writeFile("config.json", JSON.stringify({ template: fpath.template_html, meta: { site: "Docs" } }));
        await fs.writeFile(fpath.template_html, "<title>{{title}} | {{site}}</title>{{{content}}}");
        await fs.writeFile(join(fpath.input_dir, fpath.file_md), "---\ntitle: Guide\n---\n# Example page");
      },
      verify: [expectFileToContain(convertedFile, "<title>Guide | Docs</title>")],
    },
    {
      name: "converts nested Markdown, rewrites links, and copies assets",
      input: fpath.input_dir,
      output: fpath.output,
      options: { quiet: true },
      setup: async () => {
        await fs.mkdir(fpath.child_dir);
        await fs.writeFile(join(fpath.child_dir, "guide.md"), `# Hello\n\n[Home](@/${fpath.file_html})`);
        await fs.writeFile(join(fpath.input_dir, "asset.bin"), Buffer.from([0, 1, 255]));
      },
      verify: [
        expectFileToContain(join(fpath.output, "child", "guide.html"), "<h1"),
        expectFileToContain(join(fpath.output, "child", "guide.html"), `href="../${fpath.file_html}"`),
        async () => expect(await fs.readFile(join(fpath.output, "asset.bin"))).toEqual(Buffer.from([0, 1, 255])),
        expectStdOutLines(0),
      ],
    },
    ...([[true, "math.css"], ["css/math.css", "css/math.css"]] as const).map(([math, stylesheet]): TestPatterns => ({
      name: `emits math CSS at ${stylesheet}`,
      input: fpath.input_dir,
      output: fpath.output,
      options: { math, mathFontUrl },
      setup: writeMathSource,
      verify: [
        expectFileToContain(join(fpath.output, stylesheet), "mjx-container"),
        expectFileToContain(join(fpath.output, stylesheet), mathFontUrl)
      ],
    })),
    {
      name: "embeds math CSS only on pages that need it when --math is omitted",
      input: fpath.input_dir,
      output: fpath.output,
      setup: writeMathSource,
      verify: [
        expectFileContents(convertedFile, html => {
          expect(html).toContain("<mjx-container");
          expect(html).toMatch(/<style\b[^>]*>[^<]*mjx-container/);
        }),
        expectFileContents(nonMathFile, html => expect(html).not.toContain("mjx-container")),
        expectFileExists(join(fpath.output, "math.css"), false),
      ],
    },
    {
      name: "removes stale output files with --clean",
      input: fpath.input_dir,
      output: fpath.output,
      options: { clean: true },
      setup: seedOutput,
      verify: [
        expectFileExists(cleanMarker, false),
        expectFileContents(convertedFile, html => expect(html).toContain("Hello World!")),
      ],
    },
    {
      name: "rejects output nested within the input directory",
      input: fpath.input_dir,
      output: join(fpath.input_dir, "out"),
      options: { clean: true },
      error: "input dir contains output",
    },
    ...[false, true].map((templateExists): TestPatterns => ({
      name: `rejects --clean when the template is inside output (exists: ${templateExists})`,
      input: fpath.input_dir,
      output: fpath.output,
      template: templateInOutput,
      options: { clean: true },
      setup: async () => {
        await seedOutput();
        if (templateExists) await fs.writeFile(templateInOutput, "{{{content}}}");
      },
      error: "cannot clean output containing the template",
      verify: [expectFileContents(cleanMarker, "keep")],
    })),
    {
      name: "leaves missing templates outside the output to the renderer during --clean",
      input: fpath.input_dir,
      output: fpath.output,
      template: "missing.html",
      options: { clean: true },
      verify: [
        () => expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("Template file not found")),
        expectFileContents(convertedFile, html => expect(html).toContain("Hello World!")),
      ],
    },
    {
      name: "rejects clean mode for single-file input without removing existing output",
      input: fpath.file_md,
      output: fpath.file_html,
      options: { clean: true },
      setup: () => fs.writeFile(fpath.file_html, "keep"),
      error: new MdHtmlError("input must be a directory to use --clean"),
      verify: [expectFileContents(fpath.file_html, "keep")],
    },
  ];

  it.each(testPatterns)("$name", async ({ input, output, template, options, setup, error, verify = [] }) => {
    await setup?.();
    const conversion = MdHtmlApp.runFromCLI(input, {
      ...(output === undefined ? {} : { output }),
      ...(template === undefined ? {} : { template }),
      ...options,
    });
    if (error) await expect(conversion).rejects.toThrow(error);
    else await conversion;
    for (const check of verify) await check();
  });

  // it ("run twice and check dst folder is cleaned", async () => {
  //   const converter = createConverter({ clean: true });
  //   await converter.convert(fpath.subdir_name, fpath.output, "");
  //   await fs.writeFile("output/dummy.txt", "12345");
  //   await converter.convert(fpath.subdir_name, fpath.output, "");
  //   const verify = [
  //     expectFileExists("output/test.html"),
  //     expectFileExists("output/dummy.txt", false),
  //   ];
  //   for (const check of verify) {
  //     await check();
  //   }
  // });

  // it ("watch file", async () => {
  //   const converter = createConverter();
  //   await converter.watch(fpath.file_md, fpath.file_html, "");
  //   const verify = [
  //     expectFileExists(fpath.file_html),
  //     expectConvertLogPrinted(fpath.file_html),
  //     expectStdOutLines(1),  
  //     expectWatchCalled(resolve(fpath.file_md))
  //   ];
  //   for (const check of verify) {
  //     await check();
  //   }
  // });

  // it ("watch directory", async () => {
  //   const converter = createConverter();
  //   await converter.watch(fpath.subdir_name, fpath.output, fpath.template_html);
  //   const verify = [
  //     expectFileExists("output/_template.html"),
  //     expectFileExists("output/test.html"),
  //     expectStdOutLines(4),  
  //     expectConvertLogPrinted("output/test.html".replaceAll(/\//g, path.sep)),
  //     expectWatchCalled([path.resolve(fpath.subdir_name), fpath.template_html]),
  //   ];
  //   for (const check of verify) {
  //     await check();
  //   }
  // });

  it("sample", () => {
    expect(1 + 1).toBe(2);
  });
});

