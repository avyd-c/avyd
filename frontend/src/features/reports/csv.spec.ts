import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadCsv, toCsv } from "./csv";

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

/**
 * `downloadCsv` is the DOM side effect. The node test environment has no
 * document, so the anchor, the object URL and the window guard are stubbed;
 * fake timers prove the URL outlives the click instead of being revoked in the
 * same tick, which makes Firefox drop the download.
 */

const makeAnchor = () => ({
  href: "",
  download: "",
  click: vi.fn(),
  remove: vi.fn(),
});

describe("downloadCsv", () => {
  const createObjectURL = vi.fn(() => "blob:report");
  const revokeObjectURL = vi.fn();
  let anchor: ReturnType<typeof makeAnchor>;

  beforeEach(() => {
    vi.useFakeTimers();
    createObjectURL.mockClear();
    revokeObjectURL.mockClear();
    anchor = makeAnchor();
    vi.stubGlobal("window", {});
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
    vi.stubGlobal("document", {
      createElement: () => anchor,
      body: { appendChild: vi.fn() },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("points the anchor at the object URL and clicks it", () => {
    downloadCsv("report.csv", [["a", 1]]);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchor.href).toBe("blob:report");
    expect(anchor.download).toBe("report.csv");
    expect(anchor.click).toHaveBeenCalledTimes(1);
  });

  it("does not revoke the object URL in the same tick as the click", () => {
    downloadCsv("report.csv", [["a", 1]]);
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });

  it("revokes the object URL once the deferred timer fires", () => {
    downloadCsv("report.csv", [["a", 1]]);
    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:report");
  });
});
