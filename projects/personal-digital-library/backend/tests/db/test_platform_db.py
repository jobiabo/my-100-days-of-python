"""Real PostgreSQL platform integration test; no simulated database or fabricated engagement."""
from datetime import datetime, timezone
from io import BytesIO
from uuid import uuid4, UUID
from pathlib import Path

from PIL import Image
from pypdf import PdfWriter
from sqlalchemy import select, text

from app import create_app
from app.config import Config
from app.auth.oidc import GoogleOidc
from app.models import AdminAuditLog, ReadingOperation, DailyActivity, DailyActivityTotal, BookEngagement, BookEngagementTotal
from tests.support.fake_google import FakeGoogle, CLIENT_ID, CLIENT_SECRET
from tests.test_auth_flow import ORIGIN, SECRET, sign_in, csrf_headers


def pdf():
    stream = BytesIO()
    writer = PdfWriter()
    writer.add_blank_page(width=100,height=100)
    writer.write(stream)
    stream.seek(0)
    return stream


def cover():
    stream = BytesIO()
    Image.new("RGB",(40,60),"purple").save(stream,"PNG")
    stream.seek(0)
    return stream


def test_platform_lifecycle_permissions_and_offline_sync(migrated_engine, test_database_url, tmp_path, monkeypatch):
    monkeypatch.setenv("PDL_BOOK_STORAGE_DIR",str(tmp_path))
    with migrated_engine.begin() as connection:
        connection.execute(text("TRUNCATE reading_operations, saved_books, book_engagement, book_engagement_totals, daily_activity_totals, daily_activity, books, categories, oauth_login_attempts, user_sessions, auth_identities, admin_audit_logs, users CASCADE"))
    google=FakeGoogle()
    oidc=GoogleOidc(client_id=CLIENT_ID,client_secret=CLIENT_SECRET,redirect_uri=f"{ORIGIN}/api/v1/auth/google/callback",http=google,jwk_client=google.jwk_client)
    app=create_app(Config(env="testing",database_url=test_database_url,secret_key=SECRET,public_base_url=ORIGIN,google_client_id=CLIENT_ID,google_client_secret=CLIENT_SECRET),oidc=oidc)
    admin=app.test_client();member=app.test_client();guest=app.test_client()
    try:
        assert guest.get("/api/v1/admin/overview").status_code==404
        sign_in(admin,google)
        admin_id=admin.get("/api/v1/auth/session").json["user"]["id"]
        assert admin.get("/api/v1/admin/overview").status_code==404
        app.extensions["pdl_auth_store"].set_role(admin_id,"ADMIN",reason="test")
        headers=csrf_headers(admin)
        stats=admin.get("/api/v1/admin/overview").json
        assert stats["totals"]["users"]==1 and stats["totals"]["published"]==0 and stats["engagement"]==[]
        assert admin.post("/api/v1/admin/categories",json={"name":"Science"}).status_code==403
        cat=admin.post("/api/v1/admin/categories",json={"name":"Science"},headers=headers).json
        assert cat["name"]=="Science"
        params={"title":"A sample test book","author":"Testing team","description":"Test fixture only","language":"English","categoryId":cat["id"],"featured":"true"}
        before=set(tmp_path.iterdir())
        assert admin.post("/api/v1/admin/books",data={**params,"pdf":(BytesIO(b"bad"),"fake.pdf"),"cover":(cover(),"cover.png")},headers=headers).status_code==400
        assert set(tmp_path.iterdir())==before
        assert admin.post("/api/v1/admin/books",data={**params,"pdf":(pdf(),"book.pdf"),"cover":(BytesIO(b"bad"),"cover.png")},headers=headers).status_code==400
        assert set(tmp_path.iterdir())==before
        response=admin.post("/api/v1/admin/books",data={**params,"pdf":(pdf(),"book.pdf"),"cover":(cover(),"cover.png")},headers=headers)
        assert response.status_code==201, response.get_json()
        book=response.json;bid=book["id"]
        assert book["status"]=="DRAFT"
        assert guest.get(f"/api/v1/books/{bid}").status_code==404
        assert guest.get(f"/api/v1/books/{bid}/cover").status_code==404
        status=f"/api/v1/admin/books/{bid}/status"
        assert admin.post(status,json={"status":"PUBLISHED"},headers=headers).status_code==409
        assert admin.patch(f"/api/v1/admin/books/{bid}",json={"rightsBasis":"Original test fixture; distribution authorised","rightsConfirmed":True},headers=headers).status_code==200
        assert admin.post(status,json={"status":"PUBLISHED"},headers=headers).status_code==200
        assert guest.get("/api/v1/books?section=featured").json["items"][0]["id"]==bid
        assert guest.get("/api/v1/books?section=trending").json["items"]==[]
        assert guest.get(f"/api/v1/books/{bid}/file").status_code==401
        google.next_claims={"sub":"reader-2","email":"reader@example.com","name":"Reader"}
        sign_in(member,google)
        mheaders=csrf_headers(member)
        member_id=member.get("/api/v1/auth/session").json["user"]["id"]
        assert member.get("/api/v1/admin/users").status_code==404
        assert member.post(status,json={"status":"DRAFT"},headers=mheaders).status_code==404
        assert member.put(f"/api/v1/me/library/{bid}",headers=mheaders).status_code==200
        assert len(member.get("/api/v1/me/library").json["items"])==1
        assert admin.get("/api/v1/me/library").json["items"]==[]
        f=member.get(f"/api/v1/books/{bid}/file",headers={"Range":"bytes=0-9"})
        assert f.status_code==206 and f.data.startswith(b"%PDF-") and f.headers["X-PDL-SHA256"]==book["contentHash"]
        f.close()
        timestamp=datetime.now(timezone.utc).isoformat()
        def op():
            return {"operationId":str(uuid4()),"deviceId":str(uuid4()),"bookId":bid,"entityId":bid,"entityType":"reading_state","operation":"upsert","baseVersion":None,
                    "payload":{"id":bid,"documentId":bid,"version":1,"createdAt":timestamp,"updatedAt":timestamp,"deletedAt":None,"favorite":False,"page":1,"progress":1,"position":None,"lastOpenedAt":timestamp}}
        operations=[op(),op()]
        for _ in range(2):
            receipt=member.post("/api/v1/me/sync",json={"operations":operations},headers=mheaders)
            assert receipt.status_code==200,receipt.get_json()
            assert len(receipt.json["acknowledged"])==2
        with app.extensions["pdl_db"].session() as s:
            assert len(s.scalars(select(ReadingOperation)).all())==2
        assert len(member.get("/api/v1/me/sync").json["operations"])==2
        assert admin.get("/api/v1/me/sync").json["operations"]==[]
        assert guest.get("/api/v1/books?section=trending").json["items"][0]["readers"]==1
        assert admin.get("/api/v1/admin/overview").json["engagement"][0]["value"]==1
        assert member.post("/api/v1/presence",headers=mheaders).status_code==200
        assert admin.get("/api/v1/admin/overview").json["activeUsers"][0]["value"]==1
        assert admin.patch(f"/api/v1/admin/users/{admin_id}/status",json={"status":"SUSPENDED"},headers=headers).status_code==409
        assert admin.patch(f"/api/v1/admin/users/{member_id}/status",json={"status":"SUSPENDED"},headers=headers).status_code==200
        assert member.get("/api/v1/auth/session").json["authenticated"] is False
        assert member.get(f"/api/v1/books/{bid}/file").status_code==401
        assert admin.patch(f"/api/v1/admin/users/{member_id}/status",json={"status":"ACTIVE"},headers=headers).status_code==200
        assert member.get("/api/v1/auth/session").json["authenticated"] is False
        response=admin.patch(f"/api/v1/admin/books/{bid}",data={"pdf":(pdf(),"replacement.pdf"),"rightsConfirmed":"true"},headers=headers)
        assert response.status_code==200,response.get_json()
        assert response.json["fileVersion"]==2 and response.json["status"]=="DRAFT"
        assert admin.post(status,json={"status":"PUBLISHED"},headers=headers).status_code==200
        assert guest.get(f"/api/v1/books/{bid}").json["fileVersion"]==2
        assert admin.post(status,json={"status":"TAKEDOWN"},headers=headers).status_code==200
        assert guest.get(f"/api/v1/books/{bid}").status_code==404
        assert member.get("/api/v1/admin/audit").status_code==404
        assert admin.get("/api/v1/admin/audit").status_code==200
        with app.extensions["pdl_db"].session() as s:
            s.add(DailyActivity(user_id=UUID(member_id),day="2020-01-01"))
            s.add(BookEngagement(user_id=UUID(member_id),book_id=UUID(bid),day="2020-01-01"))
        for _ in range(2):
            result=app.test_cli_runner().invoke(args=["pdl","rollup-activity"])
            assert result.exit_code==0,result.output
        with app.extensions["pdl_db"].session() as s:
            assert s.get(DailyActivityTotal,"2020-01-01").readers==1
            assert s.scalar(select(BookEngagementTotal.readers).where(BookEngagementTotal.day=="2020-01-01"))==1
            assert s.scalar(select(DailyActivity).where(DailyActivity.day=="2020-01-01")) is None
            actions={r.action for r in s.scalars(select(AdminAuditLog))}
            assert {"admin.role_changed","category.created","book.created","book.edited","book.file_replaced","book.status_changed","user.suspended","user.restored"}<=actions
    finally:
        app.extensions["pdl_db"].dispose()
