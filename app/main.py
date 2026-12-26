import math, os, secrets
from datetime import datetime, timedelta, timezone
from fractions import Fraction
from pathlib import Path
from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import AwareDatetime, BaseModel, Field, StringConstraints
from sqlalchemy import (CheckConstraint, DateTime, ForeignKey, LargeBinary, String, UniqueConstraint,
                        create_engine, delete, event, select)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column
from starlette.middleware.sessions import SessionMiddleware
from typing import Annotated, Literal

PROD = os.getenv("APP_ENV") == "production"
URL = os.getenv("DATABASE_URL") or ""
SECRET = os.getenv("SESSION_SECRET") or ""
if PROD and (not URL or not SECRET):
    raise RuntimeError("DATABASE_URL, SESSION_SECRET 환경변수가 필요합니다.")
URL = URL or "sqlite:///./local.db"
for p in ("postgres://", "postgresql://"):
    if URL.startswith(p):
        URL = "postgresql+psycopg://" + URL[len(p):]
engine = create_engine(URL, pool_pre_ping=True)
if URL.startswith("sqlite"):
    event.listen(engine, "connect", lambda c, _: c.execute("PRAGMA foreign_keys=ON"))

class Base(DeclarativeBase): pass
TS = DateTime(timezone=True)
def now(): return datetime.now(timezone.utc)
def utc(d): return d if d is None or d.tzinfo else d.replace(tzinfo=timezone.utc)
def fk(t, **kw): return mapped_column(ForeignKey(t + ".id", ondelete="CASCADE"), **kw)

class Project(Base):
    __tablename__ = "projects"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(50))
    join_code: Mapped[str] = mapped_column(String(8), unique=True)
    end_at: Mapped[datetime] = mapped_column(TS)
    prev_end_at: Mapped[datetime | None] = mapped_column(TS)
    finalized_at: Mapped[datetime | None] = mapped_column(TS)
    created_at: Mapped[datetime] = mapped_column(TS, default=now)

class Participant(Base):
    __tablename__ = "participants"
    __table_args__ = (UniqueConstraint("project_id", "nickname"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = fk("projects", index=True)
    nickname: Mapped[str] = mapped_column(String(30))
    role: Mapped[str] = mapped_column(String(10))
    joined_at: Mapped[datetime] = mapped_column(TS, default=now)

class ExampleImage(Base):
    __tablename__ = "example_images"
    participant_id: Mapped[int] = fk("participants", primary_key=True)
    image_data: Mapped[bytes] = mapped_column(LargeBinary)
    uploaded_at: Mapped[datetime] = mapped_column(TS, default=now)

class Evaluation(Base):
    __tablename__ = "evaluations"
    __table_args__ = (UniqueConstraint("evaluator_id", "target_id"),
                      CheckConstraint("score BETWEEN 1 AND 5"), CheckConstraint("evaluator_id <> target_id"))
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = fk("projects", index=True)
    evaluator_id: Mapped[int] = fk("participants")
    target_id: Mapped[int] = fk("participants")
    score: Mapped[int]
    submitted_at: Mapped[datetime] = mapped_column(TS, default=now)

class Result(Base):
    __tablename__ = "results"
    participant_id: Mapped[int] = fk("participants", primary_key=True)
    project_id: Mapped[int] = fk("projects", index=True)
    average_score: Mapped[float]
    evaluation_count: Mapped[int]
    is_lowest: Mapped[bool]
    has_image: Mapped[bool]

class DemoDraw(Base):
    __tablename__ = "demo_draws"
    source_participant_id: Mapped[int] = fk("participants", primary_key=True)
    project_id: Mapped[int] = fk("projects", index=True)
    selected_participant_id: Mapped[int] = fk("participants")

class Feedback(Base):
    __tablename__ = "feedback"
    id: Mapped[int] = mapped_column(primary_key=True)
    scenario: Mapped[str] = mapped_column(String(1))
    mode: Mapped[str] = mapped_column(String(4))
    position: Mapped[int]
    participation_intent: Mapped[int]
    fairness: Mapped[int]
    team_intent: Mapped[int]
    conflict_concern: Mapped[int]
    factor: Mapped[str] = mapped_column(String(500))
    unfair: Mapped[str] = mapped_column(String(500))
    improve: Mapped[str] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(TS, default=now)

Base.metadata.create_all(engine)

def db():
    with Session(engine) as s:
        yield s

app = FastAPI(docs_url=None, redoc_url=None)
app.add_middleware(SessionMiddleware, secret_key=SECRET or secrets.token_hex(32),
                   https_only=PROD, same_site="lax", max_age=60 * 60 * 24 * 90)
STATIC = Path(__file__).parent / "static"
app.mount("/static", StaticFiles(directory=STATIC), name="static")

@app.get("/")
def landing(): return FileResponse(STATIC / "landing.html")

@app.get("/app")
def home(): return FileResponse(STATIC / "index.html")

@app.exception_handler(RequestValidationError)
def invalid(_, __): return JSONResponse({"detail": "입력한 내용을 다시 확인해 주세요."}, 422)

def fail(msg, code=400): raise HTTPException(code, msg)
Text = lambda n: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=n)]
class NewProject(BaseModel):
    name: Text(50)
    nickname: Text(30)
    end_at: AwareDatetime
class Join(BaseModel):
    code: Text(8)
    nickname: Text(30)
class EndAt(BaseModel): end_at: AwareDatetime
class Scores(BaseModel): scores: dict[int, Annotated[int, Field(ge=1, le=5, strict=True)]]
Seven = Annotated[int, Field(ge=1, le=7)]
class Survey(BaseModel):
    scenario: Literal["B", "C", "D"]
    mode: Literal["demo", "real"]
    position: int = Field(ge=1, le=3)
    participation_intent: Seven
    fairness: Seven
    team_intent: Seven
    conflict_concern: Seven
    factor: str = Field("", max_length=500)
    unfair: str = Field("", max_length=500)
    improve: str = Field("", max_length=500)

def members(s, p):
    return s.scalars(select(Participant).where(Participant.project_id == p.id).order_by(Participant.id)).all()

def ctx(code: str, request: Request, s: Session = Depends(db)):
    # 행 잠금으로 제출·확정·변경 요청을 프로젝트 단위로 직렬화한다
    p = s.scalar(select(Project).where(Project.join_code == code.upper()).with_for_update())
    if not p: fail("존재하지 않는 고유번호입니다.", 404)
    me = s.get(Participant, request.session.get("m", {}).get(p.join_code, 0))
    if not me or me.project_id != p.id: fail("이 브라우저는 해당 프로젝트의 참여자가 아닙니다.", 403)
    return s, p, me

def phase(p):
    if p.finalized_at: return "final"
    if now() < utc(p.end_at): return "active"
    return "evaluating" if now() < utc(p.end_at) + timedelta(hours=24) else "insufficient"

def finalize(s, p):
    if phase(p) != "insufficient": return
    team = members(s, p)
    deadline = utc(p.end_at) + timedelta(hours=24)
    evs = [e for e in s.scalars(select(Evaluation).where(Evaluation.project_id == p.id)) if utc(e.submitted_at) < deadline]
    got = {m.id: [e.score for e in evs if e.target_id == m.id] for m in team}
    if len(team) < 2 or len({e.evaluator_id for e in evs}) < max(2, math.ceil(len(team) / 2)) or not all(got.values()):
        return
    avg = {i: Fraction(sum(v), len(v)) for i, v in got.items()}
    low = {i for i in avg if avg[i] == min(avg.values())}
    others = [i for i in avg if i not in low]
    images = set(s.scalars(select(ExampleImage.participant_id).where(ExampleImage.participant_id.in_(avg))))
    for i in avg:
        s.add(Result(participant_id=i, project_id=p.id, average_score=float(avg[i]),
                     evaluation_count=len(got[i]), is_lowest=i in low, has_image=i in images))
        if i in low and others and i in images:
            s.add(DemoDraw(source_participant_id=i, project_id=p.id, selected_participant_id=secrets.choice(others)))
    p.finalized_at = now()
    s.commit()

def remember(request, p, m):
    request.session["m"] = {**request.session.get("m", {}), p.join_code: m.id}

def end_check(d):
    if not now() < d < now() + timedelta(days=730): fail("종료 시각은 현재 이후(2년 이내)로 선택해 주세요.")

@app.post("/api/projects")
def create(b: NewProject, request: Request, s: Session = Depends(db)):
    end_check(b.end_at)
    code = "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(8))
    p = Project(name=b.name, join_code=code, end_at=b.end_at.astimezone(timezone.utc))
    s.add(p); s.flush()
    m = Participant(project_id=p.id, nickname=b.nickname, role="leader")
    s.add(m); s.commit(); remember(request, p, m)
    return {"code": code}

@app.post("/api/join")
def join(b: Join, request: Request, s: Session = Depends(db)):
    p = s.scalar(select(Project).where(Project.join_code == b.code.upper()).with_for_update())
    if not p: fail("존재하지 않는 고유번호입니다.", 404)
    mine = s.get(Participant, request.session.get("m", {}).get(p.join_code, 0))
    if mine and mine.project_id == p.id: return {"code": p.join_code}
    if phase(p) != "active": fail("이미 종료된 프로젝트에는 참여할 수 없습니다.")
    if len(members(s, p)) >= 20: fail("팀 인원(20명)이 가득 찼습니다.")
    m = Participant(project_id=p.id, nickname=b.nickname, role="member")
    try:
        s.add(m); s.commit()
    except IntegrityError:
        fail("이미 사용 중인 별명입니다.")
    remember(request, p, m)
    return {"code": p.join_code}

@app.get("/api/mine")
def mine(request: Request, s: Session = Depends(db)):
    rows = [s.scalar(select(Project).where(Project.join_code == c)) for c in request.session.get("m", {})]
    return [{"code": p.join_code, "name": p.name} for p in rows if p]

@app.get("/api/projects/{code}")
def view(c=Depends(ctx)):
    s, p, me = c
    finalize(s, p)
    team = members(s, p)
    names = {m.id: m.nickname for m in team}
    done = set(s.scalars(select(Evaluation.evaluator_id).where(Evaluation.project_id == p.id)))
    imgs = set(s.scalars(select(ExampleImage.participant_id).where(ExampleImage.participant_id.in_(names))))
    out = {"name": p.name, "code": p.join_code, "phase": phase(p), "end_at": utc(p.end_at), "prev_end_at": utc(p.prev_end_at),
           "eval_deadline": utc(p.end_at) + timedelta(hours=24), "leader": me.role == "leader", "me": me.id,
           "members": [{"id": m.id, "nickname": m.nickname, "role": m.role, "image": m.id in imgs, "submitted": m.id in done} for m in team]}
    if p.finalized_at:
        r = s.get(Result, me.id)
        d = s.get(DemoDraw, me.id)
        got = s.scalars(select(DemoDraw.source_participant_id).where(DemoDraw.selected_participant_id == me.id)).all()
        no_pool = all(x.is_lowest for x in s.scalars(select(Result).where(Result.project_id == p.id)))
        out["result"] = r and {"average": r.average_score, "count": r.evaluation_count, "lowest": r.is_lowest,
                               "has_image": r.has_image, "no_pool": no_pool,
                               "to": d and names.get(d.selected_participant_id, "탈퇴한 팀원"),
                               "from": [names.get(i, "탈퇴한 팀원") for i in got]}
    return out

@app.put("/api/projects/{code}/end")
def change_end(b: EndAt, c=Depends(ctx)):
    s, p, me = c
    if me.role != "leader": fail("팀장만 종료일을 변경할 수 있습니다.", 403)
    if phase(p) != "active": fail("평가가 시작된 뒤에는 종료일을 변경할 수 없습니다.")
    end_check(b.end_at)
    p.prev_end_at, p.end_at = p.end_at, b.end_at.astimezone(timezone.utc)
    s.commit()
    return {}

@app.post("/api/projects/{code}/image")
def upload(confirm: bool = Form(False), sample: int = Form(0), file: UploadFile | None = File(None), c=Depends(ctx)):
    s, p, me = c
    if phase(p) != "active": fail("프로젝트 진행 중에만 등록할 수 있습니다.")
    if not confirm: fail("실제 교환 코드가 없는 이미지인지 확인해 주세요.")
    if s.get(ExampleImage, me.id): fail("이미 등록했습니다. 삭제한 뒤 다시 등록해 주세요.")
    if file:
        data = file.file.read(1_000_001)
        ok = data.startswith((b"\x89PNG", b"\xff\xd8\xff")) or (data[:4] == b"RIFF" and data[8:12] == b"WEBP")
        if len(data) > 1_000_000 or not ok: fail("1MB 이하의 PNG, JPG, WEBP 파일만 등록할 수 있습니다.")
    elif sample in (1, 2, 3):
        data = f"sample:{sample}".encode()
    else:
        fail("예시 이미지를 선택해 주세요.")
    s.add(ExampleImage(participant_id=me.id, image_data=data)); s.commit()
    return {}

@app.delete("/api/projects/{code}/image")
def remove_image(c=Depends(ctx)):
    s, _, me = c
    s.execute(delete(ExampleImage).where(ExampleImage.participant_id == me.id)); s.commit()
    return {}

@app.post("/api/projects/{code}/evaluations")
def evaluate(b: Scores, c=Depends(ctx)):
    s, p, me = c
    if phase(p) != "evaluating": fail("지금은 평가 기간이 아닙니다.")
    targets = {m.id for m in members(s, p)} - {me.id}
    if not targets or set(b.scores) != targets: fail("본인을 제외한 모든 팀원을 평가해 주세요.")
    if s.scalar(select(Evaluation.id).where(Evaluation.evaluator_id == me.id).limit(1)): fail("이미 제출했습니다. 수정할 수 없습니다.")
    s.add_all(Evaluation(project_id=p.id, evaluator_id=me.id, target_id=t, score=v) for t, v in b.scores.items())
    s.commit()
    return {}

@app.delete("/api/projects/{code}/me")
def leave(request: Request, c=Depends(ctx)):
    s, p, me = c
    code = p.join_code
    if me.role == "leader":
        s.delete(p)  # 팀장 철회: 프로젝트 전체 삭제
    elif p.finalized_at:  # 확정 결과는 유지하고 식별 정보만 제거
        s.execute(delete(ExampleImage).where(ExampleImage.participant_id == me.id))
        me.nickname = f"탈퇴한 팀원 {me.id}"
    else:
        s.delete(me)
    s.commit()
    request.session["m"] = {k: v for k, v in request.session.get("m", {}).items() if k != code}
    return {}

@app.post("/api/feedback")
def feedback(b: Survey, s: Session = Depends(db)):
    s.add(Feedback(**b.model_dump())); s.commit()
    return {}
