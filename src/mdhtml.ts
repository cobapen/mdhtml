import fs from "node:fs";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import path, { resolve } from "node:path";
import { CMarkdown } from "@cobapen/markdown";
import chokidar, { ChokidarOptions } from "chokidar";
import { minimatch } from "minimatch";
import { extractFrontmatter } from "./frontmatter.js";
import { DirPath, FilePath, PathResolver, PathUtils, ResolvedPath } from "./pathutil.js";
import { HtmlTemplate, TemplateProvider, TemplateVars } from "./template.js";

type PrintFn = (...args: unknown[]) => void;

export class MdHtmlError extends Error {}

export interface Options {
  quiet: boolean,       // Suppress non-error messages
  stdout: boolean,      // Print output to stdout
  clean: boolean,       // Clear dst folder before conversion
  math?: string,        // Math stylesheet path (if supported)
  mathFontUrl?: string, // URL to te math font
  ignore?: string[],    // Ignore patterns (glob/path) for directory conversion
}

const defaultOptions: Options = {
  quiet: false,
  stdout: false,
  clean: false,
  math: undefined,
  ignore: [],
};

const watchOptionsBase: ChokidarOptions = {
  persistent: true,
  ignoreInitial: true,
  awaitWriteFinish: {
    stabilityThreshold: 500,
  }
};

enum RunMode {
  FileConv,
  DirConv
};

/**
 * Markdown to HTML converter. Also works as a document generator.
 *  
 * If input is file, the conversion mode is "single file mode".
 * If input is directory, the conversion mode is "directory mode".
 * 
 * A conversion may create additional asset files. If math option is ON,
 * math-css is generated. + If the template accepts `mathcss`, math-css is 
 * embedded into the output HTML.
 * 
 */
export class MdHtmlConverter {
  #options: Options;
  #renderer: MdHtmlRenderer;
  #tmplProvider: TemplateProvider;
  #pathResolver: PathResolver;
  #printFn: PrintFn;
  #mathcache: string = "";

  static readonly #minimatchOptions = {
    dot: true,
    nocase: true,
    matchBase: true,
  } as const;

  constructor(args?: Partial<Options>) {
    this.#options = { ...defaultOptions, ...args };
    this.#tmplProvider = new TemplateProvider();
    this.#pathResolver = new PathResolver();
    this.#printFn = this.#options.quiet ? () => {} : console.log;
    
    const md = new CMarkdown({
      math: {
        fontURL: this.#options.mathFontUrl,
      }
    });
    this.#renderer = new MdHtmlRenderer(md, this.#pathResolver);
  }

  /**
   * Convert markdown to HTML.
   * 
   * If input is file, the conversion mode is "single file mode".
   * If input is directory, the conversion mode is "directory mode".
   * 
   * @param input     conversion source
   * @param output    conversion dest.
   * @param template  template to use
   */
  async convert(input: string, output?: string, template?: string): Promise<void> {
    this.#checkArgs(input, output, template);
    ({input, output, template} = this.#normArgs(input, output, template));

    const inputPath = PathUtils.open(input);
    const tmpl = await this.#tmplProvider.resolveTemplate(template);
    this.#checkTemplate(tmpl);
    
    if (inputPath.kind === "file") {
      const outputFile = FilePath.new(output);
      await this.#convertSingle(inputPath, outputFile, tmpl);
    }
    else if (inputPath.kind === "dir") {
      const outputDir = DirPath.new(output);
      await this.#convertDir(inputPath, outputDir, tmpl);
    }
  }


  /**
   * Watch to convert markdown.
   * 
   * Watch mode continuously triggers conversion by monitoring source file change.
   * This includes the template file as well.
   * 
   * @param input     conversion source
   * @param output    conversion dest.
   * @param template  template to use
   */
  async watch(input: string, output?: string, template?: string): Promise<void> {
    this.#checkArgs(input, output, template);
    ({input, output, template} = this.#normArgs(input, output, template));

    const inputPath = PathUtils.open(input);

    if (inputPath.kind === "file") {
      const outputFile = FilePath.new(output);
      await this.#watchSingle(inputPath, outputFile, template);
    }
    else if (inputPath.kind === "dir") {
      const outputDir = DirPath.new(output);
      await this.#watchDir(inputPath, outputDir, template);
    }
  }


  /**
   * Convert single file.
   * 
   * In a single file conversion mode, one HTML file is generated.
   * The paths are relative from the working directory (cwd).
   * 
   * @param input       markdown file path
   * @param output      output html file path
   * @param template    HTML template to use
   */
  async #convertSingle(input: FilePath, output: FilePath, template: HtmlTemplate): Promise<void> {
    this.#pathResolver.configureForSingle();
    await this.#writeHtml(input, output, template);
    await this.#writeAssets();
  }

  /**
   * Convert all markdown files in the input directory.
   * 
   * In this mode, input must be a directory. Markdown files are converted to 
   * HTML, other files are copied without modified.
   * 
   * @param inputDir    input directory path
   * @param outputDir   output directory path
   * @param template    HTML template to use
   */
  async #convertDir(inputDir: DirPath, outputDir: DirPath, template: HtmlTemplate): Promise<void> {
    this.#pathResolver.configure(inputDir, outputDir);
    
    if (this.#options.clean) {
      await outputDir.clean();
    }

    const allFiles = await inputDir.readdir();
    const files = allFiles.filter(f => !this.#shouldIgnore(ResolvedPath.new(f.parentPath + "/" + f.name)));
    
    // If embed-mathcss is ON, prerender all markdown files and obtain a
    // full math css before transformation (2-pass render).
    if (this.#renderer.embedMathcssEnabled) {
      const promises = files.map(async file => {
        const filePath = FilePath.new(file.parentPath + "/" + file.name);
        if (PathUtils.compareFileExt(filePath.ext, ".md")) {
          await this.#writeHtml(filePath, undefined, template);
        }
      });
      for (const p of promises) {
        await p;
      }
    }

    // Transform (copy + convert) all files.
    const promises = files.map(async file => {
      const filePath = FilePath.new(file.parentPath + "/" + file.name);
      await this.#transform(filePath, template);
    });
    for (const p of promises) {
      await p;
    }

    await this.#writeAssets();
  }

  /**
   * Start watch mode for single file.
   * 
   * The method converts the file once, and start watching file change.
   * 
   * @param input     markdown file path
   * @param output    output html file path
   * @param template  template name
   */
  async #watchSingle(input: FilePath, output: FilePath, template: string): Promise<void> {
    const tmplFile = FilePath.new(template);
    const tmpl = await this.#tmplProvider.resolveTemplate(template);
    await this.#convertSingle(input, output, tmpl);

    const watchlist = [input.absPath];
    if (!this.#tmplProvider.isPredefined(template) && tmplFile.exists()) {
      watchlist.push(tmplFile.absPath);
    }
    
    const watcher = chokidar.watch(watchlist, watchOptionsBase);
    watcher.on("change", async (changedFile) => {
      try {
        const file = PathUtils.open(changedFile);
        if (PathUtils.isFilePath(file)) {
          await this.#convertSingle(file, output, tmpl);
        }
      }
      catch (err) {
        if (err instanceof Error) {
          console.error("Error: ", err.message);
        } else {
          console.error("Error: ", err);
        }
      }
    });
  }

  /**
   * Start watch mode.
   * 
   * The method convers all files first, then converts or copies the source
   * files that have changed.
   * 
   * @param inputDir     input directory
   * @param outputDir    output html directory
   * @param template  template to use
   */
  async #watchDir(inputDir: DirPath, outputDir: DirPath, template: string): Promise<void> {
    const tmplFile = FilePath.new(template);
    const tmpl = await this.#tmplProvider.resolveTemplate(template);
    await this.#convertDir(inputDir, outputDir, tmpl);

    const renderOnChange = async (filepath: string) => {
      const changedFile = FilePath.new(filepath);
      if (!this.#shouldIgnore(changedFile)) {
        await this.#transform(changedFile, tmpl);
        await this.#writeAssets();
      }
    };

    const onTemplateChange = async () => {
      const newTmpl = await this.#tmplProvider.resolveTemplate(template, { useCache: false});
      this.#checkTemplate(newTmpl);
      this.#mathcache = "";
      await this.#convertDir(inputDir, outputDir, newTmpl);
    };

    const watchlist = [inputDir.absPath];
    if (!this.#tmplProvider.isPredefined(template) && tmplFile.exists()) {
      watchlist.push(tmplFile.absPath);
    }

    const shouldIgnore = (p: string): boolean => {
      if (p === tmplFile.absPath)
        return false;
      else
        return this.#shouldIgnore(ResolvedPath.new(p));
    };

    const ignored = (this.#options.ignore && this.#options.ignore.length > 0)
      ? shouldIgnore
      : undefined;

    const watcher = chokidar.watch(watchlist, {
      ...watchOptionsBase,
      ignored,
    });

    watcher
      .on("add", async filePath => {
        await renderOnChange(filePath);
      })
      .on("change", async filePath => {
        if (filePath === tmplFile.absPath) {
          await onTemplateChange();
        } else {
          await renderOnChange(filePath);
        }
      });

    this.#print(`Watch started: ${inputDir}`);
  }

  /**
   * Return file conversion or directory conversion.
   */
  static #getRunMode(input: string): RunMode {
    const inputPath = PathUtils.open(input);
    return (inputPath.kind === "file")
      ? RunMode.FileConv
      : RunMode.DirConv;
  }


  /** Set default values for undefined/invalid user inputs. */
  #normArgs(input: string, output?: string, template?: string) {
    // Output can be omitted in file mode (a.xx => a.html)
    if (!isValid(output)) {
      if (MdHtmlConverter.#getRunMode(input) === RunMode.FileConv) {
        output = PathResolver.defaultOutput(input);
      } else {
        output = "";
      }
    }
    // Use default template 
    if (!isValid(template)) {
      template = TemplateProvider.defaultTemplateName;
    }
    return { input, output, template };
  }

  /** Check user input arguments. */
  #checkArgs(input: string, output?: string, template?: string) {
    this.#checkDstPath(input, output);
    this.#checkTemplateName(template);
  }

  /**
   * Check dstPath argument.
   * 
   * Possible values are UNDEF, VALID or INVALID.
   * In file conversion mode, --output option can be omitted (uses input filename).
   * However when it is specified, it must be a valid path.
   * (--stdout will override the settings and makes output go to stdout)
   * 
   * In dir conversion mode, output cannot be omitted. 
   *
   * mode  --output    
   * File  Undef     File
   * File  Invalid   ERR
   * File  Valid     File
   * 
   * Dir   Undef     ERR
   * Dir   Invalid   ERR
   * Dir   Valid     OK
   */
  #checkDstPath(input: string, output?: string) {
    const mode = MdHtmlConverter.#getRunMode(input);
    if (mode === RunMode.FileConv) {
      if (isEmpty(output)) {
        throw new MdHtmlError("output file cannot be empty");
      }
    }
    else if (mode === RunMode.DirConv) {
      if (!isValid(output)) {
        throw new MdHtmlError("output dir is not specified");
      }
      if (resolve(input) === resolve(output)) {
        throw new MdHtmlError("input and output dir is same");
      }
      if (this.#options.stdout === true) {
        throw new MdHtmlError("--stdout cannot be used when input is directory");
      }
    }
  }

  #checkTemplateName(name?: string) {
    if (isEmpty(name)) {
      throw new MdHtmlError("template name cannot be empty");
    }
    else if (isValid(name)) {
      if (this.#tmplProvider.isPredefined(name)) {
        return; // resolved
      }
      if (!FilePath.new(name).exists()) {
        throw new MdHtmlError(`template not found: ${name}`);
      }
    }
  }

  #checkTemplate(tmpl: HtmlTemplate) {
    if (this.#options.math === undefined && tmpl.accepts("mathcss")) {
      this.#renderer.embedMathcssEnabled = true;
    } else {
      this.#renderer.embedMathcssEnabled = false;
    }
  }

  #shouldIgnore(rp: ResolvedPath): boolean {
    const patterns = this.#options.ignore;
    if (!patterns || patterns.length === 0) {
      return false;
    }

    const inDir = this.#pathResolver.inputDir;
    const rel = path.relative(inDir.absPath, rp.absPath).replace(/\\/g, "/");
    const abs = rp.absPath.replace(/\\/g, "/");
    const base = rp.basename;

    for (const pattern of patterns) {
      if (!pattern || typeof pattern !== "string") continue;
      if (
        minimatch(rel, pattern, MdHtmlConverter.#minimatchOptions) ||
        minimatch(abs, pattern, MdHtmlConverter.#minimatchOptions) ||
        minimatch(base, pattern, MdHtmlConverter.#minimatchOptions)
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * (Private) convert markdown file to HTML file using the template.
   * 
   * @param input     source file
   * @param output    destination file (null for no-output)
   * @param template  template
   */
  async #writeHtml(input: FilePath, output: FilePath|undefined, template: HtmlTemplate): Promise<void> {
    const content = await readFile(input.absPath, "utf-8");
    const html = this.#renderer.renderPage(content, template, input);
    if (output === undefined) {
      // no output
    }
    else if (this.#options.stdout === true) {
      console.log(html);
    }
    else {
      await output.parent.mkdir();
      await writeFile(output.absPath, html);
      this.#printPath("wrote:", output);
    }
  }

  /**
   * (Private) transform file from SRC to DST. Non-markdown file is copied.
   */
  async #transform(file: FilePath, template: HtmlTemplate): Promise<void> {
    const inDir = this.#pathResolver.inputDir;
    const outDir = this.#pathResolver.outputDir;
    const relPath = file.getPath(inDir);

    if (PathUtils.compareFileExt(file.ext, ".md")) {
      const outputPath = FilePath.new(relPath.replace(/\.md$/i, ".html"), outDir);
      await this.#writeHtml(file, outputPath, template);

    }
    else if (file.isFile()) {
      const outputPath = FilePath.new(relPath, outDir);
      await outputPath.parent.mkdir();
      await copyFile(file.absPath, outputPath.absPath, fs.constants.COPYFILE_FICLONE);
      this.#printPath("copied:", outputPath);
    }
  }

  /**
   * (Private) generate asset files.
   */
  async #writeAssets(): Promise<void> {
    if (this.#options.math) {
      const mathcss = this.#renderer.getMathcss();
      if (this.#mathcache !== mathcss) {
        const dstPath = this.#pathResolver.relativeFromOutput(this.#options.math);
        await writeFile(dstPath.absPath, mathcss);
        this.#printPath("wrote:", dstPath);
        this.#mathcache = mathcss;
      }
    }
  }

  #print(...args: unknown[]) {
    this.#printFn(...args);
  }

  #printPath(msg: string, file: FilePath, refDir: DirPath = this.#pathResolver.outputDir): void {
    const relPath = file.getPath(refDir);
    const path = relPath.startsWith("..") ? file.absPath : relPath;
    this.#print(msg, path);
  }
}


// ========================================================================

export class MdHtmlRenderer {

  protected readonly _engine: CMarkdown;
  protected readonly _pathResolver: PathResolver;
  protected _embedMathcss: boolean;

  constructor(engine: CMarkdown, pathResolver: PathResolver) {
    this._engine = engine;
    this._pathResolver = pathResolver;
    this._embedMathcss = false;
  }

  get embedMathcssEnabled(): boolean { return this._embedMathcss;}
  set embedMathcssEnabled(value: boolean) { this._embedMathcss = value; }

  renderPage(md: string, template: HtmlTemplate, file: FilePath): string {
    // -- Extract frontmatter
    const { meta, body } = extractFrontmatter(md);

    // -- Render markdown
    let html = this._engine.render(body);

    // -- Prepare variables
    const title = (typeof meta.title === "string" && isValid(meta.title)) ? meta.title : "";
    
    const vars: TemplateVars = {
      ...meta,
      title,
      date: new Date(Date.now()),
    };

    // Embed mathcss - 
    if (this.embedMathcssEnabled && html.includes("<mjx-")) {
      vars["mathcss"] = this.getMathcss();
    }

    for (const v of template.varsList) {
      if (!(v.name in vars)) {
        vars[v.name] = "";
      }
    }

    // -- Render HTML template
    html = template.render(html, vars);

    // -- Replace HTML rootRelative Links
    html = this.replaceHtmlLinks(html, file);
    return html;
  }

  getMathcss(): string {
    return this._engine.mathcss().replace(/\n*$/, ""); // bug? remove empty lines at end of file
  }

  replaceHtmlLinks(html: string, file: FilePath): string {
    const attrs = [
      "href", "src", "action", "formaction", "poster", "cite", "data",
      "manifest", "srcset", "imgsrcset", "ping", "content", "usemap"
    ].join("|");
    
    const regex = new RegExp(`(${attrs})\\s*=\\s*["']([^"']+)["']`, "g");
    const absMarker = "@/";

    const replaceLink = (link: string) =>{
      if (link.startsWith(absMarker)) {
        const target = this._pathResolver.relativeFromInput(link.substring(2));
        return target.getPath(file.parent).replace(/\\/g, "/");
      } else {
        return link;
      }
    };

    return html.replace(regex, (match, attr: string, value: string) => {
      if (attr === "srcset" || attr === "imgsrcset") {
        const replaced = value.split(",")
          .map(part => part
            .split(" ")
            .map(text => text.startsWith(absMarker) ? replaceLink(text) : text)
            .join(" "))
          .join(",");
        
        return `${attr}="${replaced}"`;
      }
      else if (value.startsWith(absMarker)) {
        return `${attr}="${replaceLink(value)}"`;
      }
      return match;
    });
  }
}


/**
 * Check if string is valid (non-empty).
 */
function isValid(value: string|undefined): value is string {
  return value !== undefined && value.trim().length > 0;
}

/**
 * Check if string is empty after trimmed.
 */
function isEmpty(value?: string): value is string {
  return value !== undefined && value.trim().length === 0;
}