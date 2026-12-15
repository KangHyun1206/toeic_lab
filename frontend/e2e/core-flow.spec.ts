/**
 * Core E2E flow: import → study (hide/mark/complete) → test (draft survives reload) → grade
 * → wrong-only retest → review center → statistics/dashboard. Also asserts no external network requests.
 */
import { expect, type Page, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const sample = JSON.parse(readFileSync(join(here, "..", "..", "data", "vocabulary", "sample", "sample_words.json"), "utf-8")).words;

interface W { id: number; word: string; meanings: { meaning: string }[] }

function trackExternal(page: Page) {
  const external: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (!["127.0.0.1", "localhost"].includes(u.hostname) && u.protocol.startsWith("http")) external.push(r.url());
  });
  return external;
}

test("full learning loop", async ({ page }) => {
  const external = trackExternal(page);

  // 1. empty state
  await page.goto("/");
  await expect(page.getByText("아직 등록된 어휘가 없습니다")).toBeVisible();

  // 2. import via JSON paste
  await page.goto("/words?tab=import");
  await page.getByRole("tab", { name: "JSON 붙여넣기" }).click();
  await page.getByLabel("가져올 데이터").fill(JSON.stringify(sample));
  await page.getByRole("button", { name: "미리보기 · 검증" }).click();
  const summary = page.getByTestId("import-summary");
  await expect(summary).toContainText("전체40");
  await expect(summary).toContainText("신규40");
  await page.getByRole("button", { name: "가져오기 실행" }).click();
  await expect(page.getByText("가져오기 완료: 신규 40개")).toBeVisible();

  // re-import -> all duplicates, nothing new
  await page.getByLabel("가져올 데이터").fill(JSON.stringify(sample));
  await page.getByRole("button", { name: "미리보기 · 검증" }).click();
  await expect(summary).toContainText("신규0");
  await expect(summary).toContainText("중복40");
  await page.getByRole("button", { name: "가져오기 실행" }).click();
  await expect(page.getByText("가져오기 완료: 신규 0개")).toBeVisible();

  // 3. study: hide English, mark review, complete
  await page.goto("/study?type=study_set&day=1&set_index=1");
  await expect(page.getByTestId("study-row")).toHaveCount(20);
  await page.getByRole("switch", { name: "영어 숨기기" }).click();
  await expect(page.getByRole("button", { name: "단어 보기" })).toHaveCount(20);
  await expect(page.getByText("apply", { exact: true })).toHaveCount(0);
  await page.getByRole("switch", { name: "영어 숨기기" }).click();
  await page.getByRole("switch", { name: "뜻 숨기기" }).click();
  await expect(page.getByRole("button", { name: "뜻 보기" })).toHaveCount(20);
  await expect(page.getByText("· 자격을 갖춘 지원자")).toHaveCount(0); // collocation translations hidden too
  await page.getByRole("button", { name: "뜻 보기" }).first().click();
  await expect(page.getByRole("button", { name: "뜻 보기" })).toHaveCount(19);
  await page.getByRole("switch", { name: "뜻 숨기기" }).click();
  await page.getByTestId("study-row").nth(0).getByRole("button", { name: "표시" }).click();
  await expect(page.getByTestId("study-row").nth(0).getByRole("button", { name: "표시됨" })).toBeVisible();
  await page.getByRole("button", { name: "학습 완료" }).click();
  await expect(page.getByText("학습 완료: 20개 (신규 20개)")).toBeVisible();

  // 4. test this range (20 questions, mixed 50:50)
  await page.getByRole("button", { name: "이 범위로 테스트" }).click();
  await expect(page.getByTestId("available-count")).toContainText("20개");
  await page.getByRole("button", { name: "테스트 시작" }).click();
  await expect(page).toHaveURL(/\/tests\/\d+$/);
  const testId = Number(page.url().split("/").pop());
  await expect(page.getByTestId("answer-20")).toBeVisible();
  await expect(page.getByText("Part A. 영어 → 한국어")).toBeVisible();
  await expect(page.getByText("Part B. 한국어 → 영어")).toBeVisible();

  const words: W[] = (await (await page.request.get("/api/words?page_size=500")).json()).items;
  const byWord = new Map(words.map((w) => [w.word, w]));
  // several words can share a Korean meaning (hire/employ = 고용하다); the test shows a first-letter hint then
  const koToEn = (prompt: string, detail: string | null) => {
    const cands = words.filter((w) => w.meanings.map((m) => m.meaning).join(" / ") === prompt);
    const hint = detail?.match(/([a-zA-Zé])_+ \(/)?.[1];
    return (cands.find((w) => !hint || w.word.startsWith(hint)) ?? cands[0]).word;
  };
  const t = await (await page.request.get(`/api/tests/${testId}`)).json();
  expect(t.questions.filter((q: { direction: string }) => q.direction === "en_ko")).toHaveLength(10);
  expect(t.questions[0]).not.toHaveProperty("expected");

  // answer 17 correctly, leave 3 unanswered
  for (const [i, q] of t.questions.entries()) {
    if (i >= 17) break;
    const ans = q.direction === "en_ko" ? byWord.get(q.prompt)!.meanings[0].meaning.split(",")[0] : koToEn(q.prompt, q.prompt_detail);
    await page.getByTestId(`answer-${i + 1}`).fill(ans);
  }
  await expect(page.getByTestId("answered-count")).toHaveText("17/20");
  await expect(page.getByText("자동 저장됨")).toBeVisible();
  await page.waitForTimeout(1200);

  // 5. reload keeps answers and question order
  await page.reload();
  await expect(page.getByTestId("answered-count")).toHaveText("17/20");
  const firstPrompt = t.questions[0].prompt;
  await expect(page.getByText(firstPrompt, { exact: true }).first()).toBeVisible();

  // 6. submit with Ctrl+Enter -> unanswered warning -> grade
  await page.getByTestId("answer-18").focus();
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText("미응답 3문항")).toBeVisible();
  await page.getByRole("button", { name: "제출하고 채점" }).click();
  await expect(page.getByRole("heading", { name: `테스트 #${testId} 결과` })).toBeVisible();
  await expect(page.getByTestId("result-row")).toHaveCount(20);
  const graded = await (await page.request.get(`/api/tests/${testId}`)).json();
  expect(graded.result.counts).toMatchObject({ correct: 17, dont_know: 3 });
  expect(graded.score).toBe(85);
  await expect(page.getByText("85", { exact: true })).toBeVisible();

  // double submit is a no-op
  const again = await (await page.request.post(`/api/tests/${testId}/submit`, { headers: { "X-TOEIC-Lab": "1" }, data: {} })).json();
  expect(again.already_submitted).toBe(true);

  // 7. manual regrade: 'dont_know' -> partial, score updates
  await page.getByLabel("20번 판정 변경").selectOption("partial");
  await expect(page.getByText("채점을 '부분 정답'(으)로 변경했습니다")).toBeVisible();
  expect((await (await page.request.get(`/api/tests/${testId}`)).json()).score).toBe(87.5);

  // 8. wrong-only retest -> 2 remaining dont_know questions
  await page.getByRole("button", { name: /오답만 재시험/ }).click();
  await expect(page).toHaveURL(/\/tests\/\d+$/);
  await expect(page.getByTestId("answer-2")).toBeVisible();
  await expect(page.getByTestId("answer-3")).toHaveCount(0);

  // 9. review center lists wrong words + manual mark
  await page.goto("/reviews?category=recent_wrong");
  await expect(page.getByRole("tab", { name: /최근 오답/ })).toContainText("3");
  await page.goto("/reviews?category=manual");
  await expect(page.getByRole("button", { name: "apply", exact: true })).toBeVisible();

  // 10. dashboard + statistics reflect real data
  await page.goto("/");
  await expect(page.getByText("20 / 100")).toBeVisible();
  await expect(page.getByText("87.5점", { exact: true })).toBeVisible();
  await page.goto("/stats");
  await expect(page.getByText("누적 학습 어휘").locator("..")).toContainText("20");

  // 11. data persists across a fresh browser context (server-side storage)
  const ctx2 = await page.context().browser()!.newContext({ baseURL: "http://127.0.0.1:8765" });
  const p2 = await ctx2.newPage();
  await p2.goto("/words");
  await expect(p2.getByTestId("word-row")).toHaveCount(40);
  await ctx2.close();

  expect(external, "no external network requests").toEqual([]);
});
