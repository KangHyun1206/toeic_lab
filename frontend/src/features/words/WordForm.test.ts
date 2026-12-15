import { describe, expect, it } from "vitest";
import { toFormState, toPayload } from "./WordForm";

describe("WordForm payload", () => {
  it("parses line-based fields into the standard import shape", () => {
    const f = {
      ...toFormState(),
      word: " applicant ",
      number: "2",
      day: "1",
      meanings: "noun | 지원자 | 지원자; 신청자\n후보",
      collocations: "qualified applicant | 자격을 갖춘 지원자",
      relations: "apply | derivative\napplication",
      examples: "All applicants must submit a résumé. | 모든 지원자는 이력서를 제출해야 한다.",
      spellings: "applicant",
    };
    const p = toPayload(f);
    expect(p.word).toBe("applicant");
    expect(p.number).toBe(2);
    expect(p.meanings).toEqual([
      { partOfSpeech: "noun", meaning: "지원자", acceptedAnswers: ["지원자", "신청자"] },
      { partOfSpeech: "other", meaning: "후보", acceptedAnswers: [] },
    ]);
    expect(p.relatedWords[1]).toEqual({ word: "application", type: "derivative" });
    expect(p.examples[0].translation).toContain("이력서");
  });
});
