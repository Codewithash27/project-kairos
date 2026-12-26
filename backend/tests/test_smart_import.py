"""The import suggests what to do with columns it does not know."""

import json
from datetime import datetime

from app.core.database import SessionLocal
from app.lead_fields import service as field_service
from app.lead_fields.models import LeadField
from app.leads import import_service
from app.leads.import_files import shown_cell
from app.leads.models import Lead
from sqlalchemy import select

from tests.helpers import login
from tests.test_backend_fixes import World
from tests.test_kpis import _add_company, _add_member


async def _post(world: World, path: str, text: str, choices: list[dict] | None = None):
    data = {"project_id": str(world.project)}
    if choices is not None:
        data["columns"] = json.dumps(choices)
    return await world.send("POST", path, data=data, files={"file": ("leads.csv", text.encode())})


async def _check(world: World, text: str) -> dict:
    response = await _post(world, "/leads/import/check", text)
    assert response.status_code == 200, response.text
    return response.json()["data"]


async def _import(world: World, text: str, choices: list[dict]) -> dict:
    response = await _post(world, "/leads/import", text, choices)
    assert response.status_code == 200, response.text
    return response.json()["data"]


def _accept(check: dict) -> list[dict]:
    return [{"index": column["index"], **column["suggestion"]} for column in check["columns"]]


def _suggested(check: dict) -> dict[str, tuple]:
    found = {}
    for column in check["columns"]:
        tip = column["suggestion"]
        found[column["name"]] = (tip["action"], tip["field_type"] if tip["action"] == "new" else tip["target"])
    return found


def _saved() -> tuple[dict[str, Lead], dict[str, LeadField]]:
    db = SessionLocal()
    try:
        return (
            {lead.full_name: lead for lead in db.scalars(select(Lead)).all()},
            {field.label: field for field in db.scalars(select(LeadField)).all()},
        )
    finally:
        db.close()


async def test_new_fields_are_suggested_and_filled(client):
    world = World(client)
    await world.as_owner()
    head = "Name,Mobile,Budget Range,Visit On,Family Size,Pin,Loan,Unit"
    units = ["2 BHK", "3 BHK", "3 bhk"]
    lines = [
        f"Person {n},98765000{n:02},{n} lakh,{n + 1:02}/12/2026,{n},00{n},{'Yes' if n % 2 else 'No'},{units[n % 3]}"
        for n in range(12)
    ]
    text = "\n".join([head, *lines])
    check = await _check(world, text)
    assert (check["rows"], check["matched"], check["can_add_fields"]) == (12, ["Name", "Mobile"], True)
    assert _suggested(check) == {
        "Budget Range": ("new", "text"),
        "Visit On": ("new", "date"),
        "Family Size": ("new", "number"),
        "Pin": ("new", "text"),
        "Loan": ("new", "check"),
        "Unit": ("new", "select"),
    }
    assert _saved() == ({}, {})  # looking saves nothing

    result = await _import(world, text, _accept(check))
    assert (result["created"], result["errors"], result["ignored_columns"]) == (12, [], [])
    leads, fields = _saved()
    values = leads["Person 5"].extra_values
    assert {label: values[field.key] for label, field in fields.items()} == {
        "Budget Range": "5 lakh",
        "Visit On": "2026-12-06",
        "Family Size": 5,
        "Pin": "005",
        "Loan": True,
        "Unit": "3 BHK",
    }
    assert (await _check(world, text))["columns"] == []  # next time everything is known


async def test_other_names_and_spelling_mistakes_are_matched(client):
    world = World(client)
    await world.as_owner()
    text = (
        "Monthly lead report,,,,,,\n"
        "Customer Name,WhatsApp No,Phone No,Requirment,E mail,Date,Comments\n"
        "Meera Joshi,9876500001,9876500002,Two rooms,meera@example.com,24/12/2026,Call after 6\n"
    )
    check = await _check(world, text)
    assert _suggested(check) == {
        "Customer Name": ("use", "full_name"),
        "WhatsApp No": ("use", "alternate_mobile"),
        "Requirment": ("use", "requirement"),
        "E mail": ("use", "email"),
        "Date": ("use", "enquiry_date"),
        "Comments": ("use", "notes"),
    }
    assert (await _import(world, text, _accept(check)))["created"] == 1
    lead = _saved()[0]["Meera Joshi"]
    assert (lead.mobile[-10:], lead.alternate_mobile, lead.email) == ("9876500002", "9876500001", "meera@example.com")
    assert (lead.requirement, str(lead.enquiry_date)) == ("Two rooms", "2026-12-24")
    assert "Comments: Call after 6" in lead.call_summary


async def test_second_phone_and_unnamed_columns_are_not_lost(client):
    world = World(client)
    await world.as_owner()
    text = "Name,Mobile,Phone,\nMeera,9876500001,9876500002,from Pune\n"
    check = await _check(world, text)
    assert _suggested(check) == {"Phone": ("use", "alternate_mobile"), "Column D": ("skip", None)}
    result = await _import(world, text, _accept(check))
    assert result["ignored_columns"] == ["Column D"]
    lead = _saved()[0]["Meera"]
    assert (lead.mobile[-10:], lead.alternate_mobile) == ("9876500001", "9876500002")


async def test_import_adds_no_fields_without_that_permission(client, monkeypatch):
    world = World(client)
    for module in (import_service, field_service):
        monkeypatch.setattr(module, "has_permission", lambda _user, key: key != "lead_fields.manage")
    await world.as_rep()
    text = "Name,Mobile,Budget Range\nMeera,9876500001,40 lakh\n"
    check = await _check(world, text)
    assert check["can_add_fields"] is False
    assert _suggested(check) == {"Budget Range": ("use", "notes")}
    sneaky = [{"index": 2, "action": "new", "label": "Budget Range", "field_type": "text"}]
    assert (await _post(world, "/leads/import", text, sneaky)).status_code == 403
    assert _saved() == ({}, {})
    await _import(world, text, _accept(check))
    assert "Budget Range: 40 lakh" in _saved()[0]["Meera"].call_summary


async def test_wrong_choices_save_nothing(client):
    world = World(client)
    await world.as_owner()
    text = "Name,Mobile,A One,B Two\nMeera,9876500001,x,y\n"

    def both(first: dict, second: dict) -> list[dict]:
        return [{"index": 2, **first}, {"index": 3, **second}]

    new = {"action": "new", "label": "Same", "field_type": "text"}
    city = {"action": "use", "target": "city"}
    for choices in (
        both(new, new),
        both(new, {**new, "label": "Mobile"}),
        both(city, city),
        both(city, {"action": "use", "target": "owner_id"}),
        both(city, {"action": "use"}),
        both(city, {**new, "label": "x"}),
    ):
        response = await _post(world, "/leads/import", text, choices)
        assert response.status_code == 422, (choices, response.text)
    assert (await _post(world, "/leads/import", text, [{"index": 2, "action": "skip"}])).status_code == 409
    no_mobile = await _post(world, "/leads/import", "Name,WhatsApp\nA B,9876500001\n", [{"index": 1, "action": "skip"}])
    assert no_mobile.json()["error"]["details"][0]["code"] == "MISSING_COLUMN"
    assert _saved() == ({}, {})


async def test_check_is_closed_to_other_businesses(client):
    world = World(client)
    _add_member("smart-stranger@example.com", "BUSINESS_OWNER", _add_company("Other Co"))
    await login(client, email="smart-stranger@example.com")
    assert (await _post(world, "/leads/import/check", "Name,Mobile\nA B,9876500001\n")).status_code == 422


async def test_one_wrong_number_does_not_hide_the_mobile_column(client):
    world = World(client)
    await world.as_owner()
    text = (
        "Client Name,WhatsApp,Cell,Looking For,Came From\n"
        "Meera,9876500011,9876500001,2 BHK,Instagram\nRavi,,9876500002,,Google\nWrong,,12345,,\n"
    )
    check = await _check(world, text)
    assert _suggested(check) == {
        "Client Name": ("use", "full_name"),
        "WhatsApp": ("use", "alternate_mobile"),
        "Cell": ("use", "mobile"),
        "Looking For": ("use", "requirement"),
        "Came From": ("use", "lead_source"),
    }
    result = await _import(world, text, _accept(check))
    assert (result["created"], [error["row"] for error in result["errors"]]) == (2, [4])


async def test_phone_no_is_known_without_asking(client):
    world = World(client)
    await world.as_owner()
    check = await _check(world, "Name,Phone No\nMeera,9876500001\nWrong,12\n")
    assert (check["matched"], check["columns"]) == (["Name", "Phone No"], [])


def test_excel_dates_are_shown_as_dates():
    assert shown_cell(datetime(2026, 12, 26)) == "26 Dec 2026"
    assert shown_cell(datetime(2026, 12, 26, 15, 30)) == "2026-12-26 15:30"
    assert (shown_cell("  40   lakh "), shown_cell(None), shown_cell(9833041201.0)) == ("40 lakh", "", "9833041201")
