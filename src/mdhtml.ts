import { relative } from "node:path";
import { FSWatcher } from "chokidar";
import { minimatch } from "minimatch";
import { BuildOptions, checkUserOptions, formatUserOptions, loadConfigFile, mergeCliOptions } from "./config.js";
import type { CliOptions, MdHtmlOptions } from "./config.js";
import { frontmatterPlugin } from "./frontmatter.js";
import { Frostsmith, FsCache, plugins } from "./frostsmith.js";
import { Options as TemplatePluginOptions, plugin as templatePlugin } from "./layout.js";
import { linkRewritePlugin, PathResolver } from "./link-rewrite.js";
import { plugin as markdownPlugin } from "./markdown.js";
import { DirPath } from "./pathutil.js";

export class MdHtmlError extends Error {}

export class MdHtmlApp {

  static async build(options: BuildOptions) {
    const { cache } = await MdHtmlApp.#prepareAndBuild(options);
    MdHtmlApp.#reportResult(options, cache);
  }

  static async watch(options: BuildOptions): Promise<FSWatcher> {
    const { pipeline, cache } = await MdHtmlApp.#prepareAndBuild(options);
    return pipeline.watchStart(cache);
  }

  static async #prepareAndBuild(rawOptions: BuildOptions) {
    checkUserOptions(rawOptions);
    const options = formatUserOptions(rawOptions);
    const pipeline = MdHtmlApp.createPipeline(options);
    
    if (options.clean) pipeline.clean();

    const cache = {} as FsCache;
    await pipeline.build(cache);
    
    return { options, pipeline, cache };
  }

  private static createPipeline(options: BuildOptions): Frostsmith {
    const src = DirPath.new(options.input);
    const dst = DirPath.new(options.output);
    const pathResolver = new PathResolver();
    src.isFile() 
      ? pathResolver.configureForSingle()
      : pathResolver.configure(src, dst);

    const pipeline = new Frostsmith({
      src: relative(process.cwd(), src.absPath),
      dst: relative(process.cwd(), dst.absPath),
      filter: getFilterFn(options),
    });
    pipeline.use(plugins.loadTextPlugin(src.absPath, [".md"]));
    pipeline.use(frontmatterPlugin());
    pipeline.use(markdownPlugin(options.markdown));
    pipeline.use(templatePlugin(getTemplateOptions(options)));
    pipeline.use(linkRewritePlugin(pathResolver));
    pipeline.use(plugins.writePlugin(src.absPath, dst.absPath,{ 
      concurrent: options.concurrent,
      quiet: options.quiet
    }));
    return pipeline; 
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
      layoutDir: process.cwd(),
      default: options.template.name,
      renderer: options.template.type,
    };
  }
  else if (options.templates) {
    return {
      layoutDir: options.templates.path,
      default: options.templates.default,
      renderer: options.templates.type,
    };
  }
  else {
    throw new MdHtmlError("no valid option");
  }
}

function getFilterFn(options: BuildOptions): (path: string) => boolean {
  // function that excludes ignore, includes filter
  return (path: string) => {
    for (const pattern of options.ignore) {
      if (minimatch(path, pattern)) {
        return false;
      }
    }
    for (const pattern of options.filter) {
      if (minimatch(path, pattern)) {
        return true;
      }
    }
    return true;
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

