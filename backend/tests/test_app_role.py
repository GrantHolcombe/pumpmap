"""Migrations 0004 and 0009: the API's database role (pumpmap_app) can use rows and nothing more."""

from sqlalchemy import text

from app.db import get_engine

ROLE = "pumpmap_app"


def query(sql, **params):
    with get_engine().connect() as conn:
        return conn.execute(text(sql), params).scalar()


def test_role_is_a_plain_login():
    attrs = query(
        "SELECT row(rolsuper, rolcreatedb, rolcreaterole, rolcanlogin)::text "
        "FROM pg_roles WHERE rolname = :r",
        r=ROLE,
    )
    assert attrs == "(f,f,f,t)"


def test_rows_in_app_tables_only():
    for table in (
        "app_user",
        "email_login_code",
        "exercise",
        "log_entry",
        "log_set",
        "body_stat",
        "routine_share",
        "push_subscription",
        "demo_flag",
        "demo_request",
        "log_import",
        "log_import_row",
    ):
        for priv in ("SELECT", "INSERT", "UPDATE", "DELETE"):
            assert query("SELECT has_table_privilege(:r, :t, :p)", r=ROLE, t=table, p=priv), (
                table,
                priv,
            )
        assert not query("SELECT has_table_privilege(:r, :t, 'TRUNCATE')", r=ROLE, t=table)
    assert not query("SELECT has_table_privilege(:r, 'alembic_version', 'SELECT')", r=ROLE)
    assert not query("SELECT has_schema_privilege(:r, 'public', 'CREATE')", r=ROLE)
    assert query("SELECT has_sequence_privilege(:r, 'log_entry_id_seq', 'USAGE')", r=ROLE)


def test_old_role_name_is_gone():
    # Migration 0009 renamed overloader_app (the working name) to pumpmap_app.
    assert not query("SELECT exists(SELECT 1 FROM pg_roles WHERE rolname = 'overloader_app')")
