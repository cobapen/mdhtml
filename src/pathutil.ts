import { existsSync } from "node:fs";
import { createWriteStream, Dirent, Stats, statSync } from "node:fs";
import { mkdir, readdir, rm, unlink } from "node:fs/promises";
import path from "node:path";

import { Writable } from "node:stream";

/** 
 * NPath is a wrapper class of native absolute paths.
 */
export class NPath {
  readonly absPath: string;

  constructor(input: NPath);
  constructor(input: string, srcDir: string);
  constructor(absPath: string);
  constructor(input: string|NPath, srcDir?: string) {
    if (input instanceof NPath) {
      this.absPath = input.absPath;
    }else if (srcDir !== undefined) {
      this.absPath = path.resolve(srcDir, input);
    } else {
      this.absPath = path.resolve(input);
    }
  }

  /** 
   * Create new instance from path like string
   */
  static new<T extends typeof NPath>(this: T, input: string|NPath, srcDir?: string|DirPath): InstanceType<T> {
    if (input === undefined || input === null) {
      throw new Error("input is undefined or null");
    }
    else if (input instanceof NPath) {
      return new this(input.absPath) as InstanceType<T>;
    } 
    else {
      const absPath = path.resolve(srcDir?.toString() ?? process.cwd(), input);
      return new this(absPath) as InstanceType<T>;
    }
  }

  get parent(): DirPath {
    return new DirPath(path.resolve(this.absPath, ".."));
  }

  /** Return clean relative path from cwd (or absolute) */
  get location(): string { 
    const relPath = this.getPath(process.cwd());
    return NPath.isUpwardRelPath(relPath) ? this.absPath : relPath;
  }

  /** basename without the file extension  */
  get stem(): string {
    return path.parse(this.absPath).name;
  }

  get basename(): string {
    return path.basename(this.absPath);
  }

  /** Return relative path from dir */
  getPath(dir: string|NPath): string {
    return NPath.relative(dir, this.absPath);
  }
  
  exists(): boolean {
    return existsSync(this.absPath);
  }
  stat(): Stats {
    return statSync(this.absPath);
  }
  isFile(): boolean {
    return this.stat().isFile();
  }
  isDir(): boolean {
    return this.stat().isDirectory();
  }

  rename(re: RegExp, to: string): FilePath {
    const parent = this.parent;
    const basename = this.basename.replace(re, to);
    return new FilePath(path.join(parent.absPath, basename));
  }
    
  toString(): string {
    return this.absPath;
  }

  static relative(from: string|NPath, to: string|NPath): string {
    // normalize because path.relative may return zero-length string
    return path.normalize(path.relative(from.toString(), to.toString()));
  }

  /** Open existing file and resolve to either File or Dir */
  static open(input: string): FilePath | DirPath {
    const file = statSync(input);
    if (file.isFile())
      return FilePath.new(input);
    if (file.isDirectory())
      return DirPath.new(input);
    
    throw new Error("opened unsupported file");
  }

  static isFilePath(path: FilePath | DirPath): path is FilePath {
    return path.kind === "file";
  }
  static isDirPath(path: FilePath | DirPath): path is DirPath {
    return path.kind === "dir";
  }

  /** Returns true if the relative path points upward (starts with "..") */
  static isUpwardRelPath(rel: string): boolean {
    return rel === ".." || rel.startsWith(`..${path.sep}`);
  }
}

/**
 * FilePath provides file apis over ResolvedPath.
 */
export class FilePath extends NPath {
  readonly kind = "file";
  
  get filename(): string {
    return this.basename;
  }

  get ext(): string {
    return path.extname(this.absPath).toLowerCase();
  }

  getExt(tolower: boolean = true): string {
    const ext = path.extname(this.absPath);
    return tolower ? ext.toLowerCase() : ext;
  }
  
  getWriteStream(): Writable {
    return createWriteStream(this.absPath);
  }

  isExt(ext: string): boolean {
    return FilePath.isExt(this.absPath, ext);
  }

  isExtIn(exts: string[]): boolean {
    return FilePath.isExtIn(this.absPath, exts);
  }

  static isExt(rawPath: string, ext: string): boolean {
    return path.extname(rawPath).toLowerCase() === ext.toLowerCase();
  }

  static isExtIn(rawPath: string, exts: string[]): boolean {
    return exts.map(e => e.toLowerCase()).includes(path.extname(rawPath).toLowerCase());
  }
}

/**
 * DirPath provides directory apis over ResolvedPath.
 */
export class DirPath extends NPath {
  readonly kind = "dir";

  async mkdir(): Promise<void> {
    await mkdir(this.absPath, { recursive: true });
  }
  async clean(): Promise<void> {
    await DirPath.cleanDir(this.absPath, true);
  }
  /** Recursively read all files in this directory. */
  async readdir(options?: { recursive?: boolean}): Promise<Dirent<string>[]> {
    // When `withFileTypes` is true, the node API returns Dirents.
    // The parentPath in dirent is always absolute (/path/to/file) when 
    // absolute path is passed to the API.
    return readdir(this.absPath, { 
      recursive: options?.recursive ?? true, 
      withFileTypes: true, 
    });
  }

  contains(p: NPath): boolean {
    const rel = NPath.relative(this, p);
    return !NPath.isUpwardRelPath(rel) && !path.isAbsolute(rel);
  }

  static cwd(): DirPath {
    return DirPath.new("", process.cwd());
  }

  /**
   * Remove directory contents recursively.
   */
  static async cleanDir(dir: string, force: boolean = false): Promise<void> {
    const deleteDirent = async (file: Dirent<string>) => {
      try {
        const filePath = path.join(dir, file.name);
        if (file.isDirectory()) {
          return await rm(filePath, { recursive: true, force });
        } else {
          return await unlink(filePath);
        }
      } catch (e) {
        if (e instanceof Error && (e as NodeJS.ErrnoException).code === "ENOENT") {
          return;
        } else {
          throw e;
        }
      }
    };

    try {
      const files = await readdir(dir, { withFileTypes: true });
      const results = await Promise.allSettled(files.map(deleteDirent));
      const errors = results
        .filter(result => result.status === "rejected")
        .map(result => result.reason as unknown);
      if (errors.length > 0) {
        throw new AggregateError(errors, `Failed to clean directory: ${dir}`);
      }
    }
    catch (e) {
      if (e instanceof Error && (e as NodeJS.ErrnoException).code === "ENOENT") {
        return;
      } else {
        throw e;
      }
    }
  }
}