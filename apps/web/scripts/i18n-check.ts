import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { languageSchema } from "@lucerna/schema";
import { checkTranslations } from "./check-translations.ts";

const src = path.resolve(import.meta.dirname, "../src");
const read = (file: string) => readFileSync(path.join(src, file), "utf8");

const locales = Object.fromEntries(
  languageSchema.options.map((language) => [
    language,
    JSON.parse(read(`i18n/${language}.json`)) as unknown,
  ]),
);
const sources = globSync("**/*.{ts,tsx}", { cwd: src }).map((file) => ({
  path: `src/${file}`,
  text: read(file),
}));

const problems = checkTranslations(locales, sources);
for (const problem of problems) console.error(problem);
console.log(`Translations: ${sources.length} source files, ${problems.length} problems.`);
if (problems.length > 0) process.exitCode = 1;
