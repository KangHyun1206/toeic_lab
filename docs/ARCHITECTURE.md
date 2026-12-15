# TOEIC Lab — ARCHITECTURE

## 1. 구성
```
Browser (React SPA) ──HTTP──> FastAPI (127.0.0.1:8000) ──SQLAlchemy──> SQLite (data/toeic.db)
```
- **운영 실행(start.ps1)**: 프론트엔드를 `frontend/dist`로 빌드하고 FastAPI가 정적 파일과 `/api/*`를 함께 서빙 → 프로세스 1개, 포트 1개.
- **개발 실행(start.ps1 -Dev)**: Vite(5173, `/api` 프록시) + uvicorn `--reload`.
- 외부 네트워크 요청 없음. 폰트·아이콘 모두 로컬 번들.

## 2. 기술 스택
Frontend: React 19, TypeScript, Vite, Tailwind CSS v4, shadcn/ui 방식 컴포넌트(직접 포함), Lucide, TanStack Query, React Router, Zod, Recharts, sonner.
Backend: Python 3.12+ (개발 환경 3.14), FastAPI, SQLAlchemy 2, Pydantic 2, Alembic, SQLite, tzdata(Windows의 Asia/Seoul).
Test: Pytest, Vitest + React Testing Library, Playwright.

## 3. 디렉터리
```
backend/app/
  api/            라우터 (words, imports, study, tests, reviews, dashboard, statistics, settings, backup)
  models/         SQLAlchemy 모델
  schemas/        Pydantic 스키마
  repositories/   조회 헬퍼 (단어 로딩, 범위 → 단어 ID)
  services/
    grading.py         채점 (순수 함수)
    review_scheduler.py 숙련도·간격 반복 (순수 함수 + 재계산)
    test_generator.py  출제
    word_importer.py   파싱·검증·미리보기·반영
    progress.py        진행 상태 집계/재생
    backup.py          SQLite 온라인 백업/복원
  clock.py        Asia/Seoul 날짜 유틸 (테스트에서 고정 가능)
  security.py     Origin/Host/커스텀 헤더 검사
backend/migrations/   Alembic
data/toeic.db, data/backups/, data/vocabulary/  (Git 제외, sample만 포함)
```

## 4. 데이터 모델
어휘 데이터(words 계열)와 학습 이력(progress/test/log 계열)을 분리한다.

| 테이블 | 주요 컬럼 | 비고 |
|---|---|---|
| words | id, number(UNIQUE, null 허용), word, word_key(UNIQUE, 정규화 키), phonetic, day, category, source, is_sample, memo, archived_at, created_at, updated_at | 중복 방지는 word_key |
| word_meanings | id, word_id FK, position, part_of_speech, meaning | |
| meaning_answers | id, meaning_id FK, answer, origin(import/user) | 한국어 허용 답안 |
| word_spellings | id, word_id FK, spelling, origin | 영어 허용 철자 |
| word_collocations | id, word_id FK, position, phrase, meaning | |
| word_relations | id, word_id FK, related_word, relation_type(derivative/synonym/antonym/confusable), note | |
| word_examples | id, word_id FK, position, sentence, translation | |
| study_sets | id, day, set_index, title, word_count, UNIQUE(day,set_index) | 묶음 크기 기준으로 재생성 |
| study_set_words | study_set_id FK, word_id FK, position | |
| word_study_state | word_id PK/FK, first_studied_date, last_studied_at, study_count, manual_review, manual_review_at | 수동 복습 표시는 여기(알고리즘과 분리) |
| word_progress | id, word_id FK, direction(en_ko/ko_en), level, stage, total_tests, correct/partial/wrong/dont_know_count, streak, last_result, last_tested_at, next_review_date, mastered_at, UNIQUE(word_id,direction) | 재생 가능한 캐시 |
| test_sessions | id, status(in_progress/submitted/abandoned), config(JSON), seed, mode, scope_label, scope_total, parent_id, created_at, submitted_at, elapsed_seconds, time_limit_seconds, score 집계 | |
| test_answers | id, session_id FK, position, part, word_id FK, direction, prompt, prompt_detail, expected(JSON 스냅샷), user_answer, verdict, auto_verdict, verdict_source(auto/manual), needs_review, note, answered_date | 문제·정답 스냅샷 |
| study_logs | id, log_date, kind(study/test), word_count, duration_seconds, ref_id, created_at | 학습량·연속일·시간 |
| settings | key PK, value(JSON), updated_at | |

인덱스: words(day, number), words(category), word_progress(next_review_date), test_answers(word_id, direction), study_logs(log_date), test_sessions(status, submitted_at).

## 5. 날짜 규칙
- 모든 "학습일"은 `Asia/Seoul` 기준 `date`. 서버 저장 시각은 UTC, 날짜 컬럼은 KST 날짜.
- `clock.today()` 하나로만 오늘을 구한다(테스트에서 monkeypatch).

## 6. 숙련도·간격 반복 알고리즘 (`review_scheduler.py`)
방향(en_ko, ko_en)별로 독립 상태를 가진다. 상태는 **해당 방향의 제출된 채점 결과를 시간순으로 재생**해서 계산하므로, 채점 수정 시 해당 단어·방향만 처음부터 재계산하면 항상 일관된다.

### 6.1 상태
- `stage` 0~5: 통과한 간격 복습 수. 오프셋 `O = [1,3,7,14,30]` (설정 가능).
- `next_review_date`: 다음 복습 예정일.
- `D0` = 최초 학습일(학습 완료 처리일 또는 첫 시험일 중 빠른 날).

### 6.2 이벤트 처리 (결과 r, 날짜 T)
초기: stage=0, next = D0 + O[0].
| 결과 | 처리 |
|---|---|
| 정답 & T ≥ next (예정일 도래) | stage += 1 (최대 5). stage<5면 next = T + (O[stage] − O[stage−1]), stage=5면 next = T + 2×O[4] (장기 유지) |
| 정답 & T < next (당일 반복/조기) | stage 유지, next 유지. 단, 직전이 오답이라 next=T+1인 경우도 유지 → **당일 재시험 정답은 장기 기억으로 인정하지 않음** |
| 부분 정답 | stage 유지, next = T+1 |
| 오답 / 모름 | stage = 0, next = T+1, `lapse`로 취약 표시 |

예: D0=12/1 학습 → 12/2 정답(stage1, next 12/4) → 12/4 정답(stage2, next 12/8) → 12/10(2일 늦음) 정답(stage3, next 12/17) … 늦게 복습하면 그 날짜 기준으로 간격을 이어간다(기한 초과 복습은 누락되지 않고 매일 "오늘 복습"에 포함).

### 6.3 숙련도 Level
| Level | 조건 |
|---|---|
| 0 미학습 | 해당 방향 시험 기록 없음 |
| 1 취약 | 마지막 결과가 오답/모름 |
| 2 학습 중 | stage ≤ 1 (또는 마지막이 부분 정답) |
| 3 익숙함 | stage 2~3 |
| 4 숙달 | stage ≥ 4 그리고 마지막 결과 정답 (stage 상승은 예정일에만 가능하므로 서로 다른 날짜 4회 이상 정답이 보장됨) |

전체 숙련도: 한 방향이라도 1 → 1. 둘 다 0 → 0. 한 방향만 0 → min(2, 다른 방향). 그 외 min(en_ko, ko_en). → 한쪽만 숙달이면 전체 숙달이 아님.

### 6.4 복습 분류 (복습 센터)
| 분류 | 조건 |
|---|---|
| 오늘 복습 예정 | 어느 방향이든 next_review_date ≤ 오늘 (기한 초과 포함) |
| 기한 초과 | next_review_date < 오늘 |
| 최근 오답 | 최근 7일 내 오답/모름/부분 기록 |
| 반복 오답 | 누적 오답+모름 ≥ 2 |
| 수동 표시 | word_study_state.manual_review |
| 영한 취약 / 한영 취약 | 해당 방향 level = 1 |
| 장기 복습 대상 | stage ≥ 3 이고 next_review_date ≤ 오늘+7 |

자동 복습 등록은 별도 플래그가 아니라 위 규칙(오답 → level1, next=T+1)으로 이루어진다. 수동 표시 해제는 알고리즘 일정에 영향을 주지 않는다.

## 7. 출제 (`test_generator.py`)
1. 범위 → 후보 단어 ID (보관 단어 제외, 옵션: 숙달 제외).
2. 요청 문항 > 후보 수 → 422 `NOT_ENOUGH_WORDS` + 가능 수 반환 → UI가 조정 안내.
3. 우선순위 버킷: 취약·최근오답(40%) → 신규(40%) → 기존 복습(15%) → 숙달 검증(5%). 한 단어는 가장 높은 버킷 하나에만 속함. 부족분은 우선순위 순으로 다른 버킷에서 충당. 후보 수 ≤ 문항 수면 전부 출제.
   "취약 우선"/"최근 오답 우선" 옵션은 해당 버킷을 먼저 가득 채움.
4. 방향 배정: 영한 수 = round(N × 비율). 혼합형은 Part A(영→한) 다음 Part B(한→영).
5. `random.Random(seed)` 사용, seed와 생성 목록(test_answers)을 저장 → 새로고침해도 동일.
6. 한영 모호성: 다른 활성 단어와 허용 한국어 답이 겹치면 첫 글자 + 글자 수 힌트를 강제 표시. 품사는 항상 표시.

## 8. 채점 (`grading.py`) — 순수 함수
판정: correct(1) / partial(0.5) / wrong(0) / dont_know(0). 빈 답안·`?` → 모름.

영어(한→영): NFKC·소문자·공백 정리·발음구별기호 제거(résumé→resume) 후 등록 철자 집합과 비교.
- 일치 → 정답
- 다른 등록 단어/파생어와 일치 → 오답(노트: "다른 단어 ○○"), 같은 뜻의 다른 단어 → 부분 + 검토 필요
- Damerau-Levenshtein: 길이 ≥ 5 & 거리 1, 길이 ≥ 8 & 거리 2 → 부분(오타) + 검토 필요. 그 외 → 오답.

한국어(영→한): NFC, 괄호·문장부호 정리, 공백 제거 후 허용 답안(뜻 텍스트의 쉼표 분리 + acceptedAnswers) 비교. 답안을 `, / ;`로 나눠 각각 판정.
- 모든 항목 일치 → 정답 (옵션 `require_all_meanings`면 모든 뜻을 답해야 정답, 일부만 → 부분)
- 일부 일치 + 일부 불일치 → 부분 + 검토 필요
- 어미 차이(하다/되다/함/한/적인 등 제거 후 일치) → 부분 + 검토 필요
- 포함 관계만 있음 → 오답 + 검토 필요 (유사도만으로 정답 처리 금지)

수동 수정: `PATCH /api/test-answers/{id}` → verdict_source=manual, 세션 점수 재계산, 해당 단어·방향 progress 재생. `accept_answer=true`면 현재 답안을 허용 답안(origin=user)으로 등록(과거 스냅샷은 변경하지 않음).

## 9. 중복 제출·스냅샷
- 제출은 `UPDATE test_sessions SET status='submitted' WHERE id=? AND status='in_progress'` 의 rowcount로 원자적 전이. 이미 제출됐으면 기존 결과를 그대로 반환(재반영 없음).
- test_answers에 prompt/expected 스냅샷 저장 → 단어 수정·보관 후에도 과거 시험 유지.

## 10. API (응답: 성공 시 JSON 본문, 오류 시 `{"error": {"code", "message", "details"}}`)
| Method | Path | 설명 |
|---|---|---|
| GET | /api/health | 상태 |
| GET | /api/dashboard | 대시보드 |
| GET/POST | /api/words | 목록(검색·필터·정렬·페이지) / 추가 |
| GET/PATCH/DELETE | /api/words/{id} | 상세 / 수정 / 보관(`?permanent=true`: 미사용 단어만 영구 삭제) |
| POST | /api/words/{id}/restore | 보관 해제 |
| PUT | /api/words/{id}/review-mark | 수동 복습 표시 on/off |
| GET | /api/words/duplicates | 중복 의심 검사 |
| GET | /api/words/meta | DAY/주제/품사 목록 |
| POST | /api/words/import/preview | 가져오기 미리보기 |
| POST | /api/words/import | 가져오기 반영 |
| POST | /api/sample/load, DELETE /api/sample | 예시 데이터 |
| GET | /api/study-sets | 묶음 목록(완료 상태) |
| GET | /api/study/words | 학습 범위 단어 + 진행 상태 |
| POST | /api/study/complete | 학습 완료 |
| POST | /api/tests | 테스트 생성 |
| GET | /api/tests, /api/tests/{id} | 목록 / 세션(제출 전엔 정답 제외) |
| PATCH | /api/tests/{id}/draft | 임시 저장 |
| POST | /api/tests/{id}/submit | 제출(멱등) |
| POST | /api/tests/{id}/abandon | 포기 |
| PATCH | /api/test-answers/{id} | 채점 수정 |
| GET | /api/reviews/today, /api/reviews/weak, /api/reviews?category= | 복습 |
| GET | /api/statistics?days= | 통계 |
| GET/PATCH | /api/settings | 설정 |
| GET | /api/backup | 백업 생성+다운로드 |
| GET | /api/backups | 백업 목록 |
| POST | /api/restore | 업로드 파일로 복원 |

## 11. 보안 (로컬)
- uvicorn `--host 127.0.0.1`.
- Host 헤더 허용: `127.0.0.1`, `localhost` (DNS rebinding 방지).
- 상태 변경 요청(POST/PATCH/PUT/DELETE): Origin이 있으면 허용 목록(`http://127.0.0.1:8000`, `http://localhost:8000`, Vite 5173)만, 그리고 `X-TOEIC-Lab: 1` 헤더 필수 → 외부 사이트의 단순 form POST/CSRF 차단(커스텀 헤더는 CORS preflight 필요, CORS는 허용 Origin만).

## 12. 백업/복원
- 백업: `sqlite3.Connection.backup()` 온라인 백업 API로 `data/backups/toeic-YYYYMMDD-HHMMSS.db` 생성 (실행 중 단순 복사 금지).
- 복원: 업로드 파일 → 임시 파일 → `PRAGMA integrity_check`, 필수 테이블, alembic 버전 검증 → 현재 DB 자동 백업 → 엔진 dispose → backup API로 덮어쓰기 → 마이그레이션 upgrade.

## 13. AI 확장 지점 (Phase 5, 미구현)
- `grading.py`의 결과에 `needs_review`가 있는 답안만 선택적 LLM 판정 제안 → 사용자가 확정해야 반영.
- 생성 어휘는 import preview 경로로만 유입(검증 + 사용자 승인), 기존 데이터 덮어쓰기는 명시적 update 모드에서만.
- 인터페이스: `services/ai/` 아래 provider(Ollama/외부 API), 키는 환경변수, 기본 비활성.
