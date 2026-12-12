import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseLocale, translate, translateMessage } from "@/lib/i18n/translate";
import { zh } from "@/lib/i18n/zh";
import { catalogs } from "@/modules/student/i18n/core";

const root = join(process.cwd(), "src");
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}
const files = sourceFiles(root).filter(
  (path) => !path.replaceAll("\\", "/").includes("/i18n/"),
);
const usesStudentCatalog = (path: string) =>
  /import\s*\{[^}]*\buseLocale\b[^}]*\}\s*from ["'][^"']*i18n\/provider["']/.test(
    readFileSync(path, "utf8"),
  );
const literal = String.raw`"((?:[^"\\]|\\.)*)"`;
const unescape = (value: string) => JSON.parse(`"${value}"`) as string;
function collect(pattern: string, only?: (path: string) => boolean) {
  const found = new Set<string>();
  for (const path of files.filter(only ?? (() => true))) {
    for (const match of readFileSync(path, "utf8").matchAll(
      new RegExp(pattern, "g"),
    ))
      found.add(unescape(match[1]));
  }
  return [...found];
}
const placeholders = (text: string) =>
  [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

// Keys passed through variables (status codes, view and dialog labels).
const dynamicKeys = [
  "waiting",
  "called",
  "completed",
  "skipped",
  "cancelled",
  "expired",
  "Overview",
  "Station overview",
  "Pickup queue",
  "Operations Agent",
  "Station settings",
  "Staff",
  "Manager",
  "Pause ticket issuance?",
  "Confirm parcel pickup",
  "Review announcement",
];

describe("i18n dictionary", () => {
  const pattern = String.raw`\b(?:t|msg)\(\s*` + literal;
  const uiKeys = collect(pattern, (path) => !usesStudentCatalog(path));
  const studentUiKeys = collect(pattern, usesStudentCatalog);

  it("finds the wrapped UI strings", () => {
    expect(uiKeys.length + studentUiKeys.length).toBeGreaterThan(250);
    expect(studentUiKeys.length).toBeGreaterThan(80);
  });

  it("has a Chinese translation for every UI string", () => {
    const missing = [...uiKeys, ...dynamicKeys].filter((key) => !zh[key]);
    expect(missing).toEqual([]);
    // Keyed student messages use a different dictionary, but retain the same
    // coverage requirement. Never accept a key solely because it looks keyed.
    expect(
      studentUiKeys.filter(
        (key) =>
          !Object.hasOwn(catalogs.en, key) ||
          !Object.hasOwn(catalogs["zh-CN"], key),
      ),
    ).toEqual([]);
  });

  it("keeps the same placeholders in every translation", () => {
    const mismatched = Object.entries(zh).filter(
      ([key, value]) => placeholders(key).join() !== placeholders(value).join(),
    );
    expect(mismatched).toEqual([]);
  });

  it("translates user-facing service and error messages", () => {
    const messages = [
      ...collect(
        String.raw`(?:StudentError|StaffClientError)\(\s*"[A-Z_]+",\s*` +
          literal,
      ),
      ...collect(String.raw`\b(?:setAuthError|setReadError)\(\s*` + literal),
      ...collect(String.raw`^\s+[A-Z_]+:\s*` + literal + ",", (path) =>
        /live-(api|client)\.ts$/.test(path),
      ),
      ...collect(String.raw`staffRecommendations\.push\(\s*` + literal),
      ...collect(String.raw`\btext:\s*` + literal, (path) =>
        path.endsWith("staff/workspace.tsx"),
      ),
    ];
    expect(messages.length).toBeGreaterThan(40);
    const missing = messages.filter(
      (message) => translateMessage("zh", message) === message,
    );
    expect(missing).toEqual([]);
  });
});

describe("translate", () => {
  it("defaults to English and only accepts known locales", () => {
    expect(parseLocale(undefined)).toBe("en");
    expect(parseLocale("fr")).toBe("en");
    expect(parseLocale("zh")).toBe("zh");
  });

  it("keeps English text unchanged and fills placeholders", () => {
    expect(translate("en", "Get a Ticket")).toBe("Get a Ticket");
    expect(translate("en", "~{minutes} min", { minutes: 6 })).toBe("~6 min");
    expect(translate("zh", "~{minutes} min", { minutes: 6 })).toBe("约 6 分钟");
  });

  it("falls back to English for unknown text", () => {
    expect(translate("zh", "Brand new sentence.")).toBe("Brand new sentence.");
    expect(translateMessage("zh", "LLM reply text.")).toBe("LLM reply text.");
  });

  it("translates dynamic runtime messages", () => {
    expect(
      translateMessage(
        "zh",
        "Too many requests. Wait before retrying the same request. Retry after 12 seconds.",
      ),
    ).toBe("请求过于频繁，请稍候再重试同一请求。请在 12 秒后重试。");
    expect(translateMessage("zh", "A007 skipped.")).toBe("A007 已过号。");
    expect(
      translateMessage("zh", "Operating hours saved: 13:00–18:00 daily."),
    ).toBe("营业时间已保存：每天 13:00–18:00。");
    expect(translateMessage("en", "A007 skipped.")).toBe("A007 skipped.");
  });
});
