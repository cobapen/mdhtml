import { describe, expect, it } from "vitest";
import { formatUserOptions, mergeCliOptions } from "../src/config.js";

describe("option resolution", () => {
  it("preserves current options when CLI options are absent", () => {
    const config = { 
      input: "docs", 
      output: "site", 
      filter: "**/*.md", 
      ignore: "draft.md"
    };
    const input = undefined;
    const cli = {};
    const options = formatUserOptions(mergeCliOptions(config, input, cli));

    expect(options.filter).toEqual(["**/*.md"]);
    expect(options.ignore).toEqual(["draft.md"]);
  });

  it("CLI options overwrites current options", () => {
    const config = { 
      filter: ["**/*.md"], ignore: ["draft.md"]
    };
    const cli = { 
      filter: ["index.md"], ignore: ["private.md"]
    };

    expect(mergeCliOptions(config, undefined, cli)).toEqual(cli);
    expect(config).toEqual({ 
      filter: ["**/*.md"], ignore: ["draft.md"]
    });
  });

  it("formatUserOptions supplies default options", () => {
    const config = { input: "docs", output: "site" };
    const input = undefined;
    const cli = { templateDir: "layouts" };
    const options = formatUserOptions(mergeCliOptions(config, input, cli));

    expect(options.template).toMatchObject({ 
      directory: "layouts", 
      file: "default", 
      type: "hb"
    });
  });
});