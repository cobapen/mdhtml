import { parse as parseYaml } from "yaml";
import type { FsFile_Text, FsPlugin } from "./frostsmith.js";

interface Fm {
  meta: Record<string, unknown>;
  body: string;
}

/**
 * Extract YAML frontmatter from markdown.
 */
export function extractFrontmatter(content: string): Fm {
  const fmRegex = /^---[ \t]*\r?\n([\s\S]*?\n)?---[ \t]*(?:\r?\n|$)/;
  const match = content.match(fmRegex);
  if (!match) return { meta: {}, body: content };

  const yamlStr = match[1]?.replace(/\r?\n$/, "") ?? "";
  const body = content.slice(match[0].length);

  let meta: Record<string, unknown>;
  try {
    const parsed = parseYaml(yamlStr);
    meta = (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed))
      ? parsed
      : {};
  } catch {
    meta = {};
  }

  return { meta, body };
}

// ----------------------------------------------------------------------

export interface FileMetadata {
  [key: string]: unknown;
}

declare module "./frostsmith.js" {
  export interface FsFile_Text {
    meta?: FileMetadata;
  }
}

export function frontmatterPlugin(): FsPlugin {
  return async files => {
    for (const file of Object.values(files)) {
      if (file.type === "text") {
        const result = extractFrontmatter(file.content);
        files[file.path].meta = result.meta;
        files[file.path].content = result.body;
      }
    }
  };
}

export function assertMetadata(file: FsFile_Text): asserts file is FsFile_Text & { meta: FileMetadata } {
  if (!file.meta) {
    throw new Error(`Missing metadata in file: ${file.path}`);
  }
}
