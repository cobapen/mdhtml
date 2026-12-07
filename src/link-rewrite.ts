import path from "path";
import type { FsPlugin } from "./frostsmith.js";
import { DirPath, FilePath } from "./pathutil.js";

export class PathResolver {

  #inputDir = DirPath.new(process.cwd());
  #outputDir = DirPath.new(process.cwd());
  constructor() {}

  get inputDir(): DirPath { return this.#inputDir; }
  get outputDir(): DirPath { return this.#outputDir; }

  configureForSingle() {
    this.#inputDir = DirPath.new(process.cwd());
    this.#outputDir = DirPath.new(process.cwd());
  }

  configure(input: DirPath, output: DirPath) {
    this.#inputDir = input;
    this.#outputDir = output;
  }

  relativeFromInput(path: string): FilePath {
    if (path.startsWith("@/")) {
      return FilePath.new(path.substring(2), this.#inputDir);
    } else {
      return FilePath.new(path, this.#inputDir);
    }
  }

  relativeFromOutput(path: string): FilePath {
    if (path.startsWith("@/")) {
      return FilePath.new(path.substring(2), this.#outputDir);
    } else {
      return FilePath.new(path, this.#outputDir);
    }
  }

  /** Get default output path. (Valid only for single mode) */
  static defaultOutput(input: string): string {
    return path.basename(input, path.extname(input)) + ".html";
  }
}

export function linkRewrite(html: string, outputPath: string, pathResolver: PathResolver): string {
  const attrs = [
    "href", "src", "action", "formaction", "poster", "cite", "data",
    "manifest", "srcset", "imgsrcset", "ping", "content", "usemap"
  ].join("|");
  const regex = new RegExp(`(${attrs})\\s*=\\s*["']([^"']+)["']`, "g");
  const absMarker = "@/";

  const replaceLink = (link: string) => {
    if (!link.startsWith(absMarker)) return link;
    const target = pathResolver.relativeFromOutput(link.substring(absMarker.length));
    const current = FilePath.new(outputPath, pathResolver.outputDir);
    return target.getPath(current.parent).replace(/\\/g, "/");
  };

  return html.replace(regex, (match, attr: string, value: string) => {
    if (attr === "srcset" || attr === "imgsrcset") {
      const replaced = value.split(",")
        .map(part => part.split(" ").map(replaceLink).join(" "))
        .join(",");
      return `${attr}="${replaced}"`;
    }
    if (value.startsWith(absMarker)) {
      return `${attr}="${replaceLink(value)}"`;
    }
    return match;
  });
}

export function linkRewritePlugin(pathResolver: PathResolver): FsPlugin {
  return async files => {
    for (const file of Object.values(files)) {
      if (file.type === "text") file.content = linkRewrite(file.content, file.path, pathResolver);
    }
  };
}