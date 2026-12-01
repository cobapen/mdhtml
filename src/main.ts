#! /usr/bin/env node
import { Command, Help, Option } from "commander";
import pkg from "../package.json" with { type: "json" };
import type { CliOptions } from "./config.js";

class MdHtmlCommand extends Command {
  override createHelp(): Help {
    const help = super.createHelp();
    help.optionTerm = (option) => {
      return option.short ? option.flags : `    ${option.flags}`;
    };
    return help;
  }
}

const program = new MdHtmlCommand();

program
  .name("mdhtml")
  .argument("[input]", "Input file or directory")
  .addOption(new Option("-o, --output <path>", "Output filename or directory"))
  .addOption(new Option("-t, --template <file>", "HTML template"))
  .addOption(new Option("--templates <dir>", "HTML template (directory)"))
  .addOption(new Option("-c, --config <file>", "Use config file"))
  .addOption(new Option("--clean", "Delete output directory before conversion"))
  .addOption(new Option("-w, --watch", "Run in watch mode"))
  .addOption(new Option("--ignore <pattern>", "Ignore files (glob/file)").argParser(multiple).default([] as string[]))
  .addOption(new Option("--filter <pattern>", "Filter files (glob/file)").argParser(multiple).default([] as string[]).hideHelp())
  .addOption(new Option("-q, --quiet", "Run in quiet mode"))
  .addOption(new Option("--math [file]", "Generate math stylesheet").hideHelp())
  .addOption(new Option("--math-font-url <path>", "Set math font").hideHelp())
  .addOption(new Option("--stdout", "Print to stdout (file mode only)").hideHelp())
  .version(pkg.version)
  .action(async (input: string|undefined, options: CliOptions) => {
    const { MdHtmlApp, MdHtmlError } = await import("./mdhtml.js");

    try {
      await MdHtmlApp.runFromCLI(input, options);
    }
    catch (err: unknown) {
      if (err instanceof MdHtmlError) {
        console.error(`Error: ${err.message}`);
        process.exitCode = 1;
      }
      else {
        throw err;
      }
    }
  });

await program.parseAsync(process.argv);

function multiple(val: string, prev: string[]) {
  prev.push(val);
  return prev;
}
