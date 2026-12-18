# 내전 팀 밸런스 (team_balancer)

내전 명단과 포지션별 점수를 넣으면 팀 후보 3개를 뽑아주는 무료 웹 도구입니다. 설치·로그인 없이 브라우저에서 열리고, 저장은 브라우저(localStorage)에만 됩니다.

- 주소: https://ulsangnam.github.io/team_balancer/
- 사용법: ① 라인업 보드에서 멤버와 가능 포지션·포지션별 점수(1~10, 0.5 단위) 입력 → ② "팀 뽑기"(후보 1·2·3 탭 전환) → ③ 공유 링크 복사(원하면 이름 가리기)
- 후보 조건: 두 팀 점수합 차이 최소화(포지션 배정 포함 정확 계산), 후보끼리 최소 2명 다르게, 점수차 최소+0.5 이내만
- 로컬 전용(1차): 로그인·공용 DB·상호평가 없음. 방장 1명이 입력, 결과는 링크(`lorb1.` 압축 / `lorb1u.` 무압축)로 공유
- 링크의 데이터는 압축·인코딩만 된 것이며 암호화가 아닙니다. 이름을 숨기려면 공유 시 "이름 가리기"를 켜세요.
- 출전 인원은 10명, 기본 포지션은 탑·정글·미드·원딜·서폿 5개입니다.

## 파일

- `index.html` — 바닐라 HTML/CSS/JS 단일 파일 (기존 본선, 변경 없음)
- `react.html` — React + Vite + Tailwind CSS 시안 · 탈AI 담백한 톤 (단일 파일 빌드, 바닐라와 같은 코어 로직)
  - 바닐라: https://htmlpreview.github.io/?https://github.com/ulsangnam/team_balancer/blob/main/index.html
  - React: https://htmlpreview.github.io/?https://github.com/ulsangnam/team_balancer/blob/main/react.html
  - 두 링크 모두 htmlpreview.github.io 도메인이라 localStorage(`lorb.v1`)를 공유합니다(한쪽에서 바꾼 명단이 다른 쪽에도 표시).
- `mobile.html` — 모바일 우선 한 화면 스크롤 양식(프로토타입). 명단 일괄 붙여넣기(1회 파싱, 읽지 못한 줄은 줄 번호·이유 표시) · 48px 큰 포지션 칩 · 하단 고정 `팀 나누기` 바. 결과 화면에서 선수 두 명을 차례로 눌러 자리(팀·포지션)를 1:1로 맞바꿀 수 있음(같은 팀·다른 팀·다른 포지션 모두 가능, 교체 후에는 새 포지션 점수로 재계산, 교체된 후보 탭에 `교체됨` 표시하고 후보 1·2·3 순서는 고정, 후보 탭을 바꾸면 선택 상태 즉시 초기화). 점수 표시는 `-`·미등록(그 포지션 점수 없음 → 팀 합계에서 제외, 합계 불완전·밸런스 % 계산 보류)과 `가능 포지션 아님`(가능 포지션 목록 밖으로 교체 → 점수가 있으면 그 점수로 계산하고 경고 배지)으로 구분 · 되돌리기(직전 1회)/원래 배정으로, 공유 링크(`#d=` + `x`)로 열린 화면은 `원래 배정 보기`(원래 자동 배정 ↔ 교체 배정) · 교체한 배정은 공유 링크(`lorb1.` 선택 필드 `x`)에도 담겨 다시 열면 경고까지 그대로 복원. 기존 `index.html`·`react.html`은 그대로 두고 같은 코어 로직·`lorb1.` 공유 링크를 씁니다(본선 교체 아님).
  - Mobile: https://htmlpreview.github.io/?https://github.com/ulsangnam/team_balancer/blob/main/mobile.html

## React 시안 요약 (2026-12-18 · 탈AI 담백한 톤)

- 코어: `src/core.js`(126분할+DP, `lorb1.`/`lorb1u.` 코덱, `localStorage` `lorb.v1`, 회귀 4케이스)를 바꾸지 않고 그대로 사용, 회귀 4케이스·코덱·상호 링크 호환(바닐라↔React)·360px 긴 이름(13~14자) 넘침 0 모두 통과.
- 디자인(탈AI): 그라데이션·글로우·큰 그림자·영문 장식 배지(`MATCH DAY`·`TEAM BALANCE`·`01/02/03` 번호 박스)·lucide 아이콘을 모두 걷어내고, 흰 바탕(`#FFFFFF`) + 연회색(`#F8FAFC`) + 1px 보더(`#E2E8F0`)의 평평한 실무 툴 스타일. 모서리 4~8px, 색은 A팀 `#2563EB` / B팀 `#E11D48` / 중립 회색(`#0F172A`·`#64748B`) 단색만 사용, 포지션 태그는 아이콘 없는 회색 텍스트 칩, 문구는 한국어 평문(명단 입력 · 팀 결과 · A팀 vs B팀).
- 대전기록 스키마(화면은 아직 단순 유지, 필드만 확정): 상태의 `matches`에 `{id, date(경기 날짜), winner('blue'|'red'|null 승패), teams:{blue,red:[{memberId,name,position,score}]}(양 팀 멤버·각자 포지션), createdAt}`. 기존 상태에 `matches`가 없어도 로드 시 `[]`로 안전 확장, 공유 링크 `g`로도 전달·정규화. 서버가 없어 기록은 기기·공유 링크 범위에만 묶임.
- 크기: `index.html` 54,373 B(gzip 15,856 B) vs `react.html` 262,915 B(gzip-9 81,265 B), 둘 다 외부 요청 0.
- 첫 화면(htmlpreview 경유 390×844, 원격 Chrome 교차 측정): 아래 검증 기록 참조.
- 빌드: `vite-plugin-singlefile`. 소스·테스트·검증 기록은 워크스페이스 `handoffs/🧹-내전-밸런서-탈ai-톤조정/react-app/` (이 저장소에는 빌드 산출물만 둠).
- GitHub Pages는 아직 꺼져 있음(Settings→Pages→main /(root)를 켜면 `https://ulsangnam.github.io/team_balancer/`에서 index.html·react.html 직접 열림).
