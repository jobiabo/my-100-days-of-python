"""Server-side administration commands. This is the ONLY way an administrator is created:
there is no web endpoint, parameter or screen that can grant the ADMIN role.

    flask --app wsgi pdl promote-admin --email you@example.com
    flask --app wsgi pdl demote-admin  --email you@example.com
    flask --app wsgi pdl list-admins
"""

from __future__ import annotations

import click
from flask import current_app
from flask.cli import AppGroup

from .records import ROLE_ADMIN, ROLE_USER, STATUS_ACTIVE
from .store import LastAdminError

pdl_cli = AppGroup("pdl", help="PDL administration commands (run on the server).")


def _store():
    store = current_app.extensions.get("pdl_auth_store")
    if store is None:
        raise click.ClickException("No database is configured. Set PDL_DATABASE_URL (see docs/SETUP_POSTGRESQL.md).")
    return store


def _pick_user(email: str, user_id: str | None):
    matches = _store().find_users_by_email(email)
    if user_id:
        matches = [u for u in matches if u.id == user_id]
    if not matches:
        raise click.ClickException(
            f"No account with the email {email!r}. The person must sign in with Google once first, "
            "then run this command again."
        )
    if len(matches) > 1:
        lines = "\n".join(f"  {u.id}  {u.full_name}  created {u.created_at:%Y-%m-%d}" for u in matches)
        raise click.ClickException(f"More than one account uses {email!r}. Re-run with --user-id:\n{lines}")
    return matches[0]


@pdl_cli.command("promote-admin")
@click.option("--email", required=True, help="Email of an account that has already signed in once.")
@click.option("--user-id", default=None, help="Needed only if several accounts share the email.")
@click.confirmation_option(prompt="Grant ADMIN access to this account?")
def promote_admin(email: str, user_id: str | None) -> None:
    user = _pick_user(email, user_id)
    if user.status != STATUS_ACTIVE:
        raise click.ClickException("That account is suspended. Restore it before promoting it.")
    if user.role == ROLE_ADMIN:
        click.echo(f"{user.email} is already an administrator.")
        return
    updated = _store().set_role(user.id, ROLE_ADMIN, reason="cli_promote")
    click.echo(f"Done: {updated.full_name} <{updated.email}> is now an administrator (recorded in the audit log).")


@pdl_cli.command("demote-admin")
@click.option("--email", required=True)
@click.option("--user-id", default=None)
@click.confirmation_option(prompt="Remove ADMIN access from this account?")
def demote_admin(email: str, user_id: str | None) -> None:
    user = _pick_user(email, user_id)
    try:
        updated = _store().set_role(user.id, ROLE_USER, reason="cli_demote")
    except LastAdminError as exc:
        raise click.ClickException(f"{exc} Promote another administrator first.") from exc
    click.echo(f"Done: {updated.email} is now an ordinary user.")


@pdl_cli.command("list-admins")
def list_admins() -> None:
    click.echo(f"Active administrators: {_store().count_active_admins()}")


@pdl_cli.command("rollup-activity")
def rollup_activity() -> None:
    """Aggregate daily activity older than 13 calendar months, then discard reader identifiers."""
    from datetime import datetime, timezone
    from ..platform.analytics import cutoff_day
    from sqlalchemy import select, func, delete, text
    from sqlalchemy.dialects.postgresql import insert
    from ..db import get_db
    from ..models import DailyActivity, DailyActivityTotal, BookEngagement, BookEngagementTotal
    from ..audit import record

    instant=datetime.now(timezone.utc).date()
    cutoff=cutoff_day(instant).isoformat()
    database=get_db()
    if database is None: raise click.ClickException("Database not configured.")
    with database.session() as s:
        s.execute(text("SELECT pg_advisory_xact_lock(59174021)"))
        days=s.execute(select(DailyActivity.day,func.count()).where(DailyActivity.day<cutoff).group_by(DailyActivity.day)).all()
        for day,count in days:
            q=insert(DailyActivityTotal).values(day=day,readers=count)
            s.execute(q.on_conflict_do_update(index_elements=["day"],set_={"readers":DailyActivityTotal.readers+q.excluded.readers}))
        books=s.execute(select(BookEngagement.book_id,BookEngagement.day,func.count()).where(BookEngagement.day<cutoff).group_by(BookEngagement.book_id,BookEngagement.day)).all()
        for book,day,count in books:
            q=insert(BookEngagementTotal).values(book_id=book,day=day,readers=count)
            s.execute(q.on_conflict_do_update(index_elements=["book_id","day"],set_={"readers":BookEngagementTotal.readers+q.excluded.readers}))
        activity=s.execute(delete(DailyActivity).where(DailyActivity.day<cutoff)).rowcount
        engagement=s.execute(delete(BookEngagement).where(BookEngagement.day<cutoff)).rowcount
        record(s,actor_user_id=None,action="analytics.rolled_up",metadata={"count":activity+engagement})
        click.echo(f"Aggregated {activity} daily presence and {engagement} book engagement rows.")
