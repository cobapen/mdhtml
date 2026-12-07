import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import { resolve } from "node:path";
import chokidar from "chokidar";
import { DirectoryJSON, vol, Volume } from "memfs";
import { expect, it } from "vitest";
import { BuildOptions, TemplateOptions } from "../src/config.js";
import { MdHtmlApp } from "../src/mdhtml.js";
import { DeepPartial } from "../src/merge.js";

type Verifier = () => Promise<void> | void;
type ValidateFn<T> = (value: T) => void;
type ExtractDirs<T extends string> = T extends `${infer Dir}/${infer Rest}`
  ? Dir extends ""
    ? `/${ExtractDirs<Rest>}`
    : Dir | `${Dir}/${ExtractDirs<Rest>}`
  : never;

type OptionsForTestPattern = Omit<BuildOptions, "input"|"output"|"template"> & { 
  template?: Omit<TemplateOptions, "file"> & { file: keyof typeof templateFiles | (string & {}) }
};

export interface TestPattern<T extends DirectoryJSON = DirectoryJSON> {
  name: string,
  files?: T,
  input?: (keyof T & string) | ExtractDirs<keyof T & string> | (string & {}),
  output?: string,
  options?: DeepPartial<OptionsForTestPattern>,
  error?: string | Error,
  verify?: Verifier[]
}

export const templateFiles = {
  "template.html": "{{{content}}}",
  "/absTemplate.html": "abs:{{{content}}}",
  "templates/index.html": "index:{{{content}}}",
  "templates/sub.html": "sub:{{{content}}}",
} as const;

interface MakeTestOptions {
  runTest?: (pattern: TestPattern) => Promise<void>
}

const makeTestDefaults = {
  runTest,
} as const;

export function defineIt(options?: MakeTestOptions) {
  const opts = { ...makeTestDefaults, ...options };
  return <T extends DirectoryJSON>(pattern: TestPattern<T>) => opts.runTest(pattern);
}

/// type inference helper fn (TS infer types on function calls, not variable declarations)
export function convIt<T extends DirectoryJSON>(pattern: TestPattern<T>) {
  it(pattern.name, () => runTest(pattern));
}

export async function runTest(args: TestPattern) {
  const { files, input, output, options, error, verify = [] } = args;
  
  vol.fromJSON({ ...templateFiles, ...files }, process.cwd());

  const buildOption = { ...options, input, output } as BuildOptions;
  const promise = MdHtmlApp.build(buildOption);
  
  if (error) 
    await expect(promise).rejects.toThrow(error);
  else
    await promise;

  for (const check of verify) {
    await check();
  }
}

export function expectVolume(cb: ValidateFn<Volume>): Verifier {
  return () => cb(vol);
}

export function expectFileExists(filepath: string, exist: boolean = true): Verifier {
  return () => expect(existsSync(filepath)).toBe(exist);
}

export function expectFileContents(filepath: string, expected: string|ValidateFn<string>): Verifier {
  return async () => {
    const contents = await fs.readFile(filepath, { encoding: "utf-8" });
    expected instanceof Function
      ? expected(contents)
      : expect(contents).toEqual(expected);
  };
}

export function expectFileToContain(filepath: string, expected: string): Verifier {
  return async () => {
    const contents = await fs.readFile(filepath, { encoding: "utf-8" });
    expect(contents).toContain(expected);
  };
}

export function expectStdOutLines(n: number): Verifier {
  return () => expect(console.log).toHaveBeenCalledTimes(n);
}

export function expectConvertLogPrinted(filename: string, flag: boolean = true): Verifier {
  return () => {
    if (flag) {
      expect(console.log).toHaveBeenCalledWith("wrote:", filename);
    } else {
      expect(console.log).not.toHaveBeenCalledWith("wrote:", filename);
    }
  };
}

export function expectWatchCalled(input: string): Verifier {
  return () => {
    expect(chokidar.watch).toHaveBeenCalledExactlyOnceWith(resolve(input), expect.objectContaining({
      persistent: true,
      ignoreInitial: true
    }));
  };
}