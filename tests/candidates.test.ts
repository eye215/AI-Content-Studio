import { describe, expect, it } from "vitest";
import { parseScores, readiness } from "../src/server/production/candidates";

describe("topic recommendation", () => {
  it("parses well-formed model output", () => {
    const raw =
      'note {"items":[{"n":1,"score":72,"reason":"넓은 타깃","hook":"웹과 앱 차이?"},{"n":2,"score":55,"reason":"","hook":""}]}';
    expect(parseScores(raw)).toEqual([
      { n: 1, score: 72, reason: "넓은 타깃", hook: "웹과 앱 차이?" },
      { n: 2, score: 55, reason: "", hook: "" },
    ]);
  });

  it("salvages items when one entry is malformed", () => {
    const raw =
      '{"items":[{"n":9,"score":78,"reason":"호기심 큼","hook":"웹페이지는 뭘로?"},{"n":10,"score":73,"reason":"현실적 진입점","hook "남이 만든 코드도?"},{"n":11,"score":65,"reason":"혼란 해소","hook":"AI 차이?"}]}';
    const items = parseScores(raw);
    expect(items.map((x) => x.n)).toEqual([9, 10, 11]);
    expect(items[1]).toMatchObject({ score: 73, hook: "남이 만든 코드도?" });
  });

  it("returns nothing for unusable output", () => {
    expect(parseScores("죄송합니다")).toEqual([]);
  });

  it("gates products without verified rights and personal stories", () => {
    expect(
      readiness("product_research", { rights_status: "not_verified" }).level,
    ).toBe("blocked");
    expect(
      readiness("internal_archive", { requires_privacy_review: true }).level,
    ).toBe("review");
    const consented = readiness("internal_archive", {
      requires_privacy_review: true,
      owner_consented: true,
    });
    expect(consented.level).toBe("ready");
    expect(consented.notes).toContain("본인 경험담 · 타인·회사 실명 제외");
    const lesson = readiness("curriculum", { fact_check_status: "pending" });
    expect(lesson.level).toBe("ready");
    expect(lesson.notes).toContain("대본 사실 확인 필요");
  });
});

describe("seqOf", () => {
  it("uses the archive episode number, else the 1-based curriculum index", async () => {
    const { seqOf } = await import("../src/server/production/candidates");
    expect(seqOf({ candidate_no: 6, story_no: 3 })).toBe(6);
    expect(seqOf({ index: "0", sequence: "1" })).toBe(1);
    expect(seqOf({ sku: "1" })).toBeNull();
  });
});
