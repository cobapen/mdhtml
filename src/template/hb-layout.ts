
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import Handlebars from "handlebars";
import { assertTextFile, FsFile, FsFile_Text } from "../frostsmith.js";
import { HtmlRenderer } from "../layout.js";
import { defaultTemplate } from "./presets/default.js";
import { plainTemplate } from "./presets/plain.js";

export function hbRenderer(defaultLayout: string, layoutDir?: string): HtmlRenderer {
  const templateProvider = new TemplateProvider(layoutDir);
  return async (file: FsFile) => {
    assertTextFile(file);
    const template = await templateProvider.resolveTemplate(file.meta?.layout ?? defaultLayout);
    return applyTemplate(file, template);
  };
}

function applyTemplate(file: FsFile_Text, template: HtmlTemplate): string {
  // const title =  meta.title === "string" ? meta.title : "";
  
  // const vars = {
  //   ...meta,
  //   title,
  //   date: new Date(Date.now()),
  // };
  
  // for (const v of template.varsList) {
  //   if (!(v.name in vars))
  //     vars[v.name] = "";
  // }
  
  // -- Render HTML template
  let html = template.render(file);

  return html;
}


// ======================================================================

export class HtmlTemplate {
  readonly content: string;
  readonly varsList: Placeholders[];
  readonly #compiled: HandlebarsTemplateDelegate;

  constructor(content: string) {
    this.content = content;
    const ast = Handlebars.parse(content);
    this.#compiled = Handlebars.compile(ast, { noEscape: false });

    const scanner = new TemplateScanner();
    scanner.accept(ast);
    this.varsList = scanner.placeholders;
  } 

  render(file: FsFile): string {
    assertTextFile(file);
    const mathcss = file.content.includes("<mjx-") ? file.cache?.mathcss : undefined;
    return this.#compiled({
      ...file,
      ...file.meta,
      content: file.content,
      date: new Date(),
      ...(mathcss ? { mathcss } : {}),
    });
  }

  accepts(name: string): boolean {
    return this.varsList.some(v => v.name === name);
  }
}

// ===========================================================================

interface Placeholders {
  name: string;
}

class TemplateScanner extends Handlebars.Visitor {
  placeholders: Placeholders[] = [];
  override MustacheStatement(m: hbs.AST.MustacheStatement): void {
    if (m.path.type === "PathExpression") {
      this.placeholders.push({ name: (m.path as hbs.AST.PathExpression).original });
    }
    else if (m.path.type === "StringLiteral") {
      this.placeholders.push({ name: (m.path as hbs.AST.StringLiteral).original });
    }
  }
}

// ===========================================================================

export class TemplateProvider {
  private readonly layoutDir: string;
  readonly cache: Record<string, HtmlTemplate>;

  constructor(layoutDir?: string) {
    this.layoutDir = layoutDir ?? process.cwd();
    this.cache = { ...predefinedTemplates };
  }

  static get embed(): Record<EmbedTemplateName, HtmlTemplate> { return predefinedTemplates; }
  static get defaultTemplateName(): EmbedTemplateName { return "default"; }

  isPredefined(name: string): name is EmbedTemplateName {
    return predefinedTemplateNames.includes(name as EmbedTemplateName);
  }
  fromCache(name: string): HtmlTemplate | undefined {
    return this.cache[name];
  }
  fromCacheOrDefault(name: string): HtmlTemplate {
    return this.cache[name] ?? TemplateProvider.embed.default;
  }
  setCache(name: string, tmpl: HtmlTemplate): void {
    this.cache[name] = tmpl;
  }

  async resolveTemplate(template: string, useCache: boolean = true): Promise<HtmlTemplate> {

    if (template === undefined || template.trim().length === 0) {
      return TemplateProvider.embed.default;
    }
    if (useCache && this.cache[template]) {
      return this.cache[template];
    }
    const templatePaths = [resolve(this.layoutDir, template)];

    for (const templatePath of templatePaths) {
      if (existsSync(templatePath)) {
        const content = await readFile(templatePath, "utf-8");
        const tmpl = new HtmlTemplate(content);
        this.cache[template] = tmpl;
        return tmpl;
      }
    }

    if (this.isPredefined(template)) {
      return TemplateProvider.embed[template];
    }

    console.warn(`Template file not found: ${template}`);
    return TemplateProvider.embed.default;
  }
}


// ===========================================================================

const predefinedTemplateNames = ["none", "default", "plain"] as const;
type EmbedTemplateName = typeof predefinedTemplateNames[number];

const predefinedTemplates = {
  none: new HtmlTemplate("{{{content}}}"),
  default: new HtmlTemplate(defaultTemplate),
  plain: new HtmlTemplate(plainTemplate),
} satisfies Record<EmbedTemplateName, HtmlTemplate>;


