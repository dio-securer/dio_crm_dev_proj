# 진행 현황 대시보드

전체 단계(F0~F7), 결정이 필요한 일, 남은 할 일, 열려 있는 브랜치, 마지막 `pnpm crm verify` 판정을 한 화면에 보여 준다.
화면은 5초마다 다시 읽는다. 원격 저장소는 2분마다 `git fetch` 로 다시 받는다(병합된 PR 이 반영된다).

## 여는 법

저장소 맨 위 폴더에서:

```
node scripts/progress/serve.mjs
```

그리고 브라우저에서 http://127.0.0.1:3211 을 연다. CRM(3210)과 따로 돈다. 이 PC 에서만 열린다(127.0.0.1).

| 옵션 | 뜻 |
| --- | --- |
| `--port 3300` | 다른 포트로 연다 |
| `--fetch-every 0` | `git fetch` 를 하지 않는다(초 단위, 기본 120) |
| `--once 진행현황.html` | 지금 상태를 HTML 파일 하나로 저장하고 끝낸다 |

## 무엇을 근거로 보여 주나

- 단계와 결정할 일의 목록: `docs/progress/roadmap.json`. 사람이(또는 AI 가) 고친다. 결정이 나면 `status` 를 `decided` 로, `answer` 에 내용을 적는다.
- 단계 상태는 적지 않는다. 그때그때 계산한다.
  - 완료: 단계 보고서(`docs/framework/stage-reports/Fn.md`)가 기준 브랜치(`origin/main`)에 있다.
  - 보고서 작성됨 · 병합 대기: 보고서가 작업 폴더에만 있다.
  - 진행 중: `[Fn-숫자]` 커밋이 있다.
  - 결정 대기: 커밋이 없고, `needs` 의 결정이 아직 열려 있다.
  - 대기: 그 밖.
- 단위(F2-1 등): 커밋 제목의 변경 ID. 흐린 칩은 병합됨, 파란 칩은 아직 브랜치에만 있음.
- 마지막 검증: 이 PC 의 `.guard/evidence/*/evidence.json`. 언제나 합성(SYNTHETIC) 증거다.
- 남은 예외 선언: `guard-raises.json` 의 선언 수.

저장소에 쓰는 것은 없다. 돌리는 명령은 git 읽기 명령과 `git fetch` 뿐이다.
