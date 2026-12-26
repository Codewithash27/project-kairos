"""Fill a local database with invented demo data and print the logins.

Run from the backend folder after `alembic upgrade head`:

    python -m app.cli.seed_demo            # only fills an empty database
    python -m app.cli.seed_demo --reset    # deletes everything first

Every name is made up and every phone number starts with 5550, which is never a real mobile number.
The script refuses to run when APP_ENV is production.
"""

from __future__ import annotations

import argparse
import random
import secrets
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.audit.models import AuditLog
from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.security import hash_password
from app.lead_fields.models import LeadField
from app.leads.models import Lead, LeadCall
from app.leads.outcome import IST
from app.message_templates.models import MessageTemplate
from app.organization.models import Company, Project, ProjectMember
from app.pipeline.models import PipelineStage
from app.pipeline.service import ensure_default_stages
from app.roles.models import UserRole
from app.roles.service import get_role_by_name
from app.users.models import User

DOMAIN = "kairos-demo.test"
FIRST_NAMES = (
    "Aarohi Vikram Neel Pooja Harsh Zoya Kiran Manav Ritu Omkar Diya Sameer Leela Yash Anaya Gaurav "
    "Mitali Imran Shreya Tejas Kavya Arnav Nisha Parth Esha Varun Juhi Rehan Swara Nikhil"
).split()
LAST_NAMES = (
    "Kelkar Bhatia Iyer Saxena Naidu Thakur Mistry Chavan Bose Malik "
    "Sethi Gokhale Reddy Dutta Jain Khanna Parmar Shetty Wagle Nair"
).split()
SOURCES = {"Website": 30, "Referral": 22, "Instagram": 18, "Walk-in": 8, "Google": 15, "Campaign": 7}
CITIES = ["Pune", "Nashik", "Mumbai", "Thane", "Nagpur", "Kolhapur"]
COMPANIES = ["Greenfield Traders", "Bluepeak Logistics", "Orchid Foods", "Silverline Tech", "Maple Realty"]
CALL_NOTES = [
    "Asked for a quote on email",
    "Comparing with one more company",
    "Wants to talk after office hours",
    "Liked the offer, checking the budget",
    "Shared the brochure, wants references",
    "Family will decide this weekend",
    "Asked for EMI options",
    "Needs it before next month",
]
TEMPLATES = [
    ("First hello", "Hello {name}, thank you for your enquiry. When is a good time to talk?"),
    ("Quote shared", "Hello {name}, we have sent the quote. Please tell us if you have any questions."),
    ("Visit reminder", "Hello {name}, a small reminder about our visit tomorrow."),
]


@dataclass(frozen=True)
class DemoProject:
    name: str
    code: str
    people: tuple[str, ...]
    value: tuple[int, int]
    needs: tuple[str, ...]
    field: tuple[str, tuple[str, ...]]
    extra_stage: str
    leads: int


MERIDIAN = [
    DemoProject(
        "Rooftop Solar",
        "SOLAR",
        ("isha", "kabir"),
        (120_000, 650_000),
        ("3 kW rooftop system for a bungalow", "10 kW system for a housing society", "Battery backup with panels"),
        ("Roof type", ("Flat", "Sloped", "Shed")),
        "Site survey",
        112,
    ),
    DemoProject(
        "Skyline Homes",
        "HOMES",
        ("tanvi", "rohan"),
        (4_200_000, 14_500_000),
        ("2 BHK near the metro", "3 BHK with parking", "Plot for a weekend home", "Office space, 800 sq ft"),
        ("Budget", ("Under 50 lakh", "50 lakh to 1 crore", "Above 1 crore")),
        "Site visit",
        84,
    ),
    DemoProject(
        "Studio Interiors",
        "INTR",
        ("sana", "isha"),
        (180_000, 2_400_000),
        ("Modular kitchen", "Full home interior, 3 BHK", "Office reception redesign", "Living room makeover"),
        ("Style", ("Modern", "Classic", "Minimal")),
        "Design shared",
        63,
    ),
    DemoProject(
        "Career Coaching",
        "COACH",
        ("kabir", "sana"),
        (15_000, 90_000),
        ("Interview preparation batch", "Data analytics course", "Spoken English, evening batch"),
        ("Batch", ("Morning", "Evening", "Weekend")),
        "Demo class",
        74,
    ),
    DemoProject(
        "AutoCare Plans",
        "AUTO",
        ("rohan", "tanvi"),
        (6_000, 48_000),
        ("Yearly service plan for a hatchback", "Fleet service for 6 vans", "Doorstep service plan"),
        ("Vehicle", ("Hatchback", "Sedan", "SUV", "Van")),
        "Inspection",
        58,
    ),
]
HARBOUR = [
    DemoProject(
        "Dental Care",
        "DENTAL",
        ("dev", "alia"),
        (3_000, 140_000),
        ("Clear aligners", "Implant consultation", "Family check-up plan"),
        ("Visit", ("Morning", "Evening")),
        "Consultation",
        41,
    ),
    DemoProject(
        "Fitness Club",
        "FIT",
        ("alia", "dev"),
        (8_000, 36_000),
        ("Yearly membership", "Personal training, 3 months", "Corporate membership for 20 people"),
        ("Goal", ("Strength", "Weight loss", "Mobility")),
        "Trial visit",
        37,
    ),
]


class Seeder:
    def __init__(self, db: Session, password: str) -> None:
        self.db = db
        self.random = random.Random(27)
        self.now = datetime.now(IST)
        self.start = self.now - timedelta(days=150)
        self.password_hash = hash_password(password)
        self.phones = iter(range(5550100001, 5550199999))
        names = [f"{first} {last}" for first in FIRST_NAMES for last in LAST_NAMES]
        self.random.shuffle(names)
        self.names: Iterator[str] = iter(names)

    def run(self) -> None:
        self.user("Platform Admin", "admin", "SUPER_ADMIN", None)
        self.business(
            "Meridian Services",
            "Home and lifestyle services",
            "Pune",
            ("Nandini Rao", "owner"),
            {
                "isha": "Isha Menon",
                "kabir": "Kabir Anand",
                "tanvi": "Tanvi Deshmukh",
                "rohan": "Rohan Pillai",
                "sana": "Sana Qureshi",
            },
            MERIDIAN,
        )
        self.business(
            "Harbour Wellness",
            "Health",
            "Nashik",
            ("Farhan Sheikh", "owner2"),
            {"dev": "Dev Kulkarni", "alia": "Alia Fernandes"},
            HARBOUR,
        )
        self.db.commit()

    def user(self, name: str, login: str, role: str, company: Company | None) -> User:
        user = User(
            email=f"{login}@{DOMAIN}",
            password_hash=self.password_hash,
            full_name=name,
            preferred_language="en",
            is_active=True,
            email_verified=True,
            session_version=1,
            company_id=company.id if company else None,
            mobile=str(next(self.phones)) if company else None,
            created_at=self.start,
            updated_at=self.start,
        )
        user.user_roles.append(UserRole(role=get_role_by_name(self.db, role), created_at=self.start))
        self.db.add(user)
        self.db.flush()
        return user

    def business(
        self,
        name: str,
        industry: str,
        city: str,
        owner: tuple[str, str],
        people: dict[str, str],
        projects: list[DemoProject],
    ) -> None:
        company = Company(
            name=name,
            industry=industry,
            city=city,
            status="active",
            plan_label="Growth",
            created_at=self.start,
            updated_at=self.start,
        )
        self.db.add(company)
        self.db.flush()
        boss = self.user(owner[0], owner[1], "BUSINESS_OWNER", company)
        team = {login: self.user(full_name, login, "SALESPERSON", company) for login, full_name in people.items()}
        for spec in projects:
            self.project(company, boss, [team[login] for login in spec.people], spec)
        for title, message in TEMPLATES:
            self.db.add(
                MessageTemplate(
                    company_id=company.id,
                    title=title,
                    template_type="General",
                    message=message,
                    created_by_id=boss.id,
                    created_at=self.start,
                    updated_at=self.start,
                )
            )

    def project(self, company: Company, boss: User, team: list[User], spec: DemoProject) -> None:
        project = Project(
            company_id=company.id,
            name=spec.name,
            code=spec.code,
            template="GENERIC",
            description=f"{spec.name} enquiries",
            status="active",
            created_at=self.start,
            updated_at=self.start,
        )
        self.db.add(project)
        self.db.flush()
        for member in [boss, *team]:
            self.db.add(
                ProjectMember(project_id=project.id, user_id=member.id, assigned_by_id=boss.id, created_at=self.start)
            )
        ensure_default_stages(self.db, project.id)
        for stage in self.db.scalars(select(PipelineStage).where(PipelineStage.project_id == project.id)):
            if stage.sort_order >= 4:
                stage.sort_order += 1
        stage_key = spec.extra_stage.lower().replace(" ", "_")
        self.db.add(
            PipelineStage(
                project_id=project.id,
                key=stage_key,
                label=spec.extra_stage,
                color="#0f766e",
                sort_order=4,
                created_at=self.start,
                updated_at=self.start,
            )
        )
        label, options = spec.field
        field_key = label.lower().replace(" ", "_")
        self.db.add(
            LeadField(
                project_id=project.id,
                key=field_key,
                label=label,
                field_type="select",
                options=list(options),
                is_required=False,
                sort_order=1,
                created_at=self.start,
                updated_at=self.start,
            )
        )
        for number in range(1, spec.leads + 1):
            self.lead(company, project, self.random.choice(team), spec, number, stage_key, field_key)

    def lead(
        self,
        company: Company,
        project: Project,
        owner: User,
        spec: DemoProject,
        number: int,
        stage_key: str,
        field_key: str,
    ) -> None:
        rng = self.random
        age = int(rng.triangular(0, 140, 12))
        created = (self.now - timedelta(days=age)).replace(hour=rng.randint(9, 18), minute=rng.randint(0, 59))
        created = min(created, self.now - timedelta(minutes=rng.randint(3, 90)))
        status = self.status(age, stage_key)
        name = next(self.names)
        value = Decimal(rng.randrange(*spec.value, 500))
        lead = Lead(
            company_id=company.id,
            project_id=project.id,
            lead_number=f"{spec.code}-{number:04d}",
            full_name=name,
            mobile=str(next(self.phones)),
            email=f"{name.lower().replace(' ', '.')}{number}@example.com",
            company_name=rng.choice(COMPANIES) if rng.random() < 0.3 else None,
            city=rng.choice(CITIES),
            requirement=rng.choice(spec.needs),
            expected_value=value,
            lead_source=rng.choices(list(SOURCES), list(SOURCES.values()))[0],
            enquiry_date=created.date(),
            owner_id=owner.id,
            created_by_id=owner.id,
            status=status,
            priority=rng.choices(["high", "medium", "low"], [25, 50, 25])[0],
            extra_values={field_key: rng.choice(spec.field[1])},
            created_at=created,
            updated_at=created,
        )
        self.db.add(lead)
        self.db.flush()
        self.audit(lead, owner, "lead_created", {"lead_number": lead.lead_number, "status": "new"}, created)

        calls = 0 if status == "new" else rng.randint(1, 4)
        last = self.calls(lead, owner, created, age, calls)
        if status != "new":
            last = min(last + timedelta(minutes=rng.randint(1, 40)), self.now)
            changes = {"fields": ["status"], "changes": {"status": {"from": "new", "to": status}}}
            self.audit(lead, owner, "lead_updated", changes, last)
        lead.updated_at = last
        lead.plan_step = ["Day 1", "Day 3", "Day 7", "Day 21"][min(calls, 3)]
        if status == "won":
            lead.won_at = last
            lead.won_by_id = owner.id
            lead.order_amount = (value * Decimal(rng.choice(["0.9", "0.95", "1", "1.05"]))).quantize(Decimal("1"))
        elif status != "lost" and not (status == "new" and rng.random() < 0.5):
            days = rng.choices([-rng.randint(1, 9), 0, rng.randint(1, 14)], [16, 14, 70])[0]
            lead.next_followup_at = (self.now + timedelta(days=days)).replace(
                hour=rng.randint(10, 18), minute=rng.choice([0, 30]), second=0, microsecond=0
            )

    def status(self, age: int, stage_key: str) -> str:
        if age < 3 and self.random.random() < 0.75:
            return "new"
        stages = {
            "new": 10,
            "contacted": 20,
            "in_progress": 14,
            stage_key: 12,
            "qualified": 12,
            "won": 17,
            "lost": 11,
            "nurture": 4,
        }
        return self.random.choices(list(stages), list(stages.values()))[0]

    def calls(self, lead: Lead, owner: User, created: datetime, age: int, count: int) -> datetime:
        rng = self.random
        when = created
        for _ in range(count):
            latest = self.now - timedelta(minutes=rng.randint(5, 300))
            when = min(when + timedelta(days=rng.uniform(0.2, max(0.4, age / 5))), latest)
            when = max(when.replace(hour=min(max(when.hour, 10), 18)), created)
            when = min(when, self.now - timedelta(minutes=2))
            answered = rng.random() < 0.68
            note = rng.choice(CALL_NOTES) if answered else None
            outcome = "connected" if answered else "no_answer"
            self.db.add(LeadCall(lead_id=lead.id, user_id=owner.id, outcome=outcome, summary=note, created_at=when))
            lead.call_summary = note or lead.call_summary
            self.audit(lead, owner, "lead_call_logged", {"outcome": outcome, "summary": note}, when)
        return when

    def audit(self, lead: Lead, actor: User, action: str, context: dict, when: datetime) -> None:
        self.db.add(
            AuditLog(
                actor_id=actor.id,
                action=action,
                target_type="lead",
                target_id=lead.id,
                context=context,
                created_at=when,
            )
        )


def clear(db: Session) -> None:
    db.execute(
        text(
            "TRUNCATE audit_logs, password_reset_tokens, refresh_tokens, user_roles, project_members, "
            "leads, projects, users, teams, message_templates CASCADE"
        )
    )
    db.execute(text("DELETE FROM roles WHERE company_id IS NOT NULL"))
    db.execute(text("DELETE FROM companies"))


def main() -> int:
    parser = argparse.ArgumentParser(description="Fill a local database with invented demo data.")
    parser.add_argument("--reset", action="store_true", help="delete all existing data first")
    parser.add_argument("--password", help="password for every demo login (random when left out)")
    args = parser.parse_args()

    if get_settings().app_env == "production":
        print("Refused: this is a production database.")
        return 1

    password = args.password or f"Demo-{secrets.token_urlsafe(9)}7!"
    with SessionLocal() as db:
        if args.reset:
            clear(db)
        elif db.scalar(select(func.count()).select_from(User)):
            print("Refused: this database already has users. Add --reset to delete everything first.")
            return 1
        Seeder(db, password).run()
        leads = db.scalar(select(func.count()).select_from(Lead))

    print(f"Added {leads} leads for two businesses. Password for every login: {password}")
    print(f"  Super Admin      admin@{DOMAIN}")
    print(f"  Business Owner   owner@{DOMAIN}, owner2@{DOMAIN}")
    print(f"  Salesperson      isha@{DOMAIN}, kabir@{DOMAIN}, tanvi@{DOMAIN}, rohan@{DOMAIN}, sana@{DOMAIN}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
