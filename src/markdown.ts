/**
 * Frostsmith Plugin - markdown
 * 
 * Convert markdown files to HTML.
 */
import { CMarkdown } from "@cobapen/markdown";
import { FsPlugin } from "./frostsmith.js";
import { FilePath } from "./pathutil.js";

export interface Options {
  mathcss?: string;
  mathFontUrl?: string;
}

export function plugin(option?: Options): FsPlugin {

  let mathcache = "";
  const md = new CMarkdown({ math: { fontURL: option?.mathFontUrl } });

  return async (files, cache) => {
    for (const relPath of Object.keys(files)) {
      const file = files[relPath];

      if (file.type === "text" && FilePath.isExt(relPath, ".md")) {

        const html = md.render(file.content);

        const oldpath = file.path;
        const newpath = file.path.replace(/\.md$/i, ".html");
        file.path = newpath;
        file.content = html;

        delete files[oldpath];
        files[newpath] = file;
      }
    }

    cache.mathcss = option?.mathcss ? "" : md.mathcss();
    if (option && option.mathcss) {
      const mathcss = md.mathcss();
      if (mathcache !== mathcss) {
        files[option.mathcss] = {
          path: option.mathcss,
          type: "text",
          content: mathcss
        };
        mathcache = mathcss;
      }
    }
  };
}