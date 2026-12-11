import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { tableFromSearch, tableQuerySuffix } from "./table-param";

/**
 * Hydration lock for issue #35: the QR `?table=` value must never take part in
 * the first render of `PublicMenuClient`. It is read in an effect after mount
 * and appended to hrefs by a pure helper. No DOM/component test framework —
 * the SSR half is a source lock, the parsing/encoding half is pure.
 */

describe("tableFromSearch (#35)", () => {
  it("reads a table value from a search string with no browser", () => {
    expect(tableFromSearch("?table=12")).toBe("12");
    expect(tableFromSearch("?lang=en&table=42")).toBe("42");
  });

  it("returns empty for missing, empty and whitespace-only values", () => {
    expect(tableFromSearch("")).toBe("");
    expect(tableFromSearch("?lang=fa")).toBe("");
    expect(tableFromSearch("?table=")).toBe("");
    expect(tableFromSearch("?table=%20%20")).toBe("");
    expect(tableFromSearch("?table=   ")).toBe("");
  });

  it("keeps QR table labels as written, including non-numeric ones", () => {
    expect(tableFromSearch("?table=۴")).toBe("۴");
    expect(tableFromSearch("?table=VIP%201")).toBe("VIP 1");
    expect(tableFromSearch("?table=A%2FB")).toBe("A/B");
  });

  it("takes the first table param and never throws on odd input", () => {
    expect(tableFromSearch("?table=5&table=6")).toBe("5");
    expect(tableFromSearch("not a query at all")).toBe("");
    expect(() => tableFromSearch("?table=%ZZ")).not.toThrow();
  });
});

describe("tableQuerySuffix (#35)", () => {
  it("omits the suffix when there is no table", () => {
    expect(tableQuerySuffix("")).toBe("");
    expect(tableQuerySuffix("   ")).toBe("");
  });

  it("encodes the table for language and checkout hrefs", () => {
    expect(tableQuerySuffix("12")).toBe("&table=12");
    expect(tableQuerySuffix("VIP 1")).toBe("&table=VIP%201");
    expect(tableQuerySuffix("A/B")).toBe("&table=A%2FB");
    expect(tableQuerySuffix(" ۴ ")).toBe("&table=%DB%B4");
  });
});

describe("PublicMenuClient SSR-safe table (#35)", () => {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), "src/components/menus/PublicMenuClient.tsx"),
    "utf8"
  );

  it("starts from the same literal value on server and client", () => {
    expect(source).toMatch(/const \[table, setTable\] = useState\(""\)/);
  });

  it("touches the browser only after the first render", () => {
    expect(source.indexOf("window.")).toBeGreaterThan(
      source.indexOf("useEffect(")
    );
    expect(source).toContain(
      "setTable(tableFromSearch(window.location.search))"
    );
  });

  it("builds every table-bearing href through the pure helper", () => {
    expect(source.match(/tableQuerySuffix\(table\)/g)?.length).toBe(2);
    expect(source).not.toContain("&table=${encodeURIComponent(table)}");
    // The language-redirect effect must read the current URL itself, not the
    // state that has not been applied on the first commit yet.
    expect(source).toContain("const currentTable = tableFromSearch(");
    expect(source).toContain("tableQuerySuffix(currentTable)");
  });

  it("keeps the customer-facing translation rules intact", () => {
    expect(source).toContain("usePublicStrings()");
    expect(source).toContain("languageLabel(code)");
    expect(source).not.toContain('dir="rtl"');
    expect(source).not.toContain('dir="ltr"');
  });
});
