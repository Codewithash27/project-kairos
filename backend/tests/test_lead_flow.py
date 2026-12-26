"""New leads: whose turn it is, leave, messages, late calls, the website form and the import preview."""

import json
import time
from datetime import UTC, date, datetime, timedelta

import pytest
from app.core.config import get_settings
from app.core.database import SessionLocal
from app.lead_fields.models import LeadField
from app.leads.late_calls import call_deadline
from app.leads.models import Lead
from app.leads.outcome import IST
from app.notifications.models import Notification
from app.public_forms import service as form_service
from app.users.models import User
from sqlalchemy import func, select, update

from tests.test_backend_fixes import World, second_project
from tests.test_kpis import _add_company, _add_member


def _run(statement):
    db = SessionLocal()
    try:
        rows = db.execute(statement)
        found = rows.all() if statement.is_select else None
        db.commit()
        return found
    finally:
        db.close()


def _owner_of(lead_id: str):
    return _run(select(Lead.owner_id).where(Lead.id == lead_id))[0][0]


def _owner_named(name: str):
    return _run(select(Lead.owner_id).where(Lead.full_name == name))[0][0]


async def _leave(world: World, rep: int, until: date | None) -> dict:
    body = {"away_until": None if until is None else until.isoformat()}
    return await world.ok("PUT", f"/team/salespeople/{world.reps[rep]}/leave", json=body)


async def _texts(world: World) -> list[str]:
    return [item["text"] for item in (await world.ok("GET", "/notifications"))["items"]]


def _today() -> date:
    return datetime.now(IST).date()


# ---------------------------------------------------------------- whose turn


async def test_hand_entered_leads_go_in_turn_and_skip_leave(client):
    world = World(client, reps=3)
    await world.as_owner()
    await _leave(world, 1, _today())
    owners = [_owner_of((await world.lead(f"98765000{n:02}", f"P {n}", share_in_turn=True))["id"]) for n in range(1, 5)]
    assert set(owners) == {world.reps[0], world.reps[2]}
    assert owners[0] != owners[1] and owners[:2] == owners[2:]
    # Back at work: the longest wait comes first.
    await _leave(world, 1, None)
    assert _owner_of((await world.lead("9876500009", "P 9", share_in_turn=True))["id"]) == world.reps[1]


async def test_leave_ends_by_itself_and_cannot_be_in_the_past(client):
    world = World(client)
    await world.as_owner()
    body = {"away_until": (_today() - timedelta(days=1)).isoformat()}
    assert (await world.send("PUT", f"/team/salespeople/{world.reps[0]}/leave", json=body)).status_code == 422
    _run(update(User).where(User.id == world.reps[0]).values(away_until=_today() - timedelta(days=1)))
    board = await world.ok("GET", "/team")
    assert [person["away_until"] for person in board["people"]] == [None]
    assert _owner_of((await world.lead("9876500001", share_in_turn=True))["id"]) == world.reps[0]


async def test_only_the_owner_sets_leave_and_only_for_own_people(client):
    world = World(client)
    stranger = _add_member("flow-other@example.com", "SALESPERSON", _add_company("Other Co"))
    body = {"away_until": _today().isoformat()}
    await world.as_owner()
    assert (await world.send("PUT", f"/team/salespeople/{stranger}/leave", json=body)).status_code == 422
    await world.as_rep()
    for method, path, data in (
        ("PUT", f"/team/salespeople/{world.reps[0]}/leave", body),
        ("PUT", "/team/late-calls", {"hours": 2}),
        ("POST", "/team/share-waiting", {}),
        ("GET", f"/projects/{world.project}/form", None),
    ):
        assert (await world.send(method, path, json=data)).status_code == 403, path
    shared = {"full_name": "A B", "mobile": "9876500001", "project_id": str(world.project), "share_in_turn": True}
    assert (await world.send("POST", "/leads", json=shared)).status_code == 403


async def test_leads_wait_when_everybody_is_away(client):
    world = World(client, reps=2)
    await world.as_owner()
    for rep in (0, 1):
        await _leave(world, rep, _today() + timedelta(days=2))
    lead = await world.lead("9876500001", "Waits", share_in_turn=True)
    assert _owner_of(lead["id"]) == world.owner
    assert (await world.ok("GET", "/leads/status-counts"))["waiting"] == 1
    assert [item["full_name"] for item in (await world.ok("GET", "/leads?waiting=true"))["items"]] == ["Waits"]
    assert await world.ok("POST", "/team/share-waiting", json={}) == {"shared": 0, "left": 1}

    await _leave(world, 1, None)
    assert await world.ok("POST", "/team/share-waiting", json={}) == {"shared": 1, "left": 0}
    assert _owner_of(lead["id"]) == world.reps[1]
    assert (await world.ok("GET", "/leads/status-counts"))["waiting"] == 0
    await world.as_rep(1)
    assert await _texts(world) == [f"Waits ({lead['lead_number']}) is yours now."]


async def test_sharing_waiting_leads_stays_inside_own_projects(client):
    world = World(client)
    other_owner = _add_member("flow-owner2@example.com", "BUSINESS_OWNER", world.company)
    hidden = second_project(world.company, [other_owner, world.reps[0]])
    await world.as_owner()
    lead = await world.lead("9876500001")
    _run(update(Lead).where(Lead.id == lead["id"]).values(project_id=hidden, owner_id=other_owner))
    assert await world.ok("POST", "/team/share-waiting", json={}) == {"shared": 0, "left": 0}
    assert _owner_of(lead["id"]) == other_owner


async def test_team_change_gives_nothing_to_people_on_leave(client):
    world = World(client, reps=3)
    await world.as_owner()
    lead = await world.lead("9876500001", owner_id=str(world.reps[0]))
    await _leave(world, 1, _today())
    body = {"project_id": str(world.project), "user_id": str(world.reps[0]), "assigned": False}
    await world.ok("PATCH", "/team/assignments", json=body)
    assert _owner_of(lead["id"]) == world.reps[2]


# ---------------------------------------------------------------- messages


async def test_messages_for_new_moved_and_repeat_leads(client):
    world = World(client, reps=2)
    await world.as_owner()
    lead = await world.lead("9876500001", "Asha Rao", owner_id=str(world.reps[0]))
    await world.lead("9876500002", "Mine")
    assert await _texts(world) == []
    await world.ok("PATCH", f"/leads/{lead['id']}", json={"owner_id": str(world.reps[1])})
    later = (_today() + timedelta(days=0)).strftime("%d/%m/%Y")
    _run(update(Lead).where(Lead.id == lead["id"]).values(enquiry_date=_today() - timedelta(days=3)))
    rows = [["Name", "Mobile", "Enquiry Date"], ["Asha Rao", "9876500001", later], ["N 1", "9876500003", ""]]
    rows.append(["N 2", "9876500004", ""])
    assert (await world.upload(rows, [world.reps[1]])).status_code == 200

    number = lead["lead_number"]
    await world.as_rep(0)
    first = await world.ok("GET", "/notifications")
    assert [item["text"] for item in first["items"]] == [f"New lead: Asha Rao ({number}) on Fix Project."] or first[
        "items"
    ][0]["text"].startswith(f"New lead: Asha Rao ({number}) on ")
    assert first["unread"] == 1 and first["items"][0]["lead_id"] == lead["id"]
    assert (await world.ok("POST", "/notifications/read"))["unread"] == 0

    await world.as_rep(1)
    texts = await _texts(world)
    assert f"Asha Rao ({number}) is yours now." in texts
    assert f"Asha Rao ({number}) asked again." in texts
    assert [text for text in texts if text.startswith("2 new leads on ")] and len(texts) == 3


# ---------------------------------------------------------------- late calls


@pytest.mark.parametrize(
    ("given", "hours", "expected"),
    [
        ("2026-12-21T10:00", 4, "2026-12-21T14:00"),
        ("2026-12-21T17:00", 4, "2026-12-22T11:00"),
        ("2026-12-21T23:30", 4, "2026-12-22T13:00"),
        ("2026-12-21T03:00", 1, "2026-12-21T10:00"),
        ("2026-12-21T09:00", 25, "2026-12-23T14:00"),
    ],
)
def test_only_working_hours_count(given, hours, expected):
    start = datetime.fromisoformat(given).replace(tzinfo=IST)
    assert call_deadline(start.astimezone(UTC), hours) == datetime.fromisoformat(expected).replace(tzinfo=IST)


def _age(lead_id: str, **more) -> None:
    long_ago = datetime.now(UTC) - timedelta(days=3)
    _run(update(Lead).where(Lead.id == lead_id).values(owner_since=long_ago, next_followup_at=long_ago, **more))


async def test_owner_hears_once_about_a_lead_nobody_called(client):
    world = World(client)
    await world.as_owner()
    rep = str(world.reps[0])
    late = await world.lead("9876500001", "Late", owner_id=rep)
    called = await world.lead("9876500002", "Called", owner_id=rep)
    lost = await world.lead("9876500003", "Lost", owner_id=rep)
    planned = await world.lead("9876500004", "Planned", owner_id=rep)
    await world.lead("9876500005", "Fresh", owner_id=rep)
    await world.ok("POST", f"/leads/{called['id']}/calls", json={"outcome": "no_answer"})
    for lead in (late, called, planned):
        _age(lead["id"])
    _age(lost["id"], status="lost")
    _run(update(Lead).where(Lead.id == planned["id"]).values(next_followup_at=datetime.now(UTC) + timedelta(days=2)))

    await world.ok("PUT", "/team/late-calls", json={"hours": None})
    assert await _texts(world) == []
    board = await world.ok("PUT", "/team/late-calls", json={"hours": 2})
    assert board["late_call_hours"] == 2
    told = [f"Not called yet: Late ({late['lead_number']}), with fix-rep0."]
    assert await _texts(world) == told
    assert await _texts(world) == told
    assert (await world.send("PUT", "/team/late-calls", json={"hours": 0})).status_code == 422

    await world.as_rep()
    assert all("Not called" not in text for text in await _texts(world))


# ---------------------------------------------------------------- website form


async def _form(world: World) -> str:
    return (await world.ok("PUT", f"/projects/{world.project}/form", json={"is_on": True}))["key"]


async def _enquire(world: World, key: str, *, age: int = 60, **fields):
    issued = str(int(time.time()) - age)
    body = {
        "full_name": "Web Visitor",
        "mobile": "9876511111",
        "token": f"{issued}.{form_service._sign(key, issued)}",
        **fields,
    }
    world.client.cookies.clear()
    return await world.client.post(f"/api/v1/public/forms/{key}", json=body)


def _lead_total() -> int:
    return _run(select(func.count()).select_from(Lead))[0][0]


async def test_website_form_makes_a_lead_for_the_next_person(client):
    world = World(client, reps=2)
    await world.as_owner()
    await world.ok(
        "POST",
        "/lead-fields",
        json={"project_id": str(world.project), "label": "Budget", "field_type": "text", "is_required": True},
    )
    await _leave(world, 0, _today())
    key = await _form(world)
    world.client.cookies.clear()
    opened = (await world.client.get(f"/api/v1/public/forms/{key}")).json()["data"]
    assert opened["company_name"] == "Fix Co" and opened["token"]
    sent = await _enquire(world, key, requirement="2 BHK", email="VISITOR@example.com ")
    assert sent.status_code == 200, sent.text
    lead = _run(select(Lead.id, Lead.owner_id, Lead.lead_source, Lead.email, Lead.requirement))[0]
    assert lead[1:] == (world.reps[1], "Website", "visitor@example.com", "2 BHK")

    await world.as_rep(1)
    assert (await _texts(world))[0].startswith("New lead from the website: Web Visitor")
    assert "Lead came in through the website form" in await world.history(str(lead[0]))


async def test_website_repeat_is_noted_and_the_answer_is_the_same(client):
    world = World(client)
    await world.as_owner()
    key = await _form(world)
    first = await _enquire(world, key, requirement="2 BHK")
    again = await _enquire(world, key, requirement="2 BHK")
    other = await _enquire(world, key, requirement="Now a shop")
    assert first.json()["message"] == again.json()["message"] == other.json()["message"]
    assert _lead_total() == 1
    await world.as_rep()
    assert sum("asked again" in text for text in await _texts(world)) == 1


async def test_website_lead_waits_when_nobody_is_there(client):
    world = World(client)
    await world.as_owner()
    await _leave(world, 0, _today())
    await _enquire(world, await _form(world))
    await world.as_owner()
    assert _owner_named("Web Visitor") == world.owner
    texts = await _texts(world)
    assert len(texts) == 1 and "is waiting" in texts[0]
    assert (await world.ok("GET", "/leads/status-counts"))["waiting"] == 1


async def test_website_form_stops_spam(client, monkeypatch):
    world = World(client)
    await world.as_owner()
    key = await _form(world)
    assert (await _enquire(world, key, website="http://spam.example")).status_code == 200
    assert (await _enquire(world, key, age=0)).status_code == 200
    assert (await _enquire(world, key, age=60 * 60 * 25)).status_code == 400
    assert (await _enquire(world, key, token="1.abc")).status_code == 400
    assert (await _enquire(world, key, token="²." + "é" * 8)).status_code == 400
    assert (await _enquire(world, key, full_name="Win www.spam.example")).status_code == 422
    assert (await _enquire(world, key, mobile="123")).status_code == 422
    assert _lead_total() == 0
    monkeypatch.setattr(get_settings(), "rate_limit_enabled", True)
    answers = [(await _enquire(world, key, website="x")).status_code for _ in range(11)]
    assert answers == [200] * 10 + [429]


async def test_website_form_off_and_new_link(client):
    world = World(client)
    await world.as_owner()
    path = f"/projects/{world.project}/form"
    assert await world.ok("GET", path) == {"is_on": False, "key": None}
    old = await _form(world)
    new = (await world.ok("PUT", path, json={"is_on": True, "new_link": True}))["key"]
    assert new != old
    assert (await _enquire(world, old)).status_code == 404
    await world.as_owner()
    assert (await world.ok("PUT", path, json={"is_on": False}))["key"] == new
    assert (await _enquire(world, new)).status_code == 404
    assert (await client.get(f"/api/v1/public/forms/{new}")).status_code == 404

    _add_member("flow-boss@example.com", "BUSINESS_OWNER", _add_company("Other Co"))
    from tests.helpers import login

    await login(client, email="flow-boss@example.com")
    assert (await world.send("GET", path)).status_code == 404


# ---------------------------------------------------------------- preview


async def _file(world: World, path: str, text: str, **data) -> dict:
    form = {"project_id": str(world.project), **data}
    return await world.ok("POST", path, data=form, files={"file": ("leads.csv", text.encode())})


async def test_preview_says_what_the_import_then_does(client):
    world = World(client, reps=2)
    await world.as_owner()
    known = await world.lead("9876500009", "Known")
    text = (
        "Name,Mobile,Budget Range,Amount\n"
        "One,9876500001,40 lakh,2500\nTwo,9876500002,50 lakh,\nThree,9876500003,,\n"
        "One again,9876500001,,\nKnown,9876500009,,\nNo Phone,,,\n"
    )
    columns = json.dumps(
        [
            {"index": 2, "action": "new", "label": "Budget Range", "field_type": "text"},
            {"index": 3, "action": "use", "target": "expected_value"},
        ]
    )
    before = _run(select(func.count()).select_from(Notification))
    seen = await _file(world, "/leads/import/preview", text, columns=columns, share_in_turn="true")
    assert (seen["created"], seen["skipped"], seen["repeated"]) == (3, 3, 0)
    assert [(column["label"], column["is_new"]) for column in seen["columns"]] == [
        ("Name", False),
        ("Mobile", False),
        ("Budget Range", True),
        ("Expected value", False),
    ]
    assert [(row["row"], row["result"], row["note"]) for row in seen["rows"]] == [
        (2, "new", ""),
        (3, "new", ""),
        (4, "new", ""),
        (5, "left_out", "Same number as row 2."),
        (6, "left_out", f"Already saved as {known['lead_number']}, with fix-owner."),
        (7, "left_out", "Name and phone are required."),
    ]
    assert seen["rows"][0]["cells"] == ["One", "9876500001", "40 lakh", "2500"]
    assert seen["rows"][5]["cells"] == ["No Phone", "", "", ""]
    # Nothing stayed behind.
    assert _lead_total() == 1
    assert _run(select(func.count()).select_from(LeadField))[0][0] == 0
    assert _run(select(func.count()).select_from(Notification)) == before

    done = await _file(world, "/leads/import", text, columns=columns, share_in_turn="true")
    assert (done["created"], done["skipped"]) == (3, 3)
    assert [(error["row"], error["message"]) for error in done["errors"]] == [
        (row["row"], row["note"]) for row in seen["rows"] if row["result"] == "left_out"
    ]
    names = {world.reps[0]: "fix-rep0", world.reps[1]: "fix-rep1"}
    new = [row for row in seen["rows"] if row["result"] == "new"]
    assert [row["owner_name"] for row in new] == [names[_owner_named(row["cells"][0])] for row in new]


async def test_preview_needs_the_same_rights(client):
    world = World(client)
    await world.as_rep()
    form = {"project_id": str(world.project), "share_in_turn": "true"}
    for path in ("/leads/import/preview", "/leads/import"):
        file = {"file": ("leads.csv", b"Name,Mobile\nA B,9876500001\n")}
        assert (await world.send("POST", path, data=form, files=file)).status_code == 403
    assert _lead_total() == 0


async def test_preview_shows_what_would_be_saved_and_who_asked_again(client):
    world = World(client)
    await world.as_owner()
    lead = await world.lead("9876500009", "Known", enquiry_date=(_today() - timedelta(days=5)).isoformat())
    text = f"Mobile,Name,Enquiry Date,Priority\n9876500001,One,not a date,hot\n9876500009,Known,{_today():%d/%m/%Y},\n"
    seen = await _file(world, "/leads/import/preview", text)
    assert [column["label"] for column in seen["columns"]] == ["Name", "Mobile", "Enquiry date", "Priority"]
    first, second = seen["rows"]
    # A date nobody can read would not be saved, so it is not shown as if it were.
    assert first["cells"][:2] == ["One", "9876500001"] and first["cells"][2] != "not a date"
    assert first["cells"][3] == "Hot"
    assert (second["result"], second["note"]) == ("repeat", f"Already {lead['lead_number']}. Asked again.")
    assert (seen["created"], seen["skipped"], seen["repeated"]) == (1, 0, 1)
