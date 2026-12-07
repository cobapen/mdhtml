
/**
 * Frostsmith Plugin - layout
 * 
 * Render file as files.
 */
import type { FsCache, FsFile, FsPlugin } from "./frostsmith.js";
import { FilePath } from "./pathutil.js";
import { hbRenderer } from "./template/hb-layout.js";
import { jsRenderer } from "./template/js-layout.js";

declare module "./frontmatter.js" {
  interface FileMetadata { 
    layout?: string
    template?: string
  }
}

/**
 * Reserved layout name to skip layout transformation. 
 * This also applies to raw HTML file that does not need layout transformation.
 */
export const HTML_NO_LAYOUT = "none";

/**
 * HtmlRenderer is a function that converts a FsFile into HTML string.
 * The implementation is externally defined
 */
export type HtmlRenderer = (file: FsFile) => Promise<string>;

/**
 * Format HTML string for better visual.
 */
function formatHTML(html: string): string {
  return html; // currently disabled.
}

async function applyPlugin(file: FsFile, cache: FsCache, option: Options, renderer: HtmlRenderer) {
  if (file.type !== "text")
    throw new Error("layout plugin can be only applied to text files");
  if (!FilePath.isExt(file.path, ".html"))
    throw new Error("layout can be only applied to html files");

  const meta = { ...cache.globalMeta, ...file.meta };
  const layout = [file.meta?.layout, file.meta?.template, option.default]
    .find(value => typeof value === "string");

  if ((layout ?? option.default) !== HTML_NO_LAYOUT) {
    if (layout !== undefined) meta.layout = layout;
    else delete meta.layout;
    const context = { ...meta, ...file, meta, cache };
    const html = await renderer(context);
    file.content = formatHTML(html);
  }
}

export interface Options {
  renderer: "hb" |"js";
  layoutDir: string;
  default: string;
}

const DEFAULT_OPTIONS: Options = {
  default: "default",
  layoutDir: "layouts",
  renderer: "hb",
};

export function plugin(opts?: Options): FsPlugin {
  const option = Object.assign({}, DEFAULT_OPTIONS, opts);

  const renderer = option.renderer === "js"
    ? jsRenderer(option.layoutDir, option.default)
    : hbRenderer(option.default, option.layoutDir);

  return async (files, cache) => {
    const promises = Object.values(files)
      .filter(file => file.type === "text" && FilePath.isExt(file.path, ".html"))
      .map(file => applyPlugin(file, cache, option, renderer));
    await Promise.all(promises);
  };
}
