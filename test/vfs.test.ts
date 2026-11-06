
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import { platform } from "node:os";
import path, { resolve } from "node:path";
import { fs as vfs, vol } from "memfs";
import { beforeEach, describe, expect, it, TestOptions, vi } from "vitest";


vi.mock("node:fs", () => vi.importActual("./_mocks/fs.cjs"));
vi.mock("node:fs/promises", () => vi.importActual("./_mocks/fs/promises.cjs"));

const runSequential = {
  concurrent: false,
} satisfies TestOptions;

describe("vfs", runSequential, () => {

  it("memfs test", () => {
    vol.reset();
    vol.fromJSON({ "hello.txt": "ABC"}, process.cwd());
  
    // memfs fs API breaking change in 4.71.0
    // fs API does not respect process.cwd() and checks root directory.
    // This test code stays on 4.70.0 for now.
    expect(vfs.existsSync("hello.txt")).toBe(true); 
    expect(vfs.existsSync(path.join(process.cwd(), "hello.txt"))).toBe(true);
  
    expect(existsSync("hello.txt")).toBe(true); 
    expect(existsSync(path.join(process.cwd(), "hello.txt"))).toBe(true);
  });

  describe("writeFile succeeds with", runSequential, () => {

    beforeEach(() => {
      vol.reset();
    });

    it("file", async () => {
      const testPath = "test/vfs_dir/subdir/file.txt";
      const content = "Hello!";
      vol.fromJSON({ [testPath]: content }, process.cwd());
      const readContent = await fs.readFile(testPath, "utf-8");
      expect(readContent).toBe(content);
    });

    it("absPath", async () => {
      // Check absPath can be used. 
      // On windows platform, the absPath contains a driver letter. 
      // Make sure vfs handles path with drive letter.
      const testPath = resolve("/test/vfs_dir2/subdir2/file2.txt");
      const content = "Hello!";
      vol.fromJSON({ [testPath]: content }, process.cwd());
      const readContent = await fs.readFile(testPath, "utf-8");
      expect(readContent).toBe(content);

      if (platform() === "win32") {
        expect(testPath).toMatch(/^[A-Z]\:/i);
      }
    });
    
  });
});
