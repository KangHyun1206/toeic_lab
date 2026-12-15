# TOEIC Lab

개인용 로컬 토익 어휘 학습 서비스. 어휘 목록 학습 → 주관식 테스트 → 자동 채점 → 오답 자동 복습 등록 → 재시험 → 방향별 숙련도 → 간격 반복 복습 → 학습 통계를 하나의 흐름으로 제공합니다. 모든 데이터는 이 PC의 SQLite 파일(`data/toeic.db`)에만 저장되며 인터넷 없이 동작합니다.

## 요구 사항
- Windows 10/11, PowerShell 5.1 이상
- Python 3.12 이상, Node.js 20 이상 (개발 환경: Python 3.14, Node 24)

## 설치 · 실행
```powershell
./setup.ps1            # 최초 1회: 가상환경·패키지 설치, 프론트엔드 빌드, DB 생성
./start.ps1            # http://127.0.0.1:8000 실행 (브라우저 자동 열림, 종료 Ctrl+C)
./start.ps1 -Dev       # 개발 모드: Vite 5173 + uvicorn --reload 8000
./start.ps1 -NoBrowser
```
> 스크립트 실행이 차단되면 `powershell -ExecutionPolicy Bypass -File .\setup.ps1` 로 실행하세요.

처음 실행하면 단어장이 비어 있습니다. **전체 단어장 → 가져오기**로 실제 어휘를 등록하거나, 대시보드의 **예시 데이터 불러오기**(기능 검증용 40개, DAY 1~2)를 사용하세요. 예시 데이터는 `is_sample`로 구분되며 **설정 → 예시 데이터 삭제**로 지울 수 있습니다. 예시 데이터는 ETS 공식 빈출 목록이 아닙니다.

## 주요 기능
| 메뉴 | 기능 |
|---|---|
| 대시보드 | 현재 DAY, 오늘 신규 학습량/목표, 목표 대비 진행률, 오늘 복습 수, 집중 복습 수, 최근 정답률, 연속 학습일, 최근 기록, 오늘의 묶음, 이어서 학습/복습 시작, 진행 중 테스트 |
| 어휘 학습 | DAY 묶음/DAY 전체/주제/번호 범위/선택 어휘, 영어·뜻 숨기기(유추 정보 동시 숨김)와 개별 공개, 발음기호·연어 표시, 무작위 순서, 복습 대상만, 수동 복습 표시, 발음 듣기, 학습 완료, 위치 저장, 이 범위로 테스트, 단어 상세 |
| 어휘 테스트 | 9개 출제 범위, 10/20/30/50/100/직접 입력, 영한·한영·혼합(비율 조정), 취약/최근 오답 우선, 숙달 제외, 무작위, 제한 시간, 첫 글자 힌트, 모든 뜻 요구, 일괄/집중 응시, 자동 임시 저장(서버+로컬), 이어 응시, Tab/Enter/Ctrl+Enter/`?` 단축키 |
| 결과 | 100점 환산, 판정별 수, 소요 시간, 방향별·주제별 정답률, 문항별 결과·채점 근거, 채점 수정·허용 답안 등록, 전체/오답만/부분 포함 재시험, 같은 범위 새 문제, 오답 어휘 학습, 다음 범위, 학습 권고 |
| 복습 센터 | 오늘 예정/기한 초과/최근 오답/반복 오답/직접 표시/영한 취약/한영 취약/장기 복습, 어휘별 이력, 목록 학습·테스트, 수동 표시 해제 |
| 전체 단어장 | 영어/뜻/연어 검색, 품사·DAY·주제·숙련도·보관 필터, 번호/알파벳/오답/최근 정렬, 추가·수정·보관·복원·영구 삭제(미사용 단어만), 메모, 가져오기, 중복 의심 검사 |
| 학습 통계 | 등록/학습/숙달/취약 수, 일별 신규 학습량, 일별 점수, 영한·한영 비교, 주제별 정답률, 숙련도 분포, 반복 오답 TOP 20, 학습 시간, 연속 학습일, 학습 달력, 기간 필터, 표 보기 |
| 설정 | 목표 어휘량, 일일 신규 목표, 묶음 크기, 기본 문항 수, 영한 비율, 목표 정답률, 복습 주기, 발음 속도·음성, 라이트/다크/시스템, 백업·복원 |

## 데이터 가져오기
JSON 파일·CSV 파일·Markdown 파일, JSON/Markdown 표/CSV 붙여넣기, 개별 입력을 지원합니다. 실행 전 **미리보기**에서 전체/신규/중복/수정 예정/오류/필수 누락 수를 확인하고, 중복은 *건너뛰기* 또는 *업데이트(학습 이력 유지)* 중 선택합니다. 오류 항목이 있으면 기본적으로 전체를 반영하지 않으며(트랜잭션), "오류 항목 제외"를 선택할 수 있습니다.

표준 JSON (배열, 단일 객체, `{"words": [...]}` 모두 허용):
```json
{
  "number": 2, "word": "applicant", "phonetic": "/ˈæplɪkənt/", "day": 1, "category": "인사 및 채용",
  "meanings": [{ "partOfSpeech": "noun", "meaning": "지원자", "acceptedAnswers": ["지원자", "신청자"] }],
  "acceptedSpellings": ["applicant"],
  "collocations": [{ "phrase": "qualified applicant", "meaning": "자격을 갖춘 지원자" }],
  "relatedWords": [{ "word": "apply", "type": "derivative" }],
  "examples": [{ "sentence": "All applicants must submit a résumé.", "translation": "모든 지원자는 이력서를 제출해야 한다." }],
  "source": "사용자 제공 어휘 데이터"
}
```
- 필수: `word`, `meanings[].partOfSpeech`, `meanings[].meaning`
- `partOfSpeech`: noun/verb/adjective/adverb/preposition/conjunction/pronoun/phrase/other 또는 n./v./adj., 명/동/형/부 …
- `relatedWords[].type`: derivative(파생어) · synonym(유의어) · antonym(반의어) · confusable(혼동 어휘)

CSV 헤더(영문 또는 한글): `number(번호), word(단어), phonetic(발음기호), day, category(주제), partOfSpeech(품사), meaning(뜻 / 품사·뜻), acceptedAnswers(허용답안, ;구분), acceptedSpellings, collocations("표현=뜻; …"), derivatives, synonyms, confusables, example, exampleTranslation, source`.
Markdown 표: `| 번호 | 단어 | 발음기호 | 품사·뜻 | 연어·관련 어휘 |` 형식 (`동. 지원하다, 적용하다 / 명. 지원` 처럼 품사 접두어 인식).

## 채점 규칙 요약
- 판정: 정답 1점, 부분 정답 0.5점, 오답 0점, 모름(빈칸·`?`) 0점
- 영어 답안: 대소문자·앞뒤 공백·유니코드·악센트(résumé=resume)·관사/to 무시, 등록된 철자 변형 허용. 편집 거리 1(5글자 이상)/2(8글자 이상)는 **부분 정답 + 검토 필요**, 단 DB에 있는 다른 단어·파생어(employer vs employee)는 오답. 같은 뜻의 다른 등록 단어는 부분 정답 + 검토 필요.
- 한국어 답안: 공백·문장부호·괄호 정규화 후 등록 뜻/허용 답안과 비교. 여러 뜻 중 하나면 정답(옵션으로 모든 뜻 요구 가능), 일부 틀림/품사 형태 차이(지원 vs 지원하다)는 부분 정답 + 검토 필요, 단순 포함 관계(지원금 vs 지원자)는 오답.
- 확실하지 않은 판정은 결과 화면에서 수정하고 "허용 답안 등록"으로 다음 시험부터 인정할 수 있습니다. 과거 시험은 출제 당시 스냅샷으로 보존됩니다.

## 복습(간격 반복) 규칙 요약
영한/한영 방향별로 독립 관리합니다. 최초 학습일 D0 기준 D+1, 3, 7, 14, 30.
- 예정일 이후 정답 → 다음 단계(실제 복습일 기준으로 다음 간격 계산, 늦게 복습하면 그 날짜부터 이어감)
- 예정일 전 정답(당일 재시험 등) → 단계 유지 (장기 기억으로 인정하지 않음)
- 부분 정답 → 단계 유지, 다음 날 복습 / 오답·모름 → 취약(L1), 단계 초기화, 다음 날 복습
- 숙달(L4) = 서로 다른 날짜의 예정 복습 4회 연속 통과. 전체 숙련도는 두 방향 중 낮은 쪽(한쪽만 숙달이면 숙달 아님)
- 기한이 지난 복습은 매일 "오늘 복습"에 계속 포함. 자세한 정의: `docs/ARCHITECTURE.md` §6

## 백업 · 복원
설정 → **백업 만들기**는 SQLite 온라인 백업 API로 `data/backups/toeic-날짜.db`를 만들고 다운로드합니다. **복원**은 업로드 파일의 무결성·테이블·스키마 버전을 검증한 뒤, 현재 데이터를 자동 백업(`*-pre-restore.db`)하고 교체합니다.

## 보안 · 개인정보
- 서버는 `127.0.0.1`에만 바인딩. Host 헤더 허용 목록(DNS rebinding 방지), 상태 변경 요청은 허용 Origin + `X-TOEIC-Lab` 헤더 필수(외부 사이트의 CSRF 차단).
- 외부 API·CDN 호출 없음(폰트·아이콘 로컬 번들). 발음은 PC에 설치된 로컬 음성만 사용.
- `data/toeic.db`, `data/backups/`, `data/vocabulary/`의 사용자 파일은 Git에서 제외됩니다.

## 테스트
```powershell
cd backend;  .venv\Scripts\python -m pytest -q          # 채점·복습·API 시나리오
cd frontend; npm test                                   # Vitest + React Testing Library
cd frontend; npm run build; npm run e2e                 # Playwright E2E (임시 DB로 별도 서버 기동)
```

## 구조
```
backend/app/   api(라우터) · models · services(grading, review_scheduler, test_generator, word_importer, progress, backup) · repositories(scope)
backend/migrations/  Alembic
frontend/src/  pages · features(test, words) · components(ui = shadcn 스타일) · hooks · services(api) · types · utils
data/          toeic.db · backups/ · vocabulary/(sample 포함)
docs/          PRD · DESIGN · ARCHITECTURE · PROGRESS
```
