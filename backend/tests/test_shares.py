"""Sharing a routine by link: the sharer's links, the public page, and adding a copy."""

import pytest
from sqlalchemy import text

from app.config import get_settings
from app.db import get_engine
from app.routers import shares

ALICE, BOB = "alice@example.com", "bob@example.com"


@pytest.fixture(autouse=True)
def fresh_view_limit():
    shares._views.clear()


@pytest.fixture
def billing_on(monkeypatch):
    monkeypatch.setattr(get_settings(), "stripe_secret_key", "sk_test_fake")
    monkeypatch.setattr(get_settings(), "billing_enabled_for", "all")


def set_plan(email, plan):
    with get_engine().begin() as conn:
        conn.execute(
            text("UPDATE app_user SET plan = :p WHERE email = :e"), {"p": plan, "e": email}
        )


def ex_id(client, h, name):
    rows = client.get("/api/exercises", headers=h).json()
    return next(e["id"] for e in rows if e["name"] == name)


def customs(client, h):
    return [e for e in client.get("/api/exercises", headers=h).json() if e["custom"]]


def add_custom(client, h, name, **extra):
    body = {"name": name, "equipment": "Other", "muscle_group": "Back", **extra}
    res = client.post("/api/exercises", json=body, headers=h)
    assert res.status_code == 201, res.text
    return res.json()["id"]


def add_routine(client, h, name="Pull", ids=None):
    ids = ids or [ex_id(client, h, "Pull-Up"), ex_id(client, h, "Bench Press")]
    res = client.post("/api/routines", json={"name": name, "exercise_ids": ids}, headers=h)
    assert res.status_code == 201, res.text
    return res.json()


def share(client, h, routine_id):
    return client.post(f"/api/routines/{routine_id}/shares", headers=h)


def add(client, h, token):
    return client.post(f"/api/shared-routines/{token}/add", headers=h)


@pytest.fixture
def shared(client, signed_in):
    """Alice's headers, her routine, and a link to it."""
    h = signed_in(ALICE)
    routine = add_routine(client, h)
    return h, routine, share(client, h, routine["id"]).json()


def test_public_page_shows_only_the_routine(client, shared):
    _, _, link = shared
    assert len(link["token"]) >= 22
    res = client.get(f"/api/shared-routines/{link['token']}")
    assert res.status_code == 200
    # Kept at the edge for a minute at most, and never by a browser.
    assert res.headers["cache-control"] == "public, max-age=0, s-maxage=60"
    body = res.json()
    assert set(body) == {"name", "exercises"}
    assert body["name"] == "Pull"
    assert [e["name"] for e in body["exercises"]] == ["Pull-Up", "Bench Press"]
    fields = {"name", "equipment", "muscle_group", "primary_muscles", "secondary_muscles"}
    assert set(body["exercises"][0]) == fields | {"superset", "rounds"}
    # The muscles shade the body map on the shared page.
    assert "chest" in body["exercises"][1]["primary_muscles"]
    assert "alice" not in res.text


def test_link_is_live_but_a_copy_is_a_snapshot(client, shared, signed_in):
    alice, routine, link = shared
    bob = signed_in(BOB)
    copy = add(client, bob, link["token"]).json()["routine"]
    client.patch(f"/api/routines/{routine['id']}", json={"name": "Pull v2"}, headers=alice)
    assert client.get(f"/api/shared-routines/{link['token']}").json()["name"] == "Pull v2"
    assert client.get(f"/api/routines/{copy['id']}", headers=bob).json()["name"] == "Pull"


def test_add_once_then_already(client, shared, signed_in):
    alice, routine, link = shared
    bob = signed_in(BOB)
    first = add(client, bob, link["token"])
    assert first.status_code == 201
    copy = first.json()["routine"]
    assert (first.json()["already"], copy["received"]) == (False, True)
    assert [e["name"] for e in copy["exercises"]] == ["Pull-Up", "Bench Press"]

    again = add(client, bob, link["token"])
    assert (again.status_code, again.json()["already"]) == (200, True)
    assert again.json()["routine"]["id"] == copy["id"]
    assert len(client.get("/api/routines", headers=bob).json()) == 1
    links = client.get(f"/api/routines/{routine['id']}/shares", headers=alice).json()
    assert [s["copies"] for s in links] == [1]

    # Deleted it since: the link adds it again.
    client.delete(f"/api/routines/{copy['id']}", headers=bob)
    assert add(client, bob, link["token"]).status_code == 201


def test_your_own_link_gives_you_your_own_routine(client, shared):
    alice, routine, link = shared
    res = add(client, alice, link["token"])
    assert (res.status_code, res.json()["already"]) == (200, True)
    assert res.json()["routine"]["id"] == routine["id"]


def test_adding_needs_sign_in(client, shared):
    assert add(client, {}, shared[2]["token"]).status_code == 401


def test_custom_exercises_come_along(client, signed_in):
    alice, bob = signed_in(ALICE), signed_in(BOB)
    ring = add_custom(client, alice, "Ring Row", body_weight_pct=60)
    helped = add_custom(client, alice, "Helped Chin", body_weight_pct=100, assisted=True)
    sled = add_custom(client, alice, "Sled Drag")
    bobs_sled = add_custom(client, bob, "sled drag")  # he has this one already
    routine = add_routine(client, alice, ids=[ring, sled, helped, ring])
    token = share(client, alice, routine["id"]).json()["token"]

    got = add(client, bob, token).json()["routine"]["exercises"]
    assert [e["name"] for e in got] == ["Ring Row", "sled drag", "Helped Chin", "Ring Row"]
    assert got[1]["id"] == bobs_sled
    assert got[0]["id"] == got[3]["id"] != ring
    assert (got[0]["body_weight_pct"], got[0]["muscle_group"]) == (60, "Back")
    assert (got[2]["body_weight_pct"], got[2]["assisted"]) == (100, True)
    assert len(customs(client, bob)) == 3
    assert len(customs(client, alice)) == 3


def test_revoked_and_unknown_links(client, shared, signed_in):
    alice, routine, link = shared
    bob = signed_in(BOB)
    url = f"/api/routine-shares/{link['id']}"
    refused = client.delete(url, headers=bob)
    assert (refused.status_code, "x-edge-purge" in refused.headers) == (404, False)
    for _ in range(2):  # again, in case the first answer got lost
        res = client.delete(url, headers=alice)
        assert res.status_code == 204
        # The Worker drops its copy of the page.
        assert res.headers["x-edge-purge"] == f"/api/shared-routines/{link['token']}"
    for token in (link["token"], "nope"):
        res = client.get(f"/api/shared-routines/{token}")
        assert (res.status_code, res.json()["detail"]) == (404, "This link isn't active.")
        assert res.headers["cache-control"] == "public, max-age=0, s-maxage=60"
        assert add(client, bob, token).status_code == 404
    assert client.get(f"/api/routines/{routine['id']}/shares", headers=alice).json() == []


def test_links_are_private_to_the_owner(client, shared, signed_in):
    _, routine, _ = shared
    bob = signed_in(BOB)
    assert share(client, bob, routine["id"]).status_code == 404
    assert client.get(f"/api/routines/{routine['id']}/shares", headers=bob).status_code == 404


def test_sending_is_pro_receiving_is_free(client, signed_in, billing_on):
    alice, bob = signed_in(ALICE), signed_in(BOB)
    set_plan(ALICE, "pro")
    ids = [add_custom(client, alice, f"Lift {i}") for i in range(6)]
    routine = add_routine(client, alice, ids=ids)
    link = share(client, alice, routine["id"]).json()

    # Bob is Free: he gets it all, past the limit of 5 custom exercises, and can log with it.
    copy = add(client, bob, link["token"]).json()["routine"]
    assert len(customs(client, bob)) == 6
    run = client.post("/api/workouts", json={"routine_id": copy["id"]}, headers=bob)
    assert run.status_code == 201
    log = {"weight": 50, "reps": 5, "sets": 3, "workout_id": run.json()["id"]}
    last = copy["exercises"][-1]["id"]
    assert client.post(f"/api/exercises/{last}/logs", json=log, headers=bob).status_code == 201
    # But not edit it or pass it on.
    res = client.patch(f"/api/routines/{copy['id']}", json={"name": "Mine"}, headers=bob)
    assert res.status_code == 402
    assert share(client, bob, copy["id"]).status_code == 402
    assert client.delete(f"/api/routines/{copy['id']}", headers=bob).status_code == 204

    # Alice's Pro lapses: her link keeps working and she can turn it off, but not make more.
    set_plan(ALICE, "free")
    assert client.get(f"/api/shared-routines/{link['token']}").status_code == 200
    assert share(client, alice, routine["id"]).status_code == 402
    assert len(client.get(f"/api/routines/{routine['id']}/shares", headers=alice).json()) == 1
    assert client.delete(f"/api/routine-shares/{link['id']}", headers=alice).status_code == 204


def test_a_copy_outlives_the_sharers_account(client, shared, signed_in, billing_on):
    alice, _, link = shared
    bob = signed_in(BOB)
    copy = add(client, bob, link["token"]).json()["routine"]
    res = client.request("DELETE", "/api/me", json={"email": ALICE}, headers=alice)
    assert res.status_code == 204
    assert client.get(f"/api/shared-routines/{link['token']}").status_code == 404
    kept = client.get(f"/api/routines/{copy['id']}", headers=bob).json()
    assert len(kept["exercises"]) == 2
    start = {"routine_id": copy["id"]}
    assert client.post("/api/workouts", json=start, headers=bob).status_code == 201


def test_link_limits(client, shared, monkeypatch):
    alice, routine, _ = shared
    monkeypatch.setattr(shares, "MAX_LINKS_PER_HOUR", 2)
    second = share(client, alice, routine["id"])
    assert second.status_code == 201
    # Turning one off doesn't earn another this hour.
    client.delete(f"/api/routine-shares/{second.json()['id']}", headers=alice)
    assert share(client, alice, routine["id"]).status_code == 429
    monkeypatch.setattr(shares, "MAX_LINKS_PER_HOUR", 100)
    monkeypatch.setattr(shares, "MAX_ACTIVE_LINKS", 1)
    assert share(client, alice, routine["id"]).status_code == 409


def test_public_page_is_rate_limited(client, shared, monkeypatch):
    monkeypatch.setattr(shares, "VIEWS_PER_MINUTE", 2)
    url = f"/api/shared-routines/{shared[2]['token']}"
    views = [client.get(url) for _ in range(3)]
    assert [v.status_code for v in views] == [200, 200, 429]
    assert "cache-control" not in views[2].headers  # one visitor's limit is never kept for others


def test_export_lists_links(client, shared, signed_in):
    alice, _, link = shared
    bob = signed_in(BOB)
    add(client, bob, link["token"])
    mine = client.get("/api/me/export", headers=alice).json()["routines"][0]
    assert mine["from_shared_link"] is False
    assert [(s["times_added"], s["turned_off_at"]) for s in mine["shared_links"]] == [(1, None)]
    theirs = client.get("/api/me/export", headers=bob).json()["routines"][0]
    assert (theirs["from_shared_link"], theirs["shared_links"]) == (True, [])
