"""Versioned platform endpoints. Every mutation is authenticated and CSRF protected."""
from datetime import datetime, timezone, timedelta
from uuid import UUID
import json
import math
import os

from flask import Blueprint, abort, jsonify, request, current_app, send_file, g, Response
from sqlalchemy import select, func, or_, update, delete, cast, Date, distinct, tuple_
from sqlalchemy.dialects.postgresql import insert

from .. import audit
from ..auth.web import admin_required, login_required, current_auth
from ..db import get_db
from ..models import User, UserSession, Book, Category, DailyActivity, ReadingOperation, SavedBook, BookEngagement, AdminAuditLog
from .storage import store_pdf, store_cover, path_for
from .analytics import cutoff_day
from contextlib import contextmanager

bp = Blueprint("platform", __name__, url_prefix="/api/v1")


def now():
    return datetime.now(timezone.utc)


def uid():
    return UUID(current_auth().user.id)


def db():
    database = get_db()
    if database is None:
        abort(503, "The platform database is not configured.")
    return database.session()


def json_body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        abort(400, "Expected a JSON object.")
    return data


def uuid_value(value):
    try:
        return UUID(str(value))
    except (ValueError, TypeError):
        abort(400, "Invalid identifier.")


def text_field(data, name, maximum, required=True):
    value = data.get(name, "")
    if not isinstance(value, str) or len(value.strip()) > maximum or required and not value.strip():
        abort(400, f"{name} must contain {'1–' if required else 'at most '}{maximum} characters.")
    return value.strip()


def iso(dt):
    return dt.isoformat() if dt else None


def book_json(book, category, readers=0, admin=False):
    data = dict(id=str(book.id), title=book.title, author=book.author, description=book.description,
                language=book.language, categoryId=str(book.category_id), category=category,
                status=book.status, featured=book.featured, rightsBasis=book.rights_basis,
                coverUrl=f"/api/v1/books/{book.id}/cover?v={book.cover_key}",
                contentHash=book.content_hash, fileSize=book.file_size, fileVersion=book.file_version,
                pageCount=book.page_count, publishedAt=iso(book.published_at), readers=readers)
    if admin:
        data.update(rightsConfirmed=book.rights_confirmed_at is not None, createdAt=iso(book.created_at))
    return data


def user_json(u):
    return dict(id=str(u.id), fullName=u.full_name, email=u.email, role=u.role, status=u.status,
                createdAt=iso(u.created_at), lastLoginAt=iso(u.last_login_at))


def pagination():
    try:
        page = max(1, min(100000, int(request.args.get("page", 1))))
        size = max(1, min(100, int(request.args.get("size", 20))))
    except ValueError:
        abort(400, "Invalid pagination.")
    return page, size


def categories(s):
    return [{"id": str(c.id), "name": c.name} for c in s.scalars(select(Category).order_by(Category.name))]


def search_filter(statement, model, fields):
    q = request.args.get("q", "").strip()[:200]
    if q:
        pattern = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        statement = statement.where(or_(*(field.ilike(pattern, escape="\\") for field in fields)))
    status = request.args.get("status")
    if status:
        statement = statement.where(model.status == status)
    return statement


def log(s, action, kind, target, **metadata):
    audit.record(s, actor_user_id=uid(), action=action, target_type=kind, target_id=target, metadata=metadata)


def active(s):
    s.execute(insert(DailyActivity).values(user_id=uid(), day=now().date().isoformat()).on_conflict_do_nothing())


@bp.post("/presence")
@login_required
def presence():
    with db() as s:
        active(s)
    return jsonify(ok=True)


@bp.get("/admin/users")
@admin_required
def admin_users():
    page, size = pagination()
    stmt = search_filter(select(User), User, (User.full_name, User.email))
    if role := request.args.get("role"):
        stmt = stmt.where(User.role == role)
    with db() as s:
        count = s.scalar(select(func.count()).select_from(stmt.subquery()))
        rows = s.scalars(stmt.order_by(User.created_at.desc(), User.id).offset((page-1)*size).limit(size))
        return jsonify(items=[user_json(u) for u in rows], total=count, page=page, size=size)


@bp.patch("/admin/users/<uuid:user_id>/status")
@admin_required
def user_status(user_id):
    status = json_body().get("status")
    if status not in ("ACTIVE", "SUSPENDED"):
        abort(400, "Invalid account status.")
    with db() as s:
        # Lock administrators consistently before locking the target; concurrent changes cannot strand the service.
        admins = s.scalars(select(User).where(User.role == "ADMIN").order_by(User.id).with_for_update()).all()
        u = s.scalar(select(User).where(User.id == user_id).with_for_update())
        if u is None:
            abort(404)
        if status == "SUSPENDED" and u.role == "ADMIN" and u.status == "ACTIVE":
            if sum(a.status == "ACTIVE" for a in admins) <= 1 or user_id == uid():
                abort(409, "Cannot suspend yourself or the last active administrator.")
        if status != u.status:
            previous = u.status
            u.status = status
            if status == "SUSPENDED":
                s.execute(update(UserSession).where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None)).values(revoked_at=now()))
            log(s, "user.suspended" if status == "SUSPENDED" else "user.restored", "user", u.id,
                previous_status=previous, new_status=status)
        return jsonify(user_json(u))


@bp.get("/admin/overview")
@admin_required
def overview():
    instant = now()
    today = instant.replace(hour=0, minute=0, second=0, microsecond=0)
    with db() as s:
        def count(model, *conditions):
            return s.scalar(select(func.count()).select_from(model).where(*conditions)) or 0
        start = today - timedelta(days=29)
        day = cast(func.timezone("UTC", User.created_at), Date)
        registrations = s.execute(select(day, func.count()).where(User.created_at >= start).group_by(day).order_by(day)).all()
        dau = s.execute(select(DailyActivity.day, func.count()).where(DailyActivity.day >= start.date().isoformat())
                        .group_by(DailyActivity.day).order_by(DailyActivity.day)).all()
        engagement = s.execute(select(Book.title, func.count(func.distinct(BookEngagement.user_id)))
            .join(BookEngagement, Book.id == BookEngagement.book_id)
            .where(BookEngagement.day >= start.date().isoformat()).group_by(Book.id, Book.title)
            .order_by(func.count(func.distinct(BookEngagement.user_id)).desc(), Book.title).limit(10)).all()
        online = s.scalar(select(func.count(func.distinct(UserSession.user_id))).join(User, User.id == UserSession.user_id)
            .where(User.status == "ACTIVE", UserSession.revoked_at.is_(None),
                   UserSession.expires_at > instant, UserSession.last_active_at >= instant-timedelta(minutes=5)))
        recent_books = s.execute(select(Book, Category.name).join(Category).order_by(Book.created_at.desc()).limit(6)).all()
        return jsonify(
            totals=dict(users=count(User), online=online or 0, today=count(User, User.created_at >= today),
                        week=count(User, User.created_at >= today-timedelta(days=today.weekday())),
                        month=count(User, User.created_at >= today.replace(day=1)), published=count(Book, Book.status=="PUBLISHED"),
                        readingActivity=s.scalar(select(func.count(distinct(tuple_(ReadingOperation.user_id, ReadingOperation.entity_id)))).where(ReadingOperation.entity_type=="reading_session", ReadingOperation.operation=="upsert")) or 0),
            registrations=[{"label": str(d), "value": n} for d,n in registrations],
            activeUsers=[{"label": d, "value": n} for d,n in dau],
            engagement=[{"label": t, "value": n} for t,n in engagement],
            recentUsers=[user_json(u) for u in s.scalars(select(User).order_by(User.created_at.desc()).limit(6))],
            recentBooks=[book_json(b,c,admin=True) for b,c in recent_books])


@bp.get("/categories")
def list_categories():
    with db() as s:
        return jsonify(items=categories(s))


@bp.post("/admin/categories")
@admin_required
def create_category():
    name = text_field(json_body(), "name", 100)
    with db() as s:
        if s.scalar(select(Category.id).where(func.lower(Category.name) == name.lower())):
            abort(409, "This category already exists.")
        c = Category(name=name)
        s.add(c)
        s.flush()
        log(s, "category.created", "category", c.id)
        return jsonify(id=str(c.id), name=c.name), 201


@bp.patch("/admin/categories/<uuid:category_id>")
@admin_required
def rename_category(category_id):
    name = text_field(json_body(), "name", 100)
    with db() as s:
        c = s.get(Category, category_id)
        if not c:
            abort(404)
        if s.scalar(select(Category.id).where(func.lower(Category.name)==name.lower(), Category.id!=category_id)):
            abort(409, "This category already exists.")
        c.name = name
        log(s, "category.renamed", "category", c.id)
        return jsonify(id=str(c.id), name=c.name)


@bp.delete("/admin/categories/<uuid:category_id>")
@admin_required
def remove_category(category_id):
    with db() as s:
        c = s.get(Category, category_id)
        if not c:
            abort(404)
        if s.scalar(select(Book.id).where(Book.category_id == category_id).limit(1)):
            abort(409, "Move books to another category before removing this one.")
        s.delete(c)
        log(s, "category.removed", "category", category_id)
        return jsonify(ok=True)


@bp.get("/admin/books")
@admin_required
def admin_books():
    page, size = pagination()
    stmt = search_filter(select(Book, Category.name).join(Category), Book, (Book.title, Book.author))
    if category := request.args.get("category"):
        stmt = stmt.where(Book.category_id == uuid_value(category))
    with db() as s:
        total = s.scalar(select(func.count()).select_from(stmt.subquery()))
        rows = s.execute(stmt.order_by(Book.created_at.desc(), Book.id).offset((page-1)*size).limit(size))
        return jsonify(items=[book_json(b,c,admin=True) for b,c in rows], total=total, page=page, size=size)


def edit_book_metadata(s, b, data, creating=False):
    for key, maxlen, required in (("title",500,True),("author",300,True),("description",5000,False),("language",40,True)):
        if creating or key in data:
            setattr(b, key, text_field(data,key,maxlen,required))
    if creating or "categoryId" in data:
        cat = s.get(Category, uuid_value(data.get("categoryId")))
        if not cat:
            abort(400, "Choose an existing category.")
        b.category_id = cat.id
    if "featured" in data:
        if data["featured"] not in ("true","false",True,False):
            abort(400, "Invalid featured value.")
        b.featured = data["featured"] in ("true", True)
    if "rightsBasis" in data:
        basis = text_field(data, "rightsBasis", 2000, False)
        if basis != b.rights_basis:
            b.rights_confirmed_at = None
            if b.status == "PUBLISHED":
                b.status = "DRAFT"
        b.rights_basis = basis
    if data.get("rightsConfirmed") in ("true", True):
        if not b.rights_basis:
            abort(400, "Enter the rights basis before confirming.")
        b.rights_confirmed_at = now()


@contextmanager
def assets_transaction():
    # Only delete newly written objects if validation or the DB transaction fails.
    g.new_book_assets=[]
    try:
        with db() as session:
            yield session
    except BaseException:
        for key in g.new_book_assets:
            path_for(key).unlink(missing_ok=True)
        raise


def replace_assets(b, *, creating=False):
    if creating or "pdf" in request.files:
        key, digest, size, page_count = store_pdf(request.files.get("pdf"))
        g.new_book_assets.append(key)
        b.file_key, b.content_hash, b.file_size, b.page_count = key, digest, size, page_count
        if not creating:
            b.file_version += 1
            b.rights_confirmed_at = None
            b.status = "DRAFT"
    if creating or "cover" in request.files:
        b.cover_key = store_cover(request.files.get("cover"))
        g.new_book_assets.append(b.cover_key)
        if not creating:
            b.rights_confirmed_at = None
            b.status = "DRAFT"


@bp.post("/admin/books")
@admin_required
def create_book():
    with assets_transaction() as s:
        b = Book(status="DRAFT", rights_basis="", featured=False, file_version=1)
        edit_book_metadata(s,b,request.form,True)
        replace_assets(b,creating=True)
        s.add(b)
        s.flush()
        log(s,"book.created","book",b.id,version=b.file_version)
        return jsonify(book_json(b,s.get(Category,b.category_id).name,admin=True)),201


@bp.patch("/admin/books/<uuid:book_id>")
@admin_required
def edit_book(book_id):
    data = request.form if request.mimetype == "multipart/form-data" else json_body()
    with assets_transaction() as s:
        b = s.scalar(select(Book).where(Book.id==book_id).with_for_update())
        if not b:
            abort(404)
        if b.status == "TAKEDOWN":
            abort(409, "A takedown is permanent. Create a new record after resolving the rights issue.")
        replace_assets(b)
        edit_book_metadata(s,b,data)
        log(s,"book.edited","book",b.id,version=b.file_version,field_names=list(data.keys()))
        if "pdf" in request.files:
            log(s,"book.file_replaced","book",b.id,version=b.file_version)
        if "cover" in request.files:
            log(s,"book.cover_replaced","book",b.id)
        return jsonify(book_json(b,s.get(Category,b.category_id).name,admin=True))


@bp.post("/admin/books/<uuid:book_id>/status")
@admin_required
def book_status(book_id):
    status=json_body().get("status")
    if status not in ("PUBLISHED","DRAFT","WITHDRAWN","TAKEDOWN"):
        abort(400,"Invalid book status.")
    with db() as s:
        b=s.scalar(select(Book).where(Book.id==book_id).with_for_update())
        if not b:
            abort(404)
        if b.status=="TAKEDOWN":
            abort(409,"A takedown is permanent.")
        if status=="PUBLISHED":
            if not b.rights_basis or not b.rights_confirmed_at:
                abort(409,"A rights declaration is required to publish.")
            if not path_for(b.file_key).is_file() or not path_for(b.cover_key).is_file():
                abort(409,"The PDF or cover is missing from storage.")
            if b.status!="PUBLISHED":
                b.published_at=now()
        if b.status!=status:
            previous=b.status
            b.status=status
            log(s,"book.status_changed","book",b.id,previous_status=previous,new_status=status,version=b.file_version)
        return jsonify(book_json(b,s.get(Category,b.category_id).name,admin=True))


@bp.get("/books")
def catalogue():
    page,size=pagination()
    recent=now()-timedelta(days=30)
    with db() as s:
        readers=select(BookEngagement.book_id,func.count(func.distinct(BookEngagement.user_id)).label("readers")).where(
            BookEngagement.day>=recent.date().isoformat()).group_by(BookEngagement.book_id).subquery()
        stmt=select(Book,Category.name,func.coalesce(readers.c.readers,0)).join(Category).outerjoin(readers,Book.id==readers.c.book_id).where(Book.status=="PUBLISHED")
        stmt=search_filter(stmt,Book,(Book.title,Book.author))
        if category:=request.args.get("category"):
            stmt=stmt.where(Book.category_id==uuid_value(category))
        section=request.args.get("section")
        if section=="featured":
            stmt=stmt.where(Book.featured.is_(True))
        if section=="trending":
            stmt=stmt.where(readers.c.readers>0).order_by(readers.c.readers.desc())
        total=s.scalar(select(func.count()).select_from(stmt.subquery()))
        rows=s.execute(stmt.order_by(Book.published_at.desc(),Book.id).offset((page-1)*size).limit(size))
        return jsonify(items=[book_json(b,c,n) for b,c,n in rows],total=total,page=page,size=size)


def visible_book(s,book_id,allow_admin=False):
    b=s.get(Book,book_id)
    auth=current_auth()
    if not b or b.status!="PUBLISHED" and not (allow_admin and auth and auth.user.role=="ADMIN"):
        abort(404)
    return b


@bp.get("/books/<uuid:book_id>")
def book_detail(book_id):
    with db() as s:
        b=visible_book(s,book_id)
        return jsonify(book_json(b,s.get(Category,b.category_id).name))


@bp.get("/books/<uuid:book_id>/cover")
def book_cover(book_id):
    with db() as s:
        b=visible_book(s, book_id,allow_admin=True)
        p=path_for(b.cover_key)
    if not p.is_file():
        abort(404)
    response=send_file(p,mimetype="image/jpeg",conditional=True,max_age=0)
    response.headers["Cache-Control"]="private, no-store"
    return response


@bp.get("/books/<uuid:book_id>/file")
@login_required
def book_file(book_id):
    with db() as s:
        b=visible_book(s,book_id)
        path=path_for(b.file_key)
        digest=b.content_hash
        version=b.file_version
    if not path.is_file():
        abort(404,"The file is temporarily unavailable.")
    if os.environ.get("PDL_X_ACCEL_BOOKS") == "1":
        response=Response(status=200,mimetype="application/pdf")
        response.headers["X-Accel-Redirect"]="/_private_books/"+path.name
        response.headers["Content-Disposition"]='attachment; filename="book.pdf"'
        response.set_etag(digest)
    else:
        response=send_file(path,mimetype="application/pdf",as_attachment=True,download_name="book.pdf",conditional=True,etag=digest,max_age=0)
    response.headers["Cache-Control"]="private, no-store"
    response.headers["X-PDL-SHA256"]=digest
    response.headers["X-PDL-Version"]=str(version)
    return response


@bp.get("/me/library")
@login_required
def saved_books():
    with db() as s:
        rows=s.execute(select(Book,Category.name).join(Category).join(SavedBook,SavedBook.book_id==Book.id)
            .where(SavedBook.user_id==uid()).order_by(SavedBook.saved_at.desc()))
        return jsonify(items=[book_json(b,c) for b,c in rows])


@bp.put("/me/library/<uuid:book_id>")
@login_required
def save_book(book_id):
    with db() as s:
        visible_book(s,book_id)
        s.execute(insert(SavedBook).values(user_id=uid(),book_id=book_id).on_conflict_do_nothing())
    return jsonify(ok=True)


@bp.delete("/me/library/<uuid:book_id>")
@login_required
def unsave_book(book_id):
    with db() as s:
        s.execute(delete(SavedBook).where(SavedBook.user_id==uid(),SavedBook.book_id==book_id))
    return jsonify(ok=True)


FIELDS={
    "reading_state":{"documentId","favorite","lastOpenedAt","page","position","progress"},
    "reading_session":{"documentId","startedAt","endedAt","startPage","endPage","maxPage","durationSeconds"},
    "bookmark":{"documentId","label","page","position"},
    "highlight":{"documentId","page","selectedText","rects","color","note"},
    "note":{"documentId","highlightId","page","title","body"},
}
COMMON={"id","createdAt","updatedAt","deletedAt","version"}


def check_reading_fields(kind, payload):
    def string(key, limit, nullable=False):
        value=payload.get(key)
        if nullable and value is None: return
        if not isinstance(value,str) or len(value)>limit:
            abort(400, f"Invalid {key}.")
    def number(key,low,high,integer=False,nullable=False):
        value=payload.get(key)
        if nullable and value is None:return
        if type(value) not in (int,float) or not math.isfinite(value) or not low<=value<=high or integer and type(value) is not int:
            abort(400,f"Invalid {key}.")
    def timestamp(key,nullable=False):
        value=payload.get(key)
        if nullable and value is None:return
        try:
            t=datetime.fromisoformat(value.replace("Z","+00:00"))
            if t.tzinfo is None:raise ValueError()
        except (AttributeError,TypeError,ValueError):
            abort(400,f"Invalid {key}.")
    if kind=="reading_state":
        if type(payload.get("favorite")) is not bool:abort(400,"Invalid favorite flag.")
        timestamp("lastOpenedAt",True)
        number("page",1,1000000,integer=True,nullable=True)
        for key in ("progress","position"):number(key,0,1,nullable=True)
    elif kind=="reading_session":
        for key in ("startedAt","endedAt"):timestamp(key)
        for key in ("startPage","endPage","maxPage"):number(key,1,1000000,integer=True,nullable=True)
        number("durationSeconds",0,100000000,integer=True)
    elif kind=="bookmark":
        string("label",200)
        number("page",1,1000000,integer=True,nullable=True)
        number("position",0,1,nullable=True)
    elif kind=="note":
        string("title",200);string("body",20000)
        number("page",1,1000000,integer=True,nullable=True)
        if payload.get("highlightId") is not None:uuid_value(payload["highlightId"])
    elif kind=="highlight":
        number("page",1,1000000,integer=True);string("selectedText",15000);string("note",5000,True)
        if payload.get("color") not in ("yellow","green","blue","pink"):abort(400,"Invalid highlight color.")
        rects=payload.get("rects")
        if not isinstance(rects,list) or not 1<=len(rects)<=600:abort(400,"Invalid highlight rectangles.")
        for rect in rects:
            if not isinstance(rect,dict) or set(rect)!={"x","y","w","h"} or any(type(v) not in (float,int) or not math.isfinite(v) or not 0<=v<=1.01 for v in rect.values()):
                abort(400,"Invalid highlight rectangle.")


def validate_operation(op):
    if not isinstance(op,dict):
        abort(400,"Invalid reading operation.")
    kind=op.get("entityType")
    operation=op.get("operation")
    payload=op.get("payload")
    if kind not in FIELDS or operation not in ("upsert","delete") or not isinstance(payload,dict):
        abort(400,"Unsupported reading operation.")
    if set(payload)-FIELDS[kind]-COMMON or len(json.dumps(payload))>120000:
        abort(400,"Invalid reading payload.")
    book_id=uuid_value(op.get("bookId"))
    entity_id=uuid_value(op.get("entityId"))
    if uuid_value(payload.get("id"))!=entity_id or (payload.get("documentId") is not None and uuid_value(payload["documentId"])!=book_id):
        abort(400,"Reading payload identifiers do not match.")
    if kind=="reading_state" and entity_id!=book_id:
        abort(400,"Invalid reading-state identifier.")
    base=op.get("baseVersion")
    if base is not None and (type(base) is not int or not 1 <= base <= 2147483647):
        abort(400,"Invalid base version.")
    if operation=="upsert":
        if payload.get("documentId") != str(book_id) or type(payload.get("version")) is not int or not 1 <= payload["version"] <= 2147483647:
            abort(400,"Invalid revision.")
        for key in ("createdAt","updatedAt"):
            try:
                timestamp=datetime.fromisoformat(payload[key].replace("Z","+00:00"))
                if timestamp.tzinfo is None: raise ValueError()
            except (KeyError,AttributeError,TypeError,ValueError):
                abort(400,"Invalid timestamp.")
        if payload.get("deletedAt") is not None:
            abort(400,"Upserts cannot be tombstones.")
        check_reading_fields(kind,payload)
    else:
        try:
            deleted=datetime.fromisoformat(payload["deletedAt"].replace("Z","+00:00"))
            if deleted.tzinfo is None:raise ValueError()
        except (KeyError,AttributeError,TypeError,ValueError):
            abort(400,"Invalid deletion timestamp.")
    return dict(operation_id=uuid_value(op.get("operationId")), device_id=uuid_value(op.get("deviceId")), base_version=base,
                book_id=book_id, entity_id=entity_id,
                entity_type=kind,operation=operation,payload=payload)


@bp.post("/me/sync")
@login_required
def sync():
    if request.content_length and request.content_length>2_000_000:
        abort(413,"Sync batch exceeds 2 MB.")
    ops=json_body().get("operations")
    if not isinstance(ops,list) or len(ops)>50:
        abort(400,"Send at most 50 reading operations, below 2 MB.")
    changes=[validate_operation(op) for op in ops]
    with db() as s:
        # The per-account lock preserves commit ordering for cursor-based download of changes.
        s.execute(select(User.id).where(User.id==uid()).with_for_update())
        active(s)
        for change in changes:
            # Withdrawn titles remain valid references so offline edits are not lost.
            if not s.get(Book,change["book_id"]):
                abort(400,"Unknown platform book.")
            receipt=s.execute(insert(ReadingOperation).values(user_id=uid(),**change).on_conflict_do_nothing())
            opened=change["payload"].get("lastOpenedAt")
            if receipt.rowcount and change["entity_type"]=="reading_state" and change["operation"]=="upsert" and opened:
                # Offline activity is attributed to the day the book was opened, not when it was synced.
                day=min(now().date(),datetime.fromisoformat(opened.replace("Z","+00:00")).astimezone(timezone.utc).date())
                if day >= cutoff_day(now().date()):
                    s.execute(insert(BookEngagement).values(user_id=uid(),book_id=change["book_id"],day=day.isoformat()).on_conflict_do_nothing())
        return jsonify(acknowledged=[str(c["operation_id"]) for c in changes])


@bp.get("/me/sync")
@login_required
def pull_sync():
    try:
        after=max(0,int(request.args.get("after","0")))
        if after > 9223372036854775807: raise ValueError()
    except ValueError:
        abort(400,"Invalid sync cursor.")
    with db() as s:
        rows=s.execute(select(ReadingOperation,Book,Category.name).join(Book,ReadingOperation.book_id==Book.id).join(Category,Book.category_id==Category.id)
            .where(ReadingOperation.user_id==uid(),ReadingOperation.sequence>after)
            .order_by(ReadingOperation.sequence).limit(51)).all()
        more=len(rows)>50
        rows=rows[:50]
        return jsonify(operations=[dict(sequence=str(op.sequence), operationId=str(op.operation_id),deviceId=str(op.device_id),
            bookId=str(op.book_id), entityId=str(op.entity_id), entityType=op.entity_type,operation=op.operation,
            baseVersion=op.base_version,payload=op.payload,book=book_json(book,category)) for op,book,category in rows],
            cursor=str(rows[-1][0].sequence if rows else after),more=more)


@bp.get("/admin/audit")
@admin_required
def audit_log():
    page,size=pagination()
    with db() as s:
        stmt=select(AdminAuditLog)
        if action:=request.args.get("action"):
            stmt=stmt.where(AdminAuditLog.action==action[:100])
        total=s.scalar(select(func.count()).select_from(stmt.subquery()))
        rows=s.scalars(stmt.order_by(AdminAuditLog.created_at.desc(),AdminAuditLog.id).offset((page-1)*size).limit(size))
        return jsonify(items=[dict(id=str(r.id),actorId=str(r.actor_user_id) if r.actor_user_id else None,
            action=r.action,targetType=r.target_type,targetId=r.target_id,createdAt=iso(r.created_at),details=r.details) for r in rows],
            total=total,page=page,size=size)
