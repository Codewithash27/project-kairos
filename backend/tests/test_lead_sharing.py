"""How leads come in from files and how they are shared between salespeople."""

import json
from collections import Counter
from datetime import date, timedelta

from app.core.database import SessionLocal
from app.leads.models import Lead
from sqlalchemy import select

from tests.test_backend_fixes import World

HEAD = ["Name", "Mobile", "Enquiry Date", "Source", "Requirement"]


def _day(days_ago: int) -> str:
    return (date.today() - timedelta(days=days_ago)).strftime("%d/%m/%Y")


def _people(count: int, start: int = 0) -> list[list[object]]:
    return [[f"Person {n}", str(9876500000 + n)] for n in range(start, start + count)]


def _held(world: World) -> list[int]:
    """How many live leads every salesperson has."""
    db = SessionLocal()
    try:
        held = Counter(db.scalars(select(Lead.owner_id).where(Lead.is_deleted.is_(False))).all())
    finally:
        db.close()
    return [held[rep] for rep in world.reps]


async def _send_file(world: World, name: str, raw: bytes, **data):
    form = {"project_id": str(world.project), **data}
    return await world.send("POST", "/leads/import", data=form, files={"file": (name, raw)})


async def _csv(world: World, text: str, encoding: str = "utf-8", **data) -> dict:
    response = await _send_file(world, "leads.csv", text.encode(encoding), **data)
    assert response.status_code < 300, response.text
    return response.json()["data"]


async def _assign(world: World, rep: int, assigned: bool) -> None:
    body = {"project_id": str(world.project), "user_id": str(world.reps[rep]), "assigned": assigned}
    await world.ok("PATCH", "/team/assignments", json=body)


# ---------------------------------------------------------------- columns


async def test_import_asks_before_it_leaves_a_column_out(client):
    world = World(client)
    await world.as_owner()
    rows = [["Name", "Mobile", "Budget Range", "Empty Column", "Sr No"], ["Meera", "9876500001", "40 lakh", "", 1]]
    asked = await world.upload(rows)
    assert asked.status_code == 409, asked.text
    error = asked.json()["error"]
    assert error["code"] == "UNKNOWN_COLUMNS"
    assert [item["message"] for item in error["details"]] == ["Budget Range"]
    assert (await world.ok("GET", "/leads"))["total"] == 0

    text = "Name,Mobile,Budget Range\nMeera,9876500001,40 lakh\n"
    skip = json.dumps([{"index": 2, "action": "skip"}])
    result = await _csv(world, text, columns=skip)
    assert (result["created"], result["ignored_columns"]) == (1, ["Budget Range"])


async def test_import_says_which_column_is_missing(client):
    world = World(client)
    await world.as_owner()
    response = await world.upload([["Name", "City"], ["Meera", "Pune"]])
    assert response.status_code == 422
    detail = response.json()["error"]["details"][0]
    assert detail["code"] == "MISSING_COLUMN" and "Mobile" in detail["message"]


# ---------------------------------------------------------------- CSV


async def test_import_reads_csv_from_excel_and_ad_tools(client):
    world = World(client)
    await world.as_owner()
    assert (await _csv(world, "\ufeffName,Mobile\nआशा,9876500001\n"))["created"] == 1
    assert (await _csv(world, 'Name;Mobile;Requirement\n"Rao; Son";9876500002;Café\n', "cp1252"))["created"] == 1
    ads = "id\tcreated_time\tfull_name\tphone_number\nl:77\t2026-12-01T20:30:00+0000\tNikhil Jain\tp:+919876500003\n"
    assert (await _csv(world, ads, "utf-16"))["created"] == 1

    db = SessionLocal()
    try:
        leads = {lead.mobile[-1]: lead for lead in db.scalars(select(Lead)).all()}
    finally:
        db.close()
    assert [leads[key].full_name for key in "123"] == ["आशा", "Rao; Son", "Nikhil Jain"]
    assert leads["2"].requirement == "Café"
    assert leads["3"].enquiry_date == date(2026, 12, 2)  # 2 AM in India


async def test_csv_with_a_shortened_number_is_not_saved_wrong(client):
    world = World(client)
    await world.as_owner()
    result = await _csv(world, "Name,Mobile\nMeera,9.8765E+09\n")
    assert (result["created"], result["skipped"]) == (0, 1)
    assert "Format the column as Text" in result["errors"][0]["message"]


async def test_other_and_broken_files_get_a_clear_answer(client):
    world = World(client)
    await world.as_owner()
    for name, raw in (("leads.pdf", b"x"), ("leads.xlsx", b"not a workbook"), ("leads.csv", b""), ("a.csv", b"a\x00b")):
        response = await _send_file(world, name, raw)
        assert response.status_code == 422, (name, response.text)
        assert response.json()["error"]["details"][0]["field"] == "file"


# ---------------------------------------------------------------- the customer asks again


async def test_repeat_enquiry_is_written_on_the_old_lead(client):
    world = World(client, reps=2)
    await world.as_rep(1)
    later = (date.today() + timedelta(days=9)).isoformat() + "T10:00:00+05:30"
    old = (date.today() - timedelta(days=30)).isoformat()
    lead = await world.lead("9876500001", enquiry_date=old, next_followup_at=later)
    await world.as_owner()
    rows = [HEAD, ["Meera J", "+91 98765 00001", _day(1), "Website", "Two rooms"]]
    result = (await world.upload(rows)).json()["data"]
    assert (result["created"], result["skipped"], result["errors"]) == (0, 0, [])
    assert result["repeat_enquiries"] == [
        {"row": 2, "lead_number": lead["lead_number"], "owner_name": "fix-rep1", "is_closed": False}
    ]
    history = await world.history(lead["id"])
    assert "Enquired again" in history[0] and "Website" in history[0] and "Two rooms" in history[0]
    now = await world.ok("GET", f"/leads/{lead['id']}")
    assert now["next_followup_at"] < later
    assert now["owner_id"] == str(world.reps[1])

    # The same file once more: nothing new happened.
    again = (await world.upload(rows)).json()["data"]
    assert (again["skipped"], again["repeat_enquiries"]) == (1, [])
    assert lead["lead_number"] in again["errors"][0]["message"] and "fix-rep1" in again["errors"][0]["message"]
    assert await world.history(lead["id"]) == history


async def test_repeat_enquiry_leaves_a_closed_lead_closed(client):
    world = World(client)
    await world.as_rep()
    lead = await world.lead("9876500001", enquiry_date=(date.today() - timedelta(days=30)).isoformat())
    await world.ok("PATCH", f"/leads/{lead['id']}", json={"status": "won"})
    await world.as_owner()
    result = (await world.upload([HEAD, ["Meera", "9876500001", _day(0), "", ""]])).json()["data"]
    assert result["repeat_enquiries"][0]["is_closed"] is True
    now = await world.ok("GET", f"/leads/{lead['id']}")
    assert (now["status"], now["next_followup_at"]) == ("won", None)


async def test_many_known_numbers_do_not_stop_the_import(client):
    world = World(client)
    await world.as_owner()
    text = "Name,Mobile\n" + "Same,9876500001\n" * 320 + "New One,9876500002\n"
    result = await _csv(world, text)
    assert (result["created"], result["skipped"]) == (2, 319)


async def test_import_stops_after_five_hundred_rows(client):
    world = World(client)
    await world.as_owner()
    result = await _csv(world, "Name,Mobile\n" + "Same,9876500001\n" * 500 + "Too Late,9876500002\n")
    assert (result["created"], result["skipped"]) == (1, 499)
    exact = await _csv(world, "Name,Mobile\n" + "Same,9876500001\n" * 500)
    assert exact["skipped"] == 500


# ---------------------------------------------------------------- turns


async def test_next_import_goes_on_with_the_next_person(client):
    world = World(client, reps=3)
    await world.as_owner()
    for number in range(4):
        await world.upload([["Name", "Mobile"], *_people(1, number)], owners=world.reps)
    assert sorted(_held(world)) == [1, 1, 2]
    await world.upload([["Name", "Mobile"], *_people(5, 10)], owners=world.reps)
    assert _held(world) == [3, 3, 3]


async def test_own_leads_do_not_cost_a_turn(client):
    world = World(client, reps=2)
    await world.as_owner()
    await world.upload([["Name", "Mobile"], *_people(1)], owners=world.reps)
    await world.as_rep(1)
    await world.lead("9876500050")
    await world.as_owner()
    await world.upload([["Name", "Mobile"], *_people(1, 1)], owners=world.reps)
    assert _held(world) == [1, 2]


# ---------------------------------------------------------------- team changes


async def test_waiting_leads_are_shared_with_everyone_on_the_project(client):
    world = World(client, reps=3)
    await world.as_owner()
    await _assign(world, 2, False)
    await world.upload([["Name", "Mobile"], *_people(6)])  # with the owner, nobody has them yet
    await _assign(world, 2, True)
    assert _held(world) == [2, 2, 2]


async def test_leads_of_a_removed_person_are_shared(client):
    world = World(client, reps=3)
    await world.as_owner()
    await world.upload([["Name", "Mobile"], *_people(6)], owners=[world.reps[0]])
    await _assign(world, 0, False)
    assert _held(world) == [0, 3, 3]
    await _assign(world, 1, False)
    await _assign(world, 2, False)
    assert _held(world) == [0, 0, 6]  # the last one keeps them until somebody joins
    await _assign(world, 0, True)
    assert _held(world) == [6, 0, 0]


async def test_move_some_leads_to_several_people(client):
    world = World(client, reps=3)
    await world.as_rep(0)
    called = await world.lead("9876500001", name="Called")
    await world.ok("POST", f"/leads/{called['id']}/calls", json={"outcome": "connected", "summary": "Hi"})
    won = await world.lead("9876500002", name="Won")
    await world.ok("PATCH", f"/leads/{won['id']}", json={"status": "won"})
    for number in range(4):
        await world.lead(f"987650001{number}", name=f"Fresh {number}")
    await world.as_owner()
    move = {
        "project_id": str(world.project),
        "from_user_id": str(world.reps[0]),
        "to_user_ids": [str(world.reps[1]), str(world.reps[2])],
        "which": "open",
    }
    assert (await world.ok("POST", "/team/move-leads", json={**move, "limit": 4}))["moved"] == 4
    assert _held(world) == [2, 2, 2]
    left = {item["full_name"] for item in (await world.ok("GET", f"/leads?owner_id={world.reps[0]}"))["items"]}
    assert left == {"Called", "Won"}  # the ones nobody has called go first
    assert (await world.ok("POST", "/team/move-leads", json=move))["moved"] == 1
    assert _held(world)[0] == 1
    assert (await world.ok("POST", "/team/move-leads", json={**move, "which": "all"}))["moved"] == 1
    assert _held(world) == [0, 3, 3]

    for wrong in ({"to_user_ids": []}, {"to_user_ids": [str(world.reps[0])]}, {"limit": 0}):
        assert (await world.send("POST", "/team/move-leads", json={**move, **wrong})).status_code == 422


async def test_row_errors_are_plain_words(client):
    world = World(client)
    await world.as_owner()
    result = await _csv(world, "Name,Mobile\nMeera,12\n")
    assert result["errors"][0]["message"].startswith("Mobile number must be")
