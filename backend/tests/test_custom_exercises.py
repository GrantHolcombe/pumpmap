def names(client, headers):
    return [e["name"] for e in client.get("/api/exercises", headers=headers).json()]


def create(client, headers, name="Hammer Strength Row", equipment="Machine", muscle="Back"):
    return client.post(
        "/api/exercises",
        json={"name": name, "equipment": equipment, "muscle_group": muscle},
        headers=headers,
    )


def test_custom_exercise_is_personal(client, signed_in):
    alice = signed_in("alice@example.com")
    bob = signed_in("bob@example.com")
    res = create(client, alice, name="  Hammer   Strength Row ")
    assert res.status_code == 201
    ex = res.json()
    assert ex["name"] == "Hammer Strength Row"  # whitespace tidied
    assert ex["custom"] is True and ex["retired"] is False

    assert "Hammer Strength Row" in names(client, alice)
    assert "Hammer Strength Row" not in names(client, bob)
    # Bob can't open, log to, edit or delete it.
    assert client.get(f"/api/exercises/{ex['id']}", headers=bob).status_code == 404
    log = {"weight": 100, "reps": 10, "sets": 3}
    assert client.post(f"/api/exercises/{ex['id']}/logs", json=log, headers=bob).status_code == 404
    assert client.get(f"/api/exercises/{ex['id']}/logs", headers=bob).status_code == 404
    assert (
        client.patch(f"/api/exercises/{ex['id']}", json={"name": "x"}, headers=bob).status_code
        == 404
    )
    assert client.delete(f"/api/exercises/{ex['id']}", headers=bob).status_code == 404

    # Alice can log to it, and it shows in her Recent.
    assert (
        client.post(f"/api/exercises/{ex['id']}/logs", json=log, headers=alice).status_code == 201
    )
    recent = client.get("/api/exercises/recent", headers=alice).json()
    assert recent[0]["exercise"]["custom"] is True


def test_names_unique_per_user_but_may_match_catalog(client, signed_in):
    alice = signed_in("alice@example.com")
    bob = signed_in("bob@example.com")
    assert create(client, alice).status_code == 201
    assert create(client, alice, name="hammer strength row").status_code == 409
    assert create(client, bob).status_code == 201  # someone else's is fine
    assert (
        create(client, alice, name="Bench Press", equipment="Barbell", muscle="Chest").status_code
        == 201
    )


def test_validation(client, signed_in):
    headers = signed_in()
    assert create(client, headers, name="   ").status_code == 422
    assert create(client, headers, name="x" * 81).status_code == 422
    assert create(client, headers, equipment="Spaceship").status_code == 422
    assert create(client, headers, muscle="Elbows").status_code == 422


def test_edit_custom_but_not_catalog(client, signed_in):
    headers = signed_in()
    ex = create(client, headers).json()
    other = create(client, headers, name="Belt Squat").json()
    res = client.patch(
        f"/api/exercises/{ex['id']}",
        json={"name": "Iso Row", "muscle_group": "Back"},
        headers=headers,
    )
    assert res.status_code == 200 and res.json()["name"] == "Iso Row"
    assert (
        client.patch(
            f"/api/exercises/{ex['id']}", json={"name": "belt squat"}, headers=headers
        ).status_code
        == 409
    )
    assert (
        client.patch(f"/api/exercises/{ex['id']}", json={"name": None}, headers=headers).status_code
        == 422
    )
    assert other["id"]

    bench = next(
        e
        for e in client.get("/api/exercises", headers=headers).json()
        if e["name"] == "Bench Press"
    )
    assert bench["custom"] is False
    assert (
        client.patch(
            f"/api/exercises/{bench['id']}", json={"name": "Mine"}, headers=headers
        ).status_code
        == 404
    )
    assert client.delete(f"/api/exercises/{bench['id']}", headers=headers).status_code == 404


def test_delete_custom_removes_its_logs(client, signed_in):
    headers = signed_in()
    ex = create(client, headers).json()
    client.post(
        f"/api/exercises/{ex['id']}/logs",
        json={"weight": 50, "reps": 5, "sets": 5},
        headers=headers,
    )
    assert client.delete(f"/api/exercises/{ex['id']}", headers=headers).status_code == 204
    assert "Hammer Strength Row" not in names(client, headers)
    assert client.get("/api/exercises/recent", headers=headers).json() == []
    assert client.get("/api/stats", headers=headers).json()["entries"] == 0


def test_bodyweight_and_assisted_custom_exercises(client, signed_in):
    headers = signed_in()
    weighted = create(client, headers, name="Weighted Dip Station", muscle="Chest").json()
    assert weighted["body_weight_pct"] is None and weighted["assisted"] is False

    res = client.post(
        "/api/exercises",
        json={
            "name": "Assisted Dip",
            "equipment": "Machine",
            "muscle_group": "Chest",
            "body_weight_pct": 100,
            "assisted": True,
        },
        headers=headers,
    )
    assert res.status_code == 201
    assert res.json()["body_weight_pct"] == 100 and res.json()["assisted"] is True

    # Weights to bodyweight, then back: null clears assisted too.
    url = f"/api/exercises/{weighted['id']}"
    res = client.patch(url, json={"body_weight_pct": 90}, headers=headers)
    assert res.status_code == 200 and res.json()["body_weight_pct"] == 90
    res = client.patch(url, json={"assisted": True}, headers=headers)
    assert res.json()["assisted"] is True
    res = client.patch(url, json={"body_weight_pct": None}, headers=headers)
    assert res.status_code == 200
    assert res.json()["body_weight_pct"] is None and res.json()["assisted"] is False
    listed = {e["id"]: e for e in client.get("/api/exercises", headers=headers).json()}
    assert listed[weighted["id"]]["body_weight_pct"] is None


def test_body_weight_rules(client, signed_in):
    headers = signed_in()
    base = {"name": "Thing", "equipment": "Other", "muscle_group": "Back"}

    def post(**extra):
        return client.post("/api/exercises", json=base | extra, headers=headers)

    assert post(body_weight_pct=0).status_code == 422
    assert post(body_weight_pct=101).status_code == 422
    assert post(assisted=True).status_code == 422  # assisted needs a share
    assert post(muscle_group="Cardio", body_weight_pct=50).status_code == 422

    ex = post().json()
    url = f"/api/exercises/{ex['id']}"
    assert client.patch(url, json={"assisted": True}, headers=headers).status_code == 422
    assert client.patch(url, json={"assisted": None}, headers=headers).status_code == 422
    assert (
        client.patch(url, json={"body_weight_pct": None, "assisted": True}, headers=headers)
    ).status_code == 422
    client.patch(url, json={"body_weight_pct": 50}, headers=headers)
    # Turning a bodyweight exercise into cardio would leave it a load it can't use.
    assert client.patch(url, json={"muscle_group": "Cardio"}, headers=headers).status_code == 422
    res = client.patch(
        url, json={"muscle_group": "Cardio", "body_weight_pct": None}, headers=headers
    )
    assert res.status_code == 200
