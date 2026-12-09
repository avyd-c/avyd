import { describe, expect, it } from "vitest";
import { toCsv } from "./csv";

/**
 * The export is read by a spreadsheet, so the three rules that matter are
 * exact: BOM first, CRLF between rows, and RFC 4180 quoting.
 */

const BOM = "\uFEFF";

describe("toCsv", () => {
  it("starts with a UTF-8 BOM", () => {
    const csv = toCsv([["تاریخ", "درآمد"]]);
    expect(csv.startsWith(BOM)).toBe(true);
  });

  it("joins cells with commas and rows with CRLF", () => {
    expect(toCsv([["a", "b"], [1, 2]])).toBe(`${BOM}a,b\r\n1,2\r\n`);
  });

  it("writes numbers as-is, without Persian digits or grouping", () => {
    expect(toCsv([[1250000, -3.5]])).toBe(`${BOM}1250000,-3.5\r\n`);
  });

  it("quotes a cell containing a comma", () => {
    expect(toCsv([["a,b"]])).toBe(`${BOM}"a,b"\r\n`);
  });

  it("quotes a cell containing a line break", () => {
    expect(toCsv([["line\nbreak"]])).toBe(`${BOM}"line\nbreak"\r\n`);
  });

  it("doubles embedded quotes and wraps the cell", () => {
    expect(toCsv([['he said "hi"']])).toBe(
      `${BOM}"he said ""hi"""\r\n`
    );
  });

  it("keeps a plain Persian header unquoted", () => {
    expect(toCsv([["تعداد سفارش", "درآمد"]])).toBe(
      `${BOM}تعداد سفارش,درآمد\r\n`
    );
  });

  it("defuses a string a spreadsheet would treat as a formula", () => {
    expect(toCsv([["=SUM(A1:A2)"]])).toBe(`${BOM}'=SUM(A1:A2)\r\n`);
    expect(toCsv([["+1", "-1", "@cmd"]])).toBe(`${BOM}'+1,'-1,'@cmd\r\n`);
  });

  it("leaves a negative number numeric", () => {
    expect(toCsv([[-3.5]])).toBe(`${BOM}-3.5\r\n`);
  });

  it("produces only the BOM for no rows", () => {
    expect(toCsv([])).toBe(BOM);
  });
});
