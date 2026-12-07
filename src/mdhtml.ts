import { FSWatcher } from "chokidar";
import { minimatch } from "minimatch";
import { BuildOptions, checkUserOptions, formatUserOptions, loadConfigFile, mergeCliOptions } from "./config.js";
import type { CliOptions, MdHtmlOptions } from "./config.js";
import { frontmatterPlugin } from "./frontmatter.js";
import type { FileMetadata } from "./frontmatter.js";
import { Frostsmith, FsCache, FsPlugin, plugins } from "./frostsmith.js";
import { Options as TemplatePluginOptions, plugin as templatePlugin } from "./layout.js";
import { linkRewritePlugin, PathResolver } from "./link-rewrite.js";
import { plugin as markdownPlugin } from "./markdown.js";
import { DirPath, FilePath, NPath } from "./pathutil.js";

type ConvMode = (FilePath|DirPath)["kind"];

declare module "./frostsmith.js" {
  interface FsCache {
    globalMeta?: FileMetadata;
  }
}

export class MdHtmlError extends Error {}

export class MdHtmlApp {

  static async build(options: BuildOptions): Promise<void|FSWatcher> {
    const { cache, pipeline, convMode } = await MdHtmlApp.#prepareAndBuild(options);
    if (convMode === "dir") {
      MdHtmlApp.#reportResult(options, cache);
    }
    if (options.watch) {
      return pipeline.watchStart(cache);
    }
  }

  static async watch(options: BuildOptions): Promise<FSWatcher> {
    const { pipeline, cache } = await MdHtmlApp.#prepareAndBuild(options);
    return pipeline.watchStart(cache);
  }

  static async #prepareAndBuild(rawOptions: BuildOptions) {
    checkUserOptions(rawOptions);
    const options = formatUserOptions(rawOptions);
    const [pipeline, convMode ] = MdHtmlApp.createPipeline(options);
    
    if (options.clean) pipeline.clean();

    const cache: FsCache = { globalMeta: options.meta };
    await pipeline.build(cache);
    
    return { options, pipeline, convMode, cache };
  }

  private static createPipeline(options: BuildOptions): [Frostsmith, ConvMode] {
    const input = NPath.open(options.input);
    
    const output = input.kind === "file"
      ? FilePath.new(options.output)
      : DirPath.new(options.output);

    const pipeline = new Frostsmith({
      src: input.absPath,
      dst: output.absPath,
      filter: getFilterFn(options),
    });

    // Frostsmith plugins needs src/dstonly works for directories, so if input is file, use the parent directory.
    const srcDir = input.kind === "file" ? input.parent : input;
    const dstDir = output.kind === "file" ? output.parent : output;

    const pathResolver = new PathResolver();
    
    input.kind === "file"
      ? pathResolver.configureForSingle()
      : pathResolver.configure(srcDir, dstDir);

    pipeline.use(plugins.loadTextPlugin(srcDir.absPath, [".md"]));
    pipeline.use(frontmatterPlugin());
    pipeline.use(markdownPlugin({
      mathcss: options.markdown.mathcss,
      mathFontUrl: options.markdown.mathfont
    }));
    pipeline.use(templatePlugin(getTemplateOptions(options)));
    pipeline.use(linkRewritePlugin(pathResolver));

    if (input.kind === "file") {
      const renderedName = input.basename.replace(/\.md$/i, ".html");
      pipeline.use(renameFilePlugin(renderedName, output.basename));
    }
    
    pipeline.use(plugins.writePlugin(srcDir.absPath, dstDir.absPath,{ 
      concurrent: options.concurrent,
      quiet: options.quiet
    }));

    return [pipeline, input.kind];
  }

  static #reportResult(options: BuildOptions, cache: FsCache) {
    if (!options.quiet && cache._buildReport) {
      const { numFiles, t2, duration } = cache._buildReport;

      const dtText = (dt: number) => {
        return dt > 1000
          ? `${(dt / 1000).toFixed(2)}s`
          : `${dt.toFixed(0)}ms`;
      };

      console.log("==========");
      console.log(`generated ${numFiles} files, ${dtText(duration)} (ET: ${dtText(t2)})`);
    }
  }

  static async runFromCLI(input: string|undefined, cli: CliOptions): Promise<void> {
    let options: MdHtmlOptions = {};
    if (cli.config) {
      options = await loadConfigFile(cli.config);
    }
    options = mergeCliOptions(options, input, cli);

    checkUserOptions(options);
    const buildoptions = formatUserOptions(options);

    if (buildoptions.watch) {
      await MdHtmlApp.watch(buildoptions);
    } else {
      await MdHtmlApp.build(buildoptions);
    }
  }
}

function getTemplateOptions(options: BuildOptions): TemplatePluginOptions {
  if (options.template) {
    return {
      layoutDir: options.template.directory ?? process.cwd(),
      default: options.template.file,
      renderer: options.template.type,
    };
  }
  else {
    throw new MdHtmlError("no valid option");
  }
}

function getFilterFn(options: BuildOptions): (path: string) => boolean {
  return path => !options.ignore.some(pattern => minimatch(path, pattern)) &&
    (options.filter.length === 0 || options.filter.some(pattern => minimatch(path, pattern)));
}

function renameFilePlugin(from: string|RegExp, to: string): FsPlugin {
  return async files => {
    for (const file of Object.values(files)) {
      const newPath = file.path.replace(from, () => to); // kiken!
      if (newPath !== file.path) {
        delete files[file.path];
        file.path = newPath;
        files[newPath] = file;
      };
    }
  };
}

/**
 * Difference between cpssg and mdhtml
 *
 * Both tools do conversion from .md to .html
 * but mdhtml is developed for more general use.
 *
 * 1. It can convert only one file (Single file conversion)
 * 2. Have more options
 * 3. Embedded templates (Preset Template)
 * 4. Embedded stylesheets and mathcss (Single File Deployment)
 * 5. Offline support
 *
 * Options
 * --input <path>     specify input <file> or <directory>.
 * --output <path>    specify output <file> or <directory>.
 * --template <t>     specify template name to use.
 *                    [1] Predefined template
 *                    [2] single file
 * --templates <dir>  [3] template directory
 * --config           instead of cli, use file
 * --filter           include pattern
 * --ignore           exclude pattern
 * --mathcss          path to generate math.css
 * --mathfont         path to load math font
 * --quiet            suppress messages
 * --watch            enable watch mode
 */

