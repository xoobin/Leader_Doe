# Leader Doe
동료 평가와 모의 보상 방식을 검증하는 MVP (FastAPI, SQLAlchemy, PostgreSQL, Vanilla JS).

## 구조
`app/main.py`(모델, 검증, API, 결과 계산), `app/static/`(화면), `render.yaml`

## 로컬 실행
    python -m venv .venv && source .venv/bin/activate
    pip install -r requirements.txt
    uvicorn app.main:app --reload
http://localhost:8000 접속. DATABASE_URL이 없으면 SQLite(local.db)를 씁니다. PostgreSQL은 `export DATABASE_URL=postgresql://...`. (.env는 자동으로 읽지 않습니다.)

## Render 배포
1. 이 폴더 내용을 GitHub 저장소 최상위에 올립니다.
2. Render에서 New > Blueprint를 선택하고 저장소를 연결합니다.
3. free 플랜인지 확인한 뒤 적용합니다. 발급된 onrender.com 주소로 접속합니다.

DATABASE_URL과 SESSION_SECRET은 Blueprint가 설정합니다. APP_ENV=production. GEMINI_* 는 현재 사용하지 않습니다.

- 테이블은 서버 시작 시 자동 생성됩니다. 마이그레이션 도구는 없어 컬럼 변경은 직접 SQL로 하거나 DB를 새로 만들어야 합니다.
- Render 무료 PostgreSQL은 이용 기간이 제한됩니다(생성 후 30일 만료, 최신 정책은 Render 문서 확인). 만료 전에 백업하세요. 유료 전환은 직접 결정하세요.
- 무료 웹 서비스는 유휴 시 잠들어 첫 접속이 느릴 수 있습니다.

## 가상 체험 확인
홈 > 가상 프로젝트 체험 > 이미지 잠금 > 평가 > B/C/D 비교 > 설문. 비교 화면의 "체험 초기화"로 다시 시작합니다. 진행 상태는 브라우저 탭에만 있고 설문만 mode=demo로 DB에 저장됩니다.

## 직접 확인할 것
생성, 다른 브라우저로 참여, 잘못된 번호와 중복 별명, 팀장 전용 종료일 변경, 종료 후 평가, 24시간 후 결과와 새로고침 유지, 참여 철회.

## 구현 가정
- 확정에 필요한 제출 인원: max(2, 팀원의 절반 올림) 이상, 모든 팀원이 1개 이상 평가를 받아야 함.
- 전원이 제출해도 결과는 24시간 마감 후, 누군가 현황을 열 때 확정.
- 평가 시작 후 종료일 변경 불가. 제출 후 수정 불가.
- 실제 프로젝트 결과는 본인 것만 표시(소규모 팀의 점수 추측 방지). 전체 평균은 가상 체험에만 표시.
- 중도 이탈: 확정 전에는 본인의 이미지와 주고받은 평가를 모두 삭제하고 제외. 확정 후에는 결과를 유지하고 별명과 이미지만 삭제. 팀장 철회는 프로젝트 전체 삭제.
- 최저 팀원이 이미지를 등록하지 않았으면 그 몫은 추첨하지 않음.
- 팀 최대 20명.

## 데이터 보관
프로젝트명, 별명, 이미지, 평가, 결과는 삭제 요청(철회) 전까지 DB에 보관합니다. 자동 삭제는 없습니다. 설문은 익명이라 개별 삭제가 안 되며 운영자가 DB에서 `DELETE FROM feedback;`으로 지웁니다. 세션 쿠키(90일)에는 참여자 번호만 담깁니다.

## 제한 사항
- AI 안내 문구(Gemini) 미구현. 핵심 기능은 AI 없이 동작합니다.
- 쿠키를 잃으면 복구 불가. 참여 시도 횟수 제한 없음.
- 고유번호를 아는 사람은 종료 전에 참여할 수 있습니다.
