import fs, { existsSync, rmSync } from "node:fs";
import { copyFile, lstat, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path, { dirname, join, relative, resolve } from "node:path";
import chokidar, { type FSWatcher } from "chokidar";
import pLimit from "p-limit";
import { FilePath } from "./pathutil.js";

export interface FsFileBase {
  [x: string]: unknown;
  /** File path, relative from the source directory. */
  path: string;
  /** shared cache (Single instance for all files) */
  cache?: FsCache;
  type: "unload" | "text" | "binary"
}

export interface FsFile_Unload extends FsFileBase {
  type: "unload";
}
export interface FsFile_Text extends FsFileBase {
  type: "text";
  content: string;
};
export interface FsFile_Binary extends FsFileBase {
  type: "binary";
  contents: Uint8Array;
};
export type FsFile = FsFile_Unload | FsFile_Text | FsFile_Binary;

export type FsFiles = { [path: string]: FsFile };

export function assertTextFile(file: FsFile): asserts file is FsFile_Text {
  if (file.type !== "text") throw new Error("non-text files are unsupported");
}

// ----------------------------------------------------------------------

export interface FsCache {
  [x: string]: unknown;
  _buildReport?: BuildLog;
}

interface BuildLog {
  numFiles: number;
  t1: number;
  t2: number;
  duration: number;
}


// ----------------------------------------------------------------------
/** Frostsmith plugin */
export type FsPlugin = (files: FsFiles, cache: FsCache) => Promise<void>;

export interface Options {
  workdir: string;
  src: string;
  dst: string;
  clean: boolean;
  filter: (path: string) => boolean;
}

export type PosixPath = string;
export type NativePath = string;

/**
 * Frostsmith: a file transform pipeline
 */
export class Frostsmith {

  static defaultOption: Options = {
    workdir: process.cwd(),
    src: "src",
    dst: "build",
    clean: false,
    filter: (_) => true,
  };

  readonly option: Options;
  private readonly _plugins: FsPlugin[] = [];

  constructor(option?: Partial<Options>) {
    this.option = { ...Frostsmith.defaultOption, ...option };
  }

  get workDir(): NativePath {
    return resolve(this.option.workdir);
  }
  get srcDir(): NativePath {
    return resolve(this.option.workdir, this.option.src);
  }
  get dstDir(): NativePath {
    return resolve(this.option.workdir, this.option.dst);
  }
  
  source(path: string): Frostsmith {
    this.option.src = path;
    return this;
  }

  dest(path: string): Frostsmith {
    this.option.dst = path;
    return this;
  }

  /** set workdir. defaults to cwd */
  directory(path: string): Frostsmith {
    this.option.workdir = path;
    return this;
  }

  use(plugin: FsPlugin): Frostsmith {
    this._plugins.push(plugin);
    return this;
  }

  clean(): void {
    if (existsSync(this.dstDir)) {
      rmSync(this.dstDir, { recursive: true });
    }
  }

  async build(cache: FsCache): Promise<void|FSWatcher> {
    
    const t1 = performance.now();
    const files = await this.openFiles(this.srcDir);
    await this.transform(files, cache);
    const t2 = performance.now();
    
    // Report build result
    cache._buildReport = {
      numFiles: Object.keys(files).length,
      t1, t2,
      duration: t2 - t1,
    };
  }
  
  async watchStart(cache: FsCache): Promise<FSWatcher> {
    const watcher = chokidar.watch(this.srcDir, { 
      ignoreInitial: true,
      persistent: true,
      ignored: (incoming) => {
        const relPath = relative(this.srcDir, incoming).replaceAll(path.sep, "/");
        if (relPath.length === 0) {
          return false;
        }
        return !this.option.filter(relPath);
      }
    });
    const onchanged = async (file: string) => {
      const files = await this.openFiles(file);
      if (Object.keys(files).length > 0) {
        await this.transform(files, cache);
      }
    };
    watcher.on("add", onchanged);
    watcher.on("change", onchanged);
    return watcher;
  }

  async transform(files: FsFiles, cache: FsCache): Promise<void> {
    for (const plugin of this._plugins) {
      await plugin(files, cache);
    }
  }

  /**
   * open source files. 
   * 
   * @note if src was a file, it will be relative from its parent. Adjust for other plugins.
   */
  private async openFiles(src: string): Promise<FsFiles> {

    const stat = await lstat(src);
    let srcDir = this.srcDir;
    let list: string[] = [];
    if (stat.isDirectory()) {
      const files = await readdir(src, { recursive: true, withFileTypes: true });
      list = files
        .filter(file => file.isFile())
        .map(file => join(file.parentPath, file.name));
    }
    else {
      srcDir = path.dirname(src);
      list = [resolve(src)];
    }

    // Sort keys for idempotency
    const files: FsFiles = {};
    const cache = {};
    for (const entry of list) {
      let relPath = norm(relative(srcDir, entry));

      if (this.option.filter(relPath)) {
        files[relPath] = {
          path: relPath,
          type: "unload",
          cache,
        };
      }
    }
    return files;
  }
}


function norm(npath: string): string {
  return npath.replace(/\\/g, "/");
}

export namespace plugins {

  export function loadTextPlugin(srcDir: string, exts: string[]): FsPlugin {

    return async function (files) {
      const asyncRead = async (file: FsFile) => {
        if (FilePath.isExtIn(file.path, exts)) {
          const srcPath = resolve(srcDir, file.path);
          const content = await readFile(srcPath,  "utf-8");
          files[file.path] = {
            ...file,
            type: "text",
            content: content
          };
        }
      };

      const promise = Object.keys(files).map(f => asyncRead(files[f]));
      await Promise.all(promise);
    };
  }

  interface WritePluginOptions {
    concurrent?: boolean,
    quiet?: boolean,
  }

  /**
   * write FsFiles to the directory.
   * 
   * @param srcDir       source directory. If this is file, parent directory
   * @param dstDir 
   * @param options 
   * @returns 
   */
  export function writePlugin(
    srcDir: string, 
    dstDir: string, 
    options: WritePluginOptions = {
      concurrent: false,
      quiet: false
    }
  ): FsPlugin {
    const asyncWrite = async (file: FsFile) => {
      const print = (...args: unknown[]) => { if (!options.quiet) console.log(...args); };
      const dstPath = resolve(dstDir, file.path);
      await mkdir(dirname(dstPath), { recursive: true });
      if (file.type === "unload") {
        const srcPath = resolve(srcDir, file.path);
        await copyFile(srcPath, dstPath, fs.constants.COPYFILE_FICLONE);
        print("copied:", file.path);
      }
      else if (file.type === "binary") {
        const bytes = Buffer.from(file.contents);
        await writeFile(dstPath, bytes);
        print("wrote:", file.path);
      }
      else if (file.type === "text") {
        const text = file.content;
        await writeFile(dstPath, text, "utf-8");
        print("wrote:", file.path);
      }
    };

    return async function (files) {
      const maxtasks = options.concurrent ? 20 : 1;
      const limit = pLimit(maxtasks);
      const promises = Object.values(files).map(file => limit(() => asyncWrite(file)));
      await Promise.all(promises);
    };
  }
}

