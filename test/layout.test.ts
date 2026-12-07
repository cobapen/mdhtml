import { expect, it } from "vitest";
import { frontmatterPlugin } from "../src/frontmatter.js";
import type { FsFile_Text } from "../src/frostsmith.js";
import { plugin as layoutPlugin } from "../src/layout.js";

it("merges cached global metadata for rendering without changing file frontmatter", async () => {
  const guide: FsFile_Text = {
    path: "guide.html",
    type: "text",
    content: "---\ntitle: Guide\n---\n<p>Guide content</p>",
  };
  const index: FsFile_Text = { path: "index.html", type: "text", content: "<p>Index content</p>" };
  const files = { "guide.html": guide, "index.html": index };
  const globalMeta = { title: "Docs", site: "Example" };

  await frontmatterPlugin()(files, {});
  const guideMeta = guide.meta;
  await layoutPlugin({ renderer: "hb", default: "plain", layoutDir: "." })(files, { globalMeta });

  expect(guide.content).toContain("<title>Guide</title>");
  expect(index.content).toContain("<title>Docs</title>");
  expect(guide.meta).toBe(guideMeta);
  expect(guide.meta).toEqual({ title: "Guide" });
  expect(index.meta).toEqual({});
  expect(globalMeta).toEqual({ title: "Docs", site: "Example" });
});