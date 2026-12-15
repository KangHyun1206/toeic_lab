# CLAUDE.md — TOEIC Lab 개발 규칙

개인용 로컬 토익 어휘 학습 서비스. 새 세션은 **반드시 `docs/PROGRESS.md`를 먼저 읽고** 이어서 작업한다.

## 문서
- `docs/PRD.md` 요구사항 · `docs/DESIGN.md` UI 규칙(반드시 준수) · `docs/ARCHITECTURE.md` 데이터 모델/알고리즘/API · `docs/PROGRESS.md` 진행 상황

## 명령어
```powershell
./setup.ps1                 # 최초 설치 (venv, pip, npm, DB 마이그레이션)
./start.ps1                 # 빌드 후 http://127.0.0.1:8000 실행
./start.ps1 -Dev            # 개발 모드 (Vite 5173 + uvicorn --reload)
cd backend; .venv\Scripts\python -m pytest -q          # 백엔드 테스트
cd frontend; npm test; npm run typecheck; npm run e2e   # 프론트 단위/타입/E2E
cd backend; .venv\Scripts\alembic revision --autogenerate -m "msg"   # 스키마 변경
```

## 규칙
- 서버는 `127.0.0.1`에만 바인딩. 외부 API/CDN 호출 금지.
- 스키마 변경은 반드시 Alembic 마이그레이션으로 (SQLite → `render_as_batch=True`).
- 날짜는 `app/clock.py`의 `today()`/`now_utc()`만 사용 (Asia/Seoul).
- 숙련도는 `review_scheduler.replay_progress()`로만 갱신 — 직접 카운터를 수정하지 말 것.
- 채점 로직은 `services/grading.py` 순수 함수에만. API 레이어에 채점 규칙 금지.
- 시험 문항은 스냅샷(`test_answers.expected`)을 사용. 과거 시험을 현재 단어 데이터로 재채점하지 말 것.
- 단어 삭제는 기본 보관(archived_at). 시험 이력이 있는 단어는 영구 삭제 불가.
- 예시 데이터는 `is_sample=true`. 실제 학습 데이터와 섞지 말 것. 임의 대량 어휘 생성 금지.
- 상태 변경 요청은 프론트 `api` 클라이언트가 `X-TOEIC-Lab: 1` 헤더를 붙임 (없으면 403).
- `data/toeic.db`, `data/backups/`, 사용자 어휘 파일은 Git 커밋 금지.
- 불필요한 추상화/라이브러리 추가 금지. 개인 프로젝트 수준으로 단순하게.
- Mock 데이터로 완성된 것처럼 표시 금지. 미구현 기능에 버튼을 만들지 말 것.
- 데이터 삭제·외부 연동·파괴적 변경은 사용자 승인 후 진행.
- 작업 단위가 끝나면 `docs/PROGRESS.md` 갱신 (완료/테스트 결과/미완료/다음 작업).
