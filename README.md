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
- `react.html` — React + Vite + Tailwind CSS + lucide-react 시안 (단일 파일 빌드, 바닐라와 같은 코어 로직·같은 디자인 톤)
  - 바닐라: https://htmlpreview.github.io/?https://github.com/ulsangnam/team_balancer/blob/main/index.html
  - React: https://htmlpreview.github.io/?https://github.com/ulsangnam/team_balancer/blob/main/react.html
  - 두 링크 모두 htmlpreview.github.io 도메인이라 localStorage(`lorb.v1`)를 공유합니다(한쪽에서 바꾼 명단이 다른 쪽에도 표시).

## React 시안 요약 (2026-12-18)

- 코어: `src/core.js`(126분할+DP, `lorb1.`/`lorb1u.` 코덱, `localStorage` `lorb.v1`, 회귀 4케이스)를 바꾸지 않고 그대로 사용, 회귀 4케이스·코덱·상호 링크 호환(바닐라↔React)·360px 긴 이름(13~14자) 넘침 0 모두 통과.
- 디자인: 포지션 아이콘 배지, 칩 체크, 스탯 게이지 그라데이션, VS 보드 승리 링·밸런스 게이지, 후보 탭 전환 애니메이션, 오류/성공 배너 아이콘.
- 대전기록 스키마(화면은 아직 단순 유지, 필드만 확정): 상태의 `matches`에 `{id, date(경기 날짜), winner('blue'|'red'|null 승패), teams:{blue,red:[{memberId,name,position,score}]}(양 팀 멤버·각자 포지션), createdAt}`. 기존 상태에 `matches`가 없어도 로드 시 `[]`로 안전 확장, 공유 링크 `g`로도 전달·정규화. 서버가 없어 기록은 기기·공유 링크 범위에만 묶임.
- 크기: `index.html` 54,373 B(gzip 15,856 B) vs `react.html` 295,459 B(gzip 88,794 B), 둘 다 외부 요청 0.
- 첫 화면(htmlpreview 경유 390×844, 원격 Chrome 6회 교차): 바닐라 중앙값 471ms vs React 1,602ms(네트워크 정체 2회 제외 시 1,054ms). fetch 제외 파싱·렌더는 바닐라 ~294ms vs React ~263–351ms로 비슷하고 차이는 주로 파일 크기에서 오는 다운로드 시간.
- 빌드: `vite-plugin-singlefile`. 소스·테스트·검증 기록은 워크스페이스 `handoffs/⚛️-내전-밸런서-react-vite-시안-제작-비교-배포/react-app/` (이 저장소에는 빌드 산출물만 둠).
- GitHub Pages는 아직 꺼져 있음(Settings→Pages→main /(root)를 켜면 `https://ulsangnam.github.io/team_balancer/`에서 index.html·react.html 직접 열림).
