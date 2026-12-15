# TOEIC Lab — DESIGN (UI/UX 규칙)

이 문서의 규칙은 모든 화면에 일관되게 적용한다.

## 1. 방향
- Notion / Linear 같은 차분한 생산성 도구. 게임·아동용 느낌 금지.
- 장시간 사용 피로 최소화: 중립 배경, 낮은 대비의 경계선, 큰 표 중심.

## 2. 레이아웃
- 좌측 사이드바(폭 224px, 접기 시 56px, 상태는 localStorage 저장) + 우측 메인.
- 메인 콘텐츠 최대 폭 1200px(표 화면은 1400px), 좌우 패딩 32px.
- 페이지 헤더: 제목(20px/600) + 보조 설명(13px muted) + 우측 주요 액션.
- 테스트 응시 화면은 사이드바를 접은 듯 좁은 중앙 열(최대 760px) 집중 모드.

## 3. 색상 (CSS 변수, 라이트/다크)
| 토큰 | 용도 |
|---|---|
| `--primary` Blue (#2563eb / dark #3b82f6) | 주요 버튼, 현재 메뉴, 링크, 진행률 |
| `--success` Green (#16a34a) | 정답 |
| `--danger` Red (#dc2626) | 오답, 파괴적 작업 |
| `--warning` Amber (#d97706) | 부분 정답, 복습 표시 |
| `--muted` Gray | 모름, 비활성, 보조 텍스트 |

- 그라데이션 금지. 그림자는 다이얼로그/팝오버만 (`shadow-lg`), 카드는 경계선만.
- 모서리: 기본 `rounded-md`(6px). `rounded-xl` 이상 사용 금지.
- 애니메이션: 다이얼로그 페이드 정도만. 장식용 애니메이션 금지.

## 4. 상태 표기 (색 + 아이콘 + 텍스트 동시 사용)
| 상태 | 아이콘(Lucide) | 텍스트 |
|---|---|---|
| 정답 | `CircleCheck` green | 정답 |
| 부분 정답 | `CircleDot` amber | 부분 정답 |
| 오답 | `CircleX` red | 오답 |
| 모름 | `CircleHelp` gray | 모름 |
| 복습 표시 | `Repeat` amber | 복습 |
| 검토 필요 | `TriangleAlert` amber | 검토 필요 |
| 숙련도 L0~L4 | 점 4개 막대 | 미학습/취약/학습 중/익숙함/숙달 |

## 5. 타이포그래피
- 시스템 폰트: `"Pretendard", "Malgun Gothic", "Segoe UI", system-ui, sans-serif` (외부 CDN 없음).
- 영어 단어: 15px/600. 발음기호: `"Segoe UI", "Lucida Sans Unicode"` 13px muted.
- 표 본문 14px, 보조 12~13px. 숫자는 `tabular-nums`.

## 6. 컴포넌트 (shadcn/ui 스타일, `src/components/ui`)
Button(default/secondary/outline/ghost/destructive, sm/md), Input, Textarea, Select(네이티브), Checkbox(네이티브), Switch, Badge, Card, Dialog, Tabs, Table, Progress, Toast(sonner).

## 7. 사용성 규칙
- 키보드 우선: 테스트 입력은 Tab/Enter로 이동, Ctrl+Enter 제출 확인, `?` 입력 = 모름.
- 모든 비동기 화면은 로딩(스켈레톤 텍스트 "불러오는 중…"), 빈 상태(설명 + 다음 행동 버튼), 오류(메시지 + 다시 시도)를 가진다.
- 파괴적 작업(보관, 영구 삭제, 복원, 예시 데이터 삭제, 테스트 포기)은 확인 다이얼로그.
- 구현되지 않은 기능의 버튼은 만들지 않는다.
- 학습 위치·숨김 옵션·사이드바 상태는 localStorage, 테스트 답안은 서버 draft + localStorage 이중 저장.
- 한 화면에 20개 단어 행이 스크롤 1~2회 내에 보이도록 행 높이 40~48px.

## 8. 어휘 표 숨김 규칙
| 옵션 | 숨겨지는 정보 |
|---|---|
| 영어 숨기기 | 단어, 발음기호, 연어(영문), 발음 듣기 버튼 |
| 뜻 숨기기 | 품사·뜻, 연어 해석 |
숨겨진 셀은 클릭(또는 행의 "보기" 버튼)으로 개별 공개한다.
