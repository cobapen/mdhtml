import { parse as parseYaml } from "yaml";

interface FrontmatterResult {
  meta: Record<string, unknown>;
  body: string;
}

/**
 * Extract YAML frontmatter from markdown.
 */
export function extractFrontmatter(content: string): FrontmatterResult {
  const frontmatterRegex = /^---[ \t]*\r?\n([\s\S]*?\n)?---[ \t]*(?:\r?\n|$)/;
  const match = content.match(frontmatterRegex);
  if (!match) {
    return { meta: {}, body: content };
  }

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