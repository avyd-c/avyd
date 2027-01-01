import { describe, expect, it } from "vitest";
import {
  draftAfterImport,
  draftFromCsv,
  emptyImportDraft,
} from "./import-draft";

const csv = (rows: string[]) => ["name,unit,minStock", ...rows].join("\n");

describe("draftFromCsv", () => {
  it("keeps the file name and the schema-valid rows", () => {
    const draft = draftFromCsv("انبار.csv", csv(["آرد,kg,5", "شکر,g,2"]));
    expect(draft.fileName).toBe("انبار.csv");
    expect(draft.rows).toHaveLength(2);
    expect(draft.rows[0]).toMatchObject({
      name: "آرد",
      unit: "kg",
      minStock: 5,
    });
    expect(draft.invalidCount).toBe(0);
    expect(draft.truncated).toBe(0);
  });

  it("drops schema-invalid rows instead of submitting them", () => {
    // an unknown unit and a negative minStock are both rejected by the schema
    const draft = draftFromCsv("bad.csv", csv(["آرد,جعبه,5", "شکر,kg,-2"]));
    expect(draft.rows).toHaveLength(0);
    expect(draft.invalidCount).toBe(2);
    expect(draft.invalidRows).toEqual([
      { row: 1, message: "واحد معتبر انتخاب کنید" },
      { row: 2, message: "حد هشدار موجودی منفی نباشد" },
    ]);
  });

  it("numbers invalid rows among the candidate rows, valid ones included", () => {
    const draft = draftFromCsv(
      "mixed.csv",
      csv(["آرد,kg,5", "شکر,جعبه,2", "نمک,kg,1"])
    );
    expect(draft.rows).toHaveLength(2);
    expect(draft.invalidCount).toBe(1);
    expect(draft.invalidRows).toEqual([
      { row: 2, message: "واحد معتبر انتخاب کنید" },
    ]);
  });

  it("starts with no invalid rows on a clean file", () => {
    const draft = draftFromCsv("انبار.csv", csv(["آرد,kg,5"]));
    expect(draft.invalidRows).toEqual([]);
    expect(emptyImportDraft().invalidRows).toEqual([]);
  });

  it("reports rows cut by the 40-row cap", () => {
    const body = Array.from({ length: 45 }, (_, i) => `آیتم ${i},kg,1`);
    const draft = draftFromCsv("big.csv", csv(body));
    expect(draft.rows).toHaveLength(40);
    expect(draft.truncated).toBe(5);
  });

  it("returns an empty draft for a headerless file", () => {
    const draft = draftFromCsv("empty.csv", "   \n");
    expect(draft.rows).toEqual([]);
    expect(draft.fileName).toBe("empty.csv");
  });
});

describe("draftAfterImport", () => {
  it("clears rows, counts and file name after a successful import", () => {
    const draft = draftFromCsv("انبار.csv", csv(["آرد,kg,5"]));
    expect(draft.rows).toHaveLength(1);
    expect(draftAfterImport(draft, true)).toEqual(emptyImportDraft());
  });

  it("keeps the batch on failure so the owner can retry it", () => {
    const draft = draftFromCsv("انبار.csv", csv(["آرد,kg,5"]));
    const kept = draftAfterImport(draft, false);
    expect(kept).toBe(draft);
    expect(kept.rows).toHaveLength(1);
    expect(kept.fileName).toBe("انبار.csv");
  });
});
