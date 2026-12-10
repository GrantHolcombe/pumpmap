"""The check that stops a test run from wiping a real database."""

import pytest
from db_guard import refusal


@pytest.mark.parametrize(
    "url",
    [
        "postgresql://postgres:postgres@127.0.0.1:5432/pumpmap_test",
        "postgres://u:p@postgres:5432/pumpmap_e2e",
        "postgresql://u:p@host/pumpmap_test?sslmode=require",
    ],
)
def test_test_databases_are_accepted(url):
    assert refusal(url) is None


@pytest.mark.parametrize(
    "url",
    [
        "postgresql://u:sekrit@host/pumpmap",  # production's name
        "postgresql://u:sekrit@host/neondb?sslmode=require",  # the Neon dev branch's
        "postgresql://u:sekrit@host/pumpmap?application_name=x_test",
        "postgresql://u:sekrit@host/pumpmap_test?dbname=pumpmap",
        "postgresql://u:sekrit@host/pumpmap_test_copy",
        "postgresql://u:sekrit@host_test",
        "sekrit",
    ],
)
def test_anything_else_is_refused_without_showing_the_password(url):
    why = refusal(url)
    assert why
    assert "sekrit" not in why
