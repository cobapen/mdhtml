import { readFile } from "node:fs/promises";
import path, { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parse as parseYaml } from "yaml";
import { MdHtmlError } from "./mdhtml.js";
import { DirPath, FilePath, NPath } from "./pathutil.js";

type TemplateType = "js" | "hb"; 

export interface TemplateOptions {
  directory?: string,
  file: string;
  type: TemplateType;
  embedmathcss?: boolean
}

export interface MarkdownOptions {
  mathcss?: string;
  mathfont?: string;
}

export interface Metadata {
  [key: string]: unknown;
}

export interface CliOptions {
  output?: string
  template?: string
  templateDir?: string
  config?: string
  watch?: boolean,
  quiet?: boolean
  clean?: boolean
  ignore?: string[],
  filter?: string[]
  math?: string|true,
  mathFontUrl?: string
  stdout?: boolean
}

// Options for the MdHtml application.
// Expected user to customize.
export interface MdHtmlOptions {
  input?: string;
  output?: string
  template?: string | Partial<TemplateOptions>;
  clean?: boolean;
  quiet?: boolean;
  watch?: boolean;
  filter?: string | string[];
  ignore?: string | string[];
  markdown?: Partial<MarkdownOptions>;
  meta?: Metadata
  concurrent?: boolean;
}

// Narrowed down options with required fields
export interface BuildOptions extends MdHtmlOptions {
  input: string;
  output: string
  template?: TemplateOptions;
  clean: boolean;
  quiet: boolean;
  watch: boolean;
  concurrent: boolean;
  filter: string[];
  ignore: string[];
  markdown: MarkdownOptions;
  meta: Metadata
}

const confkeys: Record<keyof MdHtmlOptions, string> = {
  input: "input",
  output: "output",
  template: "template",
  clean: "clean",
  quiet: "quiet",
  watch: "watch",
  concurrent: "concurrent",
  filter: "filter",
  ignore: "ignore",
  markdown: "markdown",
  meta: "meta",
};

type JsonObject = { [key: string]: unknown };

export async function loadConfigFile(filename: string): Promise<MdHtmlOptions> {
  const configPath = path.resolve(filename);

  let config: Record<string, unknown>;
  const fileExt = path.extname(configPath).toLowerCase();
  try {
    if (/^\.(js|ts)$/.test(fileExt)) {
      config = await loadJsConfig(configPath);
    }
    else if (/^\.json$/.test(fileExt)) {
      const text = await readFile(configPath, "utf-8");
      config = loadJsonConfig(text);
    }
    else if (/^\.ya?ml$/.test(fileExt)) {
      const text = await readFile(configPath, "utf-8");
      config = loadYamlConfig(text);
    }
    else {
      const text = await readFile(configPath, "utf-8");
      config = loadUnknownConfig(text);
    }
  }
  catch (e) {
    throw new MdHtmlError(`Failed to load config file: ${filename}\n${e}`);
  }

  // FIX: this report do not check nested objects.
  const knownKeys = new Set(Object.values(confkeys));
  for (const key of Object.keys(config)) {
    if (!knownKeys.has(key)) {
      throw new MdHtmlError(`Unknown key "${key}" in config file`);
    }
  }

  return config as MdHtmlOptions;
}

function loadJsonConfig(text: string): JsonObject {
  return JSON.parse(text);
}

function loadYamlConfig(text: string): JsonObject {
  return parseYaml(text);
}

function loadUnknownConfig(text: string): JsonObject {
  try {
    return loadJsonConfig(text);
  } catch {
    return loadYamlConfig(text);
  }
}

async function loadJsConfig(path: string): Promise<JsonObject> {
  const module = await import(pathToFileURL(path).href) as { default?: JsonObject };
  if (module.default === undefined) {
    throw new MdHtmlError(`config file does not have an default export: ${path}`);
  }
  return module.default;
}

/**
 * Overwrite current configuration with CLI options.
 */
export function mergeCliOptions(current: MdHtmlOptions, input: string|undefined, cli: CliOptions): MdHtmlOptions {
  const conf = structuredClone(current);
  
  if (input)  conf.input = input;

  // cli options takes over preference
  for (const key of Object.keys(cli) as Array<keyof typeof cli>) {
    if (key === "output")         conf.output    = cli.output;
    else if (key === "watch")     conf.watch     = cli.watch;
    else if (key === "quiet")     conf.quiet     = cli.quiet;
    else if (key === "clean")     conf.clean     = cli.clean;
    else if (key === "ignore")    conf.ignore    = cli.ignore;
    else if (key === "filter")    conf.filter    = cli.filter;
    else if (key === "template") {
      conf.template = (typeof conf.template === "string")
        ? { file: cli.template }
        : { ...conf.template, file: cli.template };
    }
    else if (key === "templateDir") {
      conf.template = (typeof conf.template === "string")
        ? { directory: cli.templateDir, file: conf.template }
        : { ...conf.template, directory: cli.templateDir };
    }
    else if (key === "math") {
      conf.markdown ??= {};
      conf.markdown.mathcss = withOptionalValue(cli.math, defaultMathcss);
    }
    else if(key === "mathFontUrl") {
      conf.markdown ??= {};
      conf.markdown.mathfont = cli.mathFontUrl;
    }
    else if (key === "config") {}
    else if (key === "stdout") {}
    else {
      const _typecheck: never = key;
      throw new MdHtmlError(`unknown cli option ${key}`);
    }
  }
  return conf;
}

/**
 * Checks if options are valid, and return formatted options for the application.
 * @param options 
 * @returns 
 */
export function checkUserOptions(options: MdHtmlOptions): void {
  // these functions only work on strings. (value === undefined) always return false.
  const isValidStr = (value?: unknown): value is string => typeof value === "string" && value.trim().length > 0;

  if (!options.input) {
    throw new Error("<input> is not specified");
  }

  if (!isValidStr(options.output)) {
    // Set Default output
    //   FileMode:  path/to/input.md  ==>  input.html
    //   DirMode :  -- must be specified -- 
    const input = NPath.open(options.input);
    if (input.kind === "file") {
      options.output = input.stem + ".html";
    } else {
      throw new MdHtmlError("output dir is not specified");
    }
  }

  const input = NPath.open(options.input);
  if (options.clean && input.kind !== "dir") {
    throw new MdHtmlError("input must be a directory to use --clean");
  }
  if (input.kind === "dir") {
    if (resolve(options.input) === resolve(options.output)) {
      throw new MdHtmlError("input and output dir is same");
    }
    const inDir = DirPath.new(options.input);
    const outDir = DirPath.new(options.output);
    if (outDir.exists() && !outDir.isDir()) {
      throw new MdHtmlError("output path already exists as file");
    }
    if (inDir.contains(outDir)) {
      throw new MdHtmlError("input dir contains output");
    }
    if (options.clean) {
      if (outDir.contains(DirPath.cwd())) {
        throw new MdHtmlError("cannot use --clean when output contains current directory");
      }
      if (outDir.contains(inDir)) {
        throw new MdHtmlError("cannot use --clean when output contains input");
      }

      const template = typeof options.template === "string" ? { file: options.template } : options.template;
      const file = template?.file;
      if ((template?.type ?? defaultOptions.template.type) === "hb" && file?.trim()) {
        const templatePath = FilePath.new(resolve(template?.directory ?? process.cwd(), file));
        if (outDir.contains(templatePath)) {
          throw new MdHtmlError("cannot clean output containing the template");
        }
      }
    }
    // if (options.stdout === true) {
    //   throw new MdHtmlError("--stdout cannot be used when input is directory");
    // }
  }
}

export function formatUserOptions(options: MdHtmlOptions): BuildOptions {
  // these functions only work on strings. (value === undefined) always return false.
  const isValidStr = (value?: unknown): value is string => typeof value === "string" && value.trim().length > 0;

  const opt = structuredClone(options);

  if (!isValidStr(opt.input)) {
    throw new MdHtmlError("<input> is not specified");
  }

  if (!isValidStr(opt.output)) {
    // Set Default output
    //   FileMode:  path/to/input.md  ==>  input.html
    //   DirMode :  -- must be specified -- 
    const input = NPath.open(opt.input);
    if (input.kind === "file") {
      opt.output = input.stem + ".html";
    } else {
      throw new MdHtmlError("output dir is not specified");
    }
  }

  const template = {
    ...defaultOptions.template,
    ...(typeof opt.template === "string" ? { file: opt.template } : opt.template),
  };
  if (typeof opt.filter === "string") {
    opt.filter = [opt.filter];
  }
  if (typeof opt.ignore === "string") {
    opt.ignore = [opt.ignore];
  }

  return {
    input: opt.input,
    output: opt.output,
    template,
    clean: opt.clean ?? defaultOptions.clean,
    quiet: opt.quiet ?? defaultOptions.quiet,
    watch: opt.watch ?? defaultOptions.watch,
    meta: opt.meta ?? defaultOptions.meta,
    markdown: opt.markdown ?? defaultOptions.markdown,
    filter: opt.filter ?? defaultOptions.filter,
    ignore: opt.ignore ?? defaultOptions.ignore,
    concurrent: opt.concurrent ?? defaultOptions.concurrent,
  } satisfies BuildOptions;
}

const defaultOptions = {
  template: {
    file: "default",
    type: "hb",
    embedmathcss: false,
  },
  clean: false,
  quiet: false,
  watch: false,
  concurrent: true,
  filter: [],
  ignore: [],
  meta: {},
  markdown: {},
} satisfies Partial<BuildOptions>;

/**
 * Supply value for the option which values are optional.
 */
function withOptionalValue<T>(option: T | true | undefined, defaultValue: T): T | undefined {
  if (option === true)
    return defaultValue;
  else if (option === undefined)
    return undefined;  
  return option;
}

/* mathcss is optional. it is only used when --math is specified */
const defaultMathcss = "math.css";
