"""The mistakes found in the December 2026 check. Each test failed before the fix."""

import io
import uuid
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from app.auth.models import RefreshToken
from app.core.config import get_settings
from app.core.database import SessionLocal
from app.leads.models import Lead, LeadCall
from app.main import app
from app.organization.models import Project, ProjectMember
from httpx import ASGITransport, AsyncClient
from openpyxl import Workbook
from sqlalchemy import func, select, update

from tests.helpers import VALID_PASSWORD, csrf_headers, login
from tests.test_kpis import _add_company, _add_member, _add_project

IST = ZoneInfo("Asia/Kolkata")
OWNER = "fix-owner@example.com"


class World:
    def __init__(self, client: AsyncClient, reps: int = 1) -> None:
        self.client = client
        self.company = _add_company("Fix Co")
        self.owner = _add_member(OWNER, "BUSINESS_OWNER", self.company)
        self.reps = [_add_member(f"fix-rep{n}@example.com", "SALESPERSON", self.company) for n in range(reps)]
        self.project = _add_project(self.company, [self.owner, *self.reps])

    async def as_owner(self) -> None:
        assert (await login(self.client, email=OWNER)).status_code == 200

    async def as_rep(self, number: int = 0) -> None:
        assert (await login(self.client, email=f"fix-rep{number}@example.com")).status_code == 200

    async def send(self, method: str, path: str, **kwargs):
        return await self.client.request(method, f"/api/v1{path}", headers=await csrf_headers(self.client), **kwargs)

    async def ok(self, method: str, path: str, **kwargs) -> dict:
        response = await self.send(method, path, **kwargs)
        assert response.status_code < 300, response.text
        return response.json()["data"]

    async def lead(self, mobile: str, name: str = "Meera Joshi", **extra) -> dict:
        body = {"full_name": name, "mobile": mobile, "project_id": str(self.project), **extra}
        return await self.ok("POST", "/leads", json=body)

    async def stage(self, label: str, project: uuid.UUID | None = None, **extra) -> dict:
        return await self.ok(
            "POST", "/pipeline-stages", json={"project_id": str(project or self.project), "label": label, **extra}
        )

    async def cards(self, query: str = "") -> dict[str, str]:
        return {card["key"]: card["value"] for card in (await self.ok("GET", f"/kpis{query}"))["cards"]}

    async def history(self, lead_id: str) -> list[str]:
        return [row["message"] for row in (await self.ok("GET", f"/leads/{lead_id}/activity"))["items"]]

    async def upload(self, rows: list[list[object]], owners: list[uuid.UUID] | None = None):
        book = Workbook()
        for row in rows:
            book.active.append(row)
        raw = io.BytesIO()
        book.save(raw)
        data: dict[str, object] = {"project_id": str(self.project)}
        if owners is not None:
            data["owner_ids"] = [str(owner) for owner in owners]
        return await self.send("POST", "/leads/import", data=data, files={"file": ("leads.xlsx", raw.getvalue())})


def second_project(company: uuid.UUID, members: list[uuid.UUID], code: str = "SECOND") -> uuid.UUID:
    db = SessionLocal()
    try:
        now = datetime.now(UTC)
        project = Project(
            company_id=company,
            name="Second",
            code=code,
            template="GENERIC",
            description="",
            status="active",
            created_at=now,
            updated_at=now,
        )
        db.add(project)
        db.flush()
        for member in members:
            db.add(ProjectMember(project_id=project.id, user_id=member, created_at=now))
        db.commit()
        return project.id
    finally:
        db.close()


def at(days: int, hour: int = 11) -> str:
    return (datetime.now(IST) + timedelta(days=days)).replace(hour=hour, minute=0, second=0, microsecond=0).isoformat()


# ---------------------------------------------------------------- numbers and duplicates


@pytest.mark.parametrize("typed", ["+91 98765 00001", "09876500001", "98765-00001", "919876500001"])
async def test_one_number_has_one_form_and_warns_about_a_duplicate(client, typed):
    world = World(client, reps=2)
    await world.as_rep(0)
    first = await world.lead("9876500001")
    again = await world.send(
        "POST", "/leads", json={"full_name": "Same Person", "mobile": typed, "project_id": str(world.project)}
    )
    assert again.status_code == 409, again.text
    error = again.json()["error"]
    assert error["code"] == "DUPLICATE_LEAD"
    assert first["lead_number"] in error["message"]
    assert {row["field"]: row["message"] for row in error["details"]}["lead_id"] == first["id"]

    # Another salesperson learns who has it, but not which record or whose name is on it.
    await world.as_rep(1)
    other = await world.send(
        "POST", "/leads", json={"full_name": "Same Person", "mobile": typed, "project_id": str(world.project)}
    )
    assert other.status_code == 409
    assert "fix-rep0" in other.json()["error"]["message"]
    assert "Meera" not in other.text
    assert [row["field"] for row in other.json()["error"]["details"]] == ["mobile"]

    allowed = await world.lead(typed, allow_duplicate=True)
    assert allowed["mobile"] == "9876500001"


async def test_editing_the_number_keeps_the_form_and_the_check(client):
    world = World(client)
    await world.as_rep()
    await world.lead("9876500001")
    lead = await world.lead("9876500002")
    clash = await world.send("PATCH", f"/leads/{lead['id']}", json={"mobile": "98765 00001"})
    assert clash.status_code == 409
    saved = await world.ok("PATCH", f"/leads/{lead['id']}", json={"mobile": "98765-000 03"})
    assert saved["mobile"] == "9876500003"
    # Saving the same number again on the same lead is not a duplicate.
    await world.ok("PATCH", f"/leads/{lead['id']}", json={"mobile": "+91 9876500003", "city": "Pune"})
    assert (await world.send("PATCH", f"/leads/{lead['id']}", json={"mobile": "12345"})).status_code == 422
    assert (await world.send("PATCH", f"/leads/{lead['id']}", json={"mobile": None})).status_code == 422
    assert (await world.send("PATCH", f"/leads/{lead['id']}", json={"allow_duplicate": True})).status_code == 422


async def test_search_finds_number_lead_number_and_company(client):
    world = World(client)
    await world.as_rep()
    lead = await world.lead("9876500001", company_name="Sunrise Solar")
    await world.lead("9876500002", name="Someone Else")
    for term in (lead["lead_number"], "sunrise", "+91 98765-00001", "65000 01".replace(" ", "")):
        found = await client.get("/api/v1/leads", params={"search": term})
        assert [item["id"] for item in found.json()["data"]["items"]] == [lead["id"]], term


# ---------------------------------------------------------------- calls and follow-ups


async def test_call_and_next_date_are_saved_together(client):
    world = World(client)
    await world.as_rep()
    lead = await world.lead("9876500001", next_followup_at=at(-8))
    due = at(1)
    await world.ok(
        "POST",
        f"/leads/{lead['id']}/calls",
        json={"outcome": "connected", "summary": "Wants a site visit", "next_followup_at": due, "plan_step": "Day 3"},
    )
    saved = await world.ok("GET", f"/leads/{lead['id']}")
    assert datetime.fromisoformat(saved["next_followup_at"]) == datetime.fromisoformat(due)
    assert saved["plan_step"] == "Day 3"

    # When one part is wrong, nothing is saved.
    bad = await world.send(
        "POST",
        f"/leads/{lead['id']}/calls",
        json={"outcome": "connected", "summary": "Lost call", "status": "no_such_stage"},
    )
    assert bad.status_code == 422
    calls = await world.ok("GET", f"/leads/{lead['id']}/calls")
    assert [call["summary"] for call in calls["items"]] == ["Wants a site visit"]

    # No answer keeps the last real note, and a call without a date keeps the date.
    await world.ok("POST", f"/leads/{lead['id']}/calls", json={"outcome": "no_answer", "summary": "No answer"})
    after = await world.ok("GET", f"/leads/{lead['id']}")
    assert after["call_summary"] == "Wants a site visit"
    assert after["next_followup_at"] == saved["next_followup_at"]


async def test_won_call_saves_the_order_amount_and_clears_the_reminder(client):
    world = World(client)
    await world.as_rep()
    lead = await world.lead("9876500001", next_followup_at=at(1), expected_value="50000")
    await world.ok(
        "POST",
        f"/leads/{lead['id']}/calls",
        json={"outcome": "connected", "summary": "Paid", "status": "won", "order_amount": "42000"},
    )
    saved = await world.ok("GET", f"/leads/{lead['id']}")
    assert (saved["status"], saved["order_amount"], saved["next_followup_at"]) == ("won", "42000.00", None)
    assert saved["won_by_id"] == str(world.reps[0])
    assert saved["won_at"] is not None


async def test_reminder_groups_order_and_counts(client):
    world = World(client)
    await world.as_rep()
    made = {}
    for number, (name, when) in enumerate(
        [("Upcoming", at(3)), ("Late", at(-2)), ("Today", at(0, 23)), ("Later Still", at(9)), ("No Date", None)]
    ):
        made[name] = (await world.lead(f"987650000{number}", name=name, next_followup_at=when))["id"]
    closed = await world.lead("9876500009", name="Closed", next_followup_at=at(-4))
    await world.ok("PATCH", f"/leads/{closed['id']}", json={"status": "lost", "next_followup_at": at(-4)})

    async def names(query: str) -> list[str]:
        return [item["full_name"] for item in (await world.ok("GET", f"/leads?{query}"))["items"]]

    assert await names("due=late") == ["Late"]
    assert await names("due=today") == ["Today"]
    assert await names("due=upcoming&sort=followup") == ["Upcoming", "Later Still"]
    assert await names("due=none") == ["No Date"]
    assert (await names("exclude_lost=true&sort=followup"))[:3] == ["Late", "Today", "Upcoming"]
    assert await world.ok("GET", "/leads/due-counts") == {"late": 1, "today": 1, "upcoming": 2}
    assert (await world.send("GET", "/leads?due=whenever")).status_code == 422


# ---------------------------------------------------------------- history, handover, projects


async def test_history_shows_every_change_and_the_handover(client):
    world = World(client, reps=2)
    await world.as_rep()
    lead = await world.lead("9876500001")
    await world.ok("PATCH", f"/leads/{lead['id']}", json={"status": "qualified", "priority": "high", "city": "Nashik"})
    top = (await world.history(lead["id"]))[0]
    assert "New → Qualified" in top and "Warm → Hot" in top and "Updated city" in top

    # Sending the same values again is not a change.
    before = await world.history(lead["id"])
    await world.ok("PATCH", f"/leads/{lead['id']}", json={"status": "qualified", "city": "Nashik"})
    assert await world.history(lead["id"]) == before

    await world.as_owner()
    await world.ok("PATCH", f"/leads/{lead['id']}", json={"owner_id": str(world.reps[1])})
    assert (await world.history(lead["id"]))[0] == "Handed over from fix-rep0 to fix-rep1"
    move = {"project_id": str(world.project), "from_user_id": str(world.reps[1]), "to_user_ids": [str(world.reps[0])]}
    await world.ok("POST", "/team/move-leads", json=move)
    assert (await world.history(lead["id"]))[0] == "Handed over from fix-rep1 to fix-rep0"


async def test_owner_gives_a_lead_to_someone_who_was_not_on_the_project(client):
    world = World(client)
    helper = _add_member("fix-helper@example.com", "SALESPERSON", world.company)
    await world.as_owner()
    lead = await world.lead("9876500001", owner_id=str(helper))
    assert lead["owner_id"] == str(helper)
    await login(client, email="fix-helper@example.com")
    assert (await world.ok("GET", "/leads"))["total"] == 1


async def test_changing_project_gives_a_stage_that_exists_there(client):
    world = World(client)
    other = second_project(world.company, [world.owner, world.reps[0]])
    await world.as_owner()
    survey = await world.stage("Site Survey")
    deal = await world.stage("Deal Signed", is_won=True)
    await world.as_rep()
    open_lead = await world.lead("9876500001", status=survey["key"])
    won_lead = await world.lead("9876500002", status=deal["key"])
    moved = await world.ok("PATCH", f"/leads/{open_lead['id']}", json={"project_id": str(other)})
    assert moved["status"] == "new"
    assert "Moved to project Second" in (await world.history(open_lead["id"]))[0]
    moved_won = await world.ok("PATCH", f"/leads/{won_lead['id']}", json={"project_id": str(other)})
    assert moved_won["status"] == "won"
    assert moved_won["won_at"] == won_lead["won_at"]

    # A moved lead keeps its number, and the old project must not hand it out again.
    created = await world.lead("9876500003")
    assert created["lead_number"] not in {open_lead["lead_number"], won_lead["lead_number"]}


async def test_owner_deletes_and_restores(client):
    world = World(client)
    await world.as_rep()
    lead = await world.lead("9876500001")
    assert (await world.send("GET", "/leads?deleted=true")).status_code == 403
    assert (await world.send("POST", f"/leads/{lead['id']}/restore")).status_code == 403
    await world.as_owner()
    await world.ok("DELETE", f"/leads/{lead['id']}")
    assert (await world.ok("GET", "/leads"))["total"] == 0
    assert [item["id"] for item in (await world.ok("GET", "/leads?deleted=true"))["items"]] == [lead["id"]]
    again = await world.lead("9876500001", name="Added Again")
    assert (await world.send("POST", f"/leads/{lead['id']}/restore")).status_code == 409
    await world.ok("DELETE", f"/leads/{again['id']}")
    restored = await world.ok("POST", f"/leads/{lead['id']}/restore")
    assert restored["is_deleted"] is False
    assert (await world.history(lead["id"]))[0] == "Lead restored"
    assert (await world.send("POST", f"/leads/{lead['id']}/restore")).status_code == 404

    _add_member("fix-stranger@example.com", "BUSINESS_OWNER", _add_company("Other Co"))
    await world.ok("DELETE", f"/leads/{lead['id']}")
    await login(client, email="fix-stranger@example.com")
    assert (await world.send("POST", f"/leads/{lead['id']}/restore")).status_code == 404


# ---------------------------------------------------------------- Excel import


async def test_import_is_history_not_calls_and_uses_indian_time(client):
    world = World(client, reps=2)
    await world.as_owner()
    evening = (date.today() + timedelta(days=5)).strftime("%d/%m/%Y")
    head = ["Name", "Mobile", "Call Summary", "Next Follow-up", "Status", "Order Amount", "Expected Value"]
    rows: list[list[object]] = [head]
    rows.append(["Evening", "9876500001", "Old note", f"{evening} 8:00 PM", "", "", ""])
    rows.append(["Day Only", "+91 98765 00002", "", evening, "", "", ""])
    rows.append(["Bought", "9876500003", "", "", "Won", "42000", "50000"])
    rows.append(["Again", "919876500001", "", "", "", "", ""])
    result = (await world.upload(rows, owners=world.reps)).json()["data"]
    assert (result["created"], result["skipped"]) == (3, 1), result

    db = SessionLocal()
    try:
        leads = {lead.full_name: lead for lead in db.scalars(select(Lead)).all()}
        assert leads["Evening"].next_followup_at.astimezone(IST).hour == 20
        day_only = leads["Day Only"].next_followup_at.astimezone(IST)
        assert (day_only.hour, day_only.minute) == (10, 30)
        assert leads["Bought"].next_followup_at is None
        assert (leads["Bought"].order_amount, leads["Bought"].expected_value) == (42000, 50000)
        assert [leads[name].owner_id for name in ("Evening", "Day Only", "Bought")] == [
            world.reps[0],
            world.reps[1],
            world.reps[0],
        ]
        assert db.scalar(select(func.count()).select_from(LeadCall).where(LeadCall.is_imported.is_(True))) == 1
    finally:
        db.close()
    cards = await world.cards()
    assert (cards["calls"], cards["connected"]) == ("0", "0")

    # The old note stays history after a real call too.
    await world.as_rep()
    lead_id = str(leads["Evening"].id)
    await world.ok("POST", f"/leads/{lead_id}/calls", json={"outcome": "connected", "summary": "Real call"})
    assert (await world.cards())["calls"] == "1"

    denied = await world.upload([["Name", "Mobile"], ["X Y", "9876500010"]], owners=[world.reps[1]])
    assert denied.status_code == 403
    await world.as_owner()
    stranger = await world.upload([["Name", "Mobile"], ["X Y", "9876500010"]], owners=[uuid.uuid4()])
    assert stranger.status_code == 422


# ---------------------------------------------------------------- won, revenue, dashboard


async def test_revenue_stays_with_the_person_who_won_it(client):
    world = World(client, reps=2)
    await world.as_rep()
    lead = await world.lead("9876500001", expected_value="50000")
    await world.ok("PATCH", f"/leads/{lead['id']}", json={"status": "won", "order_amount": "42000"})
    await world.as_owner()
    move = {"project_id": str(world.project), "from_user_id": str(world.reps[0]), "to_user_ids": [str(world.reps[1])]}
    await world.ok("POST", "/team/move-leads", json=move)

    async def revenue() -> dict[str, float]:
        report = await world.ok("GET", "/reports")
        assert report["totals"]["revenue"] == 42000
        assert sum(row["revenue"] for row in report["projects"]) == 42000
        return {row["name"]: row["revenue"] for row in report["people"]}

    assert await revenue() == {"fix-rep0": 42000, "fix-rep1": 0}
    people = (await world.ok("GET", f"/kpis?project_id={world.project}"))["people"]
    assert {row["name"]: row["won"] for row in people} == {"fix-rep0": 1, "fix-rep1": 0}
    await world.as_rep(0)
    assert (await world.cards())["won"] == "1"

    # Closing the project does not undo its sales.
    db = SessionLocal()
    try:
        db.execute(update(Project).values(status="inactive"))
        db.commit()
    finally:
        db.close()
    await world.as_owner()
    assert (await revenue())["fix-rep0"] == 42000


async def test_reopening_a_won_lead_takes_the_sale_back(client):
    world = World(client)
    await world.as_rep()
    lead = await world.lead("9876500001", expected_value="900")
    await world.ok("PATCH", f"/leads/{lead['id']}", json={"status": "won"})
    reopened = await world.ok("PATCH", f"/leads/{lead['id']}", json={"status": "contacted"})
    assert (reopened["won_at"], reopened["won_by_id"]) == (None, None)
    await world.as_owner()
    assert (await world.ok("GET", "/reports"))["totals"]["revenue"] == 0


async def test_conversion_never_passes_one_hundred(client):
    world = World(client)
    await world.as_rep()
    old = (date.today() - timedelta(days=60)).isoformat()
    for number in range(3):
        lead = await world.lead(f"987650000{number}", enquiry_date=old, expected_value="10")
        await world.ok("PATCH", f"/leads/{lead['id']}", json={"status": "won"})
    fresh = await world.lead("9876500008")
    await world.lead("9876500009")
    await world.as_owner()
    totals = (await world.ok("GET", "/reports"))["totals"]
    assert (totals["leads"], totals["converted"], totals["conversion"]) == (2, 3, 0)
    await world.ok("PATCH", f"/leads/{fresh['id']}", json={"status": "won"})
    assert (await world.ok("GET", "/reports"))["totals"]["conversion"] == 50


async def test_dashboard_counts_every_late_lead(client):
    world = World(client)
    await world.as_rep()
    long_ago = (date.today() - timedelta(days=40)).isoformat()
    for number in range(3):
        await world.lead(f"987650000{number}", enquiry_date=long_ago, next_followup_at=at(-8))
    await world.lead("9876500005", next_followup_at=at(0, 23))
    cards = await world.cards()
    assert (cards["overdue"], cards["due_today"], cards["total"], cards["still_new"]) == ("3", "1", "1", "4")
    await world.as_owner()
    board = await world.ok("GET", f"/kpis?project_id={world.project}")
    assert board["people"][0]["overdue"] == 3
    _add_member("fix-admin@example.com", "SUPER_ADMIN")
    await login(client, email="fix-admin@example.com")
    assert (await world.ok("GET", "/kpis"))["businesses"][0]["overdue"] == 3
    assert (await world.ok("GET", f"/kpis?company_id={world.company}"))["projects"][0]["overdue"] == 3


async def test_own_won_and_lost_stages_count_everywhere(client):
    world = World(client)
    await world.as_owner()
    won = await world.stage("Order Placed", is_won=True)
    lost = await world.stage("Not Interested", is_lost=True)
    both = {"project_id": str(world.project), "label": "Both", "is_won": True, "is_lost": True}
    assert (await world.send("POST", "/pipeline-stages", json=both)).status_code == 422
    first = await world.lead("9876500001", expected_value="1000")
    second = await world.lead("9876500002")
    await world.ok("PATCH", f"/leads/{first['id']}", json={"status": won["key"]})
    await world.ok("PATCH", f"/leads/{second['id']}", json={"status": lost["key"]})
    cards = await world.cards()
    assert (cards["won"], cards["lost"]) == ("1", "1")

    # The newest choice wins, and the leads in the stage follow.
    flipped = await world.ok("PATCH", f"/pipeline-stages/{won['id']}", json={"is_lost": True})
    assert (flipped["is_won"], flipped["is_lost"]) == (False, True)
    assert (await world.ok("GET", f"/leads/{first['id']}"))["won_at"] is None
    assert (await world.ok("GET", "/reports"))["totals"]["revenue"] == 0
    await world.ok("PATCH", f"/pipeline-stages/{won['id']}", json={"is_won": True})
    assert (await world.ok("GET", "/reports"))["totals"]["revenue"] == 1000


async def test_removing_a_stage_writes_history_and_the_sale(client):
    world = World(client)
    await world.as_owner()
    stage = await world.stage("Final Talk")
    lead = await world.lead("9876500001", status=stage["key"], expected_value="700", next_followup_at=at(2))
    await world.ok("DELETE", f"/pipeline-stages/{stage['id']}?move_to_stage_key=won")
    saved = await world.ok("GET", f"/leads/{lead['id']}")
    assert (saved["status"], saved["next_followup_at"]) == ("won", None)
    assert saved["won_at"] is not None
    assert "Final Talk → Won" in (await world.history(lead["id"]))[0]


# ---------------------------------------------------------------- sign-in


async def test_two_tabs_may_refresh_together_but_not_after_sign_out(client):
    world = World(client)
    await world.as_rep()
    await csrf_headers(client)
    cookies = dict(client.cookies)
    headers = {"X-CSRF-Token": cookies["csrf_token"]}

    async def tab() -> AsyncClient:
        return AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver", cookies=cookies)

    async with await tab() as phone_like, await tab() as one, await tab() as two, await tab() as late:
        phone_like.cookies.clear()
        assert (await login(phone_like, email="fix-rep0@example.com")).status_code == 200
        assert (await one.post("/api/v1/auth/refresh", headers=headers)).status_code == 200
        assert (await two.post("/api/v1/auth/refresh", headers=headers)).status_code == 200
        assert (await two.get("/api/v1/auth/me")).status_code == 200
        assert (await one.post("/api/v1/auth/logout", headers=headers)).status_code == 204
        # Signing out ends the whole browser session, not the user's other device.
        assert (await two.post("/api/v1/auth/refresh", headers=await csrf_headers(two))).status_code == 401
        await late.post("/api/v1/auth/refresh", headers=headers)
        db = SessionLocal()
        try:
            live = (
                select(func.count())
                .select_from(RefreshToken)
                .where(
                    RefreshToken.family_id.in_(
                        select(RefreshToken.family_id).where(RefreshToken.rotated_at.is_not(None))
                    ),
                    RefreshToken.revoked_at.is_(None),
                )
            )
            assert db.scalar(live) == 0
        finally:
            db.close()


async def test_only_wrong_passwords_are_counted(client):
    world = World(client)
    settings = get_settings()
    settings.rate_limit_enabled = True
    try:
        for _ in range(15):
            await world.as_rep()
        wrong = [(await login(client, email=OWNER, password="Wrong-Pass1!")).status_code for _ in range(11)]
        assert wrong == [401] * 10 + [429]
        # The owner's mistakes do not lock out the salesperson in the same office.
        await world.as_rep()
        network = [
            (await login(client, email=f"nobody{n}@example.com", password="Wrong-Pass1!")).status_code
            for n in range(45)
        ]
        assert 429 in network
    finally:
        settings.rate_limit_enabled = False


async def test_change_password(client):
    world = World(client)
    await world.as_rep()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as phone:
        assert (await login(phone, email="fix-rep0@example.com")).status_code == 200

        def body(current: str, new: str, confirm: str | None = None) -> dict[str, str]:
            return {"current_password": current, "new_password": new, "confirm_password": confirm or new}

        new = "Another-Pass2!"
        cases = [
            (body("Wrong-Pass1!", new), "current_password"),
            (body(VALID_PASSWORD, new, "Different-3!"), "confirm_password"),
            (body(VALID_PASSWORD, "short"), "new_password"),
            (body(VALID_PASSWORD, VALID_PASSWORD), "new_password"),
        ]
        for payload, field in cases:
            refused = await world.send("POST", "/auth/change-password", json=payload)
            assert refused.status_code == 422, refused.text
            assert refused.json()["error"]["details"][0]["field"] == field
        await world.ok("POST", "/auth/change-password", json=body(VALID_PASSWORD, new))
        assert (await client.get("/api/v1/auth/me")).status_code == 200
        assert (await phone.get("/api/v1/auth/me")).status_code == 401
        assert (await phone.post("/api/v1/auth/refresh", headers=await csrf_headers(phone))).status_code == 401
        # The old device asking again must not sign this one out.
        refreshed = await world.send("POST", "/auth/refresh")
        assert refreshed.status_code == 200, refreshed.text
        assert (await login(phone, email="fix-rep0@example.com")).status_code == 401
        assert (await login(phone, email="fix-rep0@example.com", password=new)).status_code == 200


# ---------------------------------------------------------------- follow-up plan


async def test_followup_plan_is_shared_by_the_business(client):
    world = World(client)
    await world.as_rep()
    standard = await world.ok("GET", "/followup-plan")
    assert standard["is_default"] is True and standard["can_edit"] is False
    assert [step["label"] for step in standard["steps"]][:2] == ["Day 1", "Day 3"]
    steps = [{"label": "First call", "gap_days": 1}, {"label": "Site visit", "gap_days": 5}]
    assert (await world.send("PUT", "/followup-plan", json={"steps": steps})).status_code == 403
    await world.as_owner()
    await world.ok("PUT", "/followup-plan", json={"steps": steps})
    for bad in ([], [steps[0], steps[0]], [{"label": "Custom", "gap_days": 2}], [{"label": "Day", "gap_days": 0}]):
        assert (await world.send("PUT", "/followup-plan", json={"steps": bad})).status_code == 422
    await world.as_rep()
    assert (await world.ok("GET", "/followup-plan"))["steps"] == steps

    other = _add_company("Other Co")
    _add_member("fix-other@example.com", "BUSINESS_OWNER", other)
    await login(client, email="fix-other@example.com")
    assert (await world.ok("GET", "/followup-plan"))["is_default"] is True
    assert (await world.send("GET", f"/followup-plan?company_id={world.company}")).status_code == 403


@pytest.mark.asyncio
async def test_lists_are_counted_and_sorted_on_the_server(client: AsyncClient) -> None:
    world = World(client, reps=2)
    await world.as_rep(0)
    late = await world.lead("9876500001", "Zoya Late", next_followup_at=at(-3), priority="low")
    today = await world.lead("9876500002", "Amit Today", next_followup_at=at(0, 23), priority="high")
    later = await world.lead("9876500003", "Bina Later", next_followup_at=at(6), priority="medium")
    await world.as_rep(1)
    await world.lead("9876500004", "Other Person")

    await world.as_rep(0)
    counts = await world.ok("GET", f"/leads/status-counts?project_id={world.project}")
    assert counts == {"total": 3, "by_status": {"new": 3}, "waiting": 0}

    async def names(query: str) -> list[str]:
        return [row["full_name"] for row in (await world.ok("GET", f"/leads?{query}"))["items"]]

    assert await names("sort=followup") == ["Zoya Late", "Amit Today", "Bina Later"]
    assert await names("sort=priority") == ["Amit Today", "Bina Later", "Zoya Late"]
    assert await names("sort=name") == ["Amit Today", "Bina Later", "Zoya Late"]

    await world.lead("9876500005", "Remark Person", city="Nashik", requirement="Blue sofa", call_summary="Likes teak")
    for word in ("nashik", "blue sofa", "teak"):
        assert await names(f"search={word}") == ["Remark Person"]

    first, last = datetime.now(IST).date(), datetime.now(IST).date() + timedelta(days=6)
    span = f"followup_from={first}&followup_to={last}"
    assert await names(f"sort=followup&{span}") == ["Amit Today", "Bina Later"]
    assert await world.ok("GET", f"/leads/due-counts?{span}") == {"late": 0, "today": 1, "upcoming": 1}
    assert {late["owner_name"], today["owner_name"], later["owner_name"]} == {later["owner_name"]}
    assert later["owner_name"]


@pytest.mark.asyncio
async def test_only_someone_who_assigns_sees_the_people_to_give_leads_to(client: AsyncClient) -> None:
    world = World(client, reps=2)
    stranger = _add_company("Other Co")
    _add_member("fix-stranger@example.com", "SALESPERSON", stranger)
    await world.as_owner()
    people = (await world.ok("GET", f"/leads/assignees?company_id={stranger}"))["items"]
    assert {person["id"] for person in people} == {str(rep) for rep in world.reps}
    await world.as_rep()
    assert (await world.send("GET", "/leads/assignees")).status_code == 403
