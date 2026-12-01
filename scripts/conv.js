import { MdHtmlApp } from "../lib/mdhtml.js";

await MdHtmlApp.runFromCLI("docs", {
  output: "build",
  config: "docs/config.yml"
});
