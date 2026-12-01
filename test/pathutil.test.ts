import path, { dirname } from "node:path";
import { describe, expect, it } from "vitest";

import { DirPath, FilePath, NPath } from "../src/pathutil.js";

describe("NPath", () => {
  describe("init NPaths with", () => {
    const cwd = process.cwd();

    it("file in cwd", () => {
      // $cwd/file.md
      const rp = NPath.new("file.md");
      expect(rp.location).toBe("file.md");
      expect(rp.absPath).toBe(path.join(cwd, "file.md"));
    });

    it("file in absDir", () => {
      // $cwd/file.md
      const rp = NPath.new("file.md", "/tmp");
      expect(rp.absPath).toBe(path.resolve("/tmp", "file.md"));
    });

    it("empty path", () => {
      // $__dirname/
      const rp = NPath.new("", __dirname);
      expect(rp.absPath).toBe(__dirname);
      expect(rp.location).toBe(path.relative(cwd, __dirname));
    });

    it("empty path + any srcDir", () => {
      // /temp/dir/
      const rp = NPath.new("", "/temp/dir");
      expect(rp.absPath).toBe(path.resolve("/temp", "dir"));
    });

    it("empty path, empty srcDir", () => {
      // $cwd/
      const rp = NPath.new("", "");
      expect(rp.absPath).toBe(cwd);
      // Empty path resolves to cwd (directory)
      expect(path.resolve("")).toBe(cwd);
    });

    it("unnormalized path", () => {
      // $cwd/.././//abc.txt
      const rp = NPath.new(".././//a.txt");
      expect(rp.absPath).toBe(path.resolve(dirname(cwd), "a.txt"));
      expect(rp.location).not.toBe(path.join("..", "a.txt"));
      expect(rp.location).toBe(rp.absPath);
    });

    it("file in relative srcDir", () => {
      // $cwd/hello/abc.txt
      const rp = NPath.new("abc.txt", "folder");
      expect(rp.location).toBe(path.join("folder", "abc.txt"));
      expect(rp.getPath("folder")).toBe("abc.txt");
      // Relative with same path returns zero-length string
      expect(path.relative("a", "a")).toBe("");
    });

    it("path with trailing slash", () => {
      // $cwd/folder/
      const rp = NPath.new("folder/");
      expect(rp.location).toBe("folder");
      expect(rp.absPath).toBe(path.resolve(cwd, "folder"));
      // Relative with same path returns zero-length string
      expect(path.relative("a", "a")).toBe("");
    });
  });
});

describe("FilePath", () => {
  describe("init FilePath with", () => {
    it("file", () => {
      const file = FilePath.new("abc.txt", "input");
      expect(file.getPath("input")).toBe("abc.txt");
    }); 
  });
});

describe("DirPath", () => {
  describe("contains()", () => {
    it("return true if contained", () => {
      const dir = DirPath.new("folder");
      const file = NPath.new("folder/file.txt");
      expect(dir.contains(file)).toBe(true);
    });

    it("returns false if not contained", () => {
      const dir = DirPath.new("folder");
      const file = NPath.new("other/file.txt");
      expect(dir.contains(file)).toBe(false);
    });
  });
});
