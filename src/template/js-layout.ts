import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { assertTextFile } from "../frostsmith.js";
import { HtmlRenderer } from "../layout.js";
import { FilePath } from "../pathutil.js";

export interface LayoutModule {
  default?: HtmlRenderer;
}

class LayoutImporter {
  private _layoutDir: string;
  private _cache: { [name: string]: LayoutModule } = {};

  constructor(layoutDir: string) {
    this._layoutDir = layoutDir;
  }

  /** Load a layout module, cached once used. */
  async load(layout: string): Promise<LayoutModule> {
    if (this._cache[layout] === undefined) {
      this._cache[layout] = await this.tryImport(layout);
    }
    return this._cache[layout];
  }

  clear() { 
    this._cache = {};
  }

  /** Dynamically import module */
  async tryImport(layout: string): Promise<LayoutModule> {
    
    if (!FilePath.isExt(layout, ".js")) 
      layout += ".js";

    const scriptPath = path.resolve(this._layoutDir, layout).replace(path.sep, "/");
    const scriptUrl = pathToFileURL(scriptPath).href;

    if (!existsSync(scriptPath))
      throw new Error(`Layout file does not exist (${scriptPath})`);

    const module = await import(scriptUrl) as LayoutModule;

    if (module.default === undefined)
      throw new Error(`Layout does not have a default export (${layout})`);
    
    return module;
  }
}

/**
 * JS/JSX layout
 * 
 * provdes a html renderer by importing a ES module.
 */
export function jsRenderer(layoutDir: string, defaultLayout: string): HtmlRenderer {
  const layoutImporter = new LayoutImporter(layoutDir);
  return async file => {
    assertTextFile(file);
    const layout = file.meta?.layout ?? defaultLayout;
    const layoutModule = await layoutImporter.load(layout);
    return await layoutModule.default!(file);
  };
}