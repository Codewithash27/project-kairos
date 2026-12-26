"""Tell the people who run the team about new leads that nobody has called in time.

There is no background job. The check runs when one of them has the app open and it asks for notifications.
"""

import uuid
from collections import Counter
from datetime import UTC, datetime, time, timedelta

from sqlalchemy import exists, func, not_, select
from sqlalchemy.orm import Session

from app.leads.history import user_names
from app.leads.models import Lead, LeadCall
from app.leads.outcome import IST, closed_lead_condition
from app.notifications.service import LATE_CALL, lead_name, notify
from app.organization.models import Company
from app.team.service import lead_worker_ids, manages_team, project_ids_for_member, team_managers
from app.users.models import User

# Only these hours count, or a lead from the night would be late before anybody is at work.
WORK_FROM = time(9, 0)
WORK_TO = time(19, 0)
# Anything older is no news.
_LOOK_BACK = timedelta(days=30)


def call_deadline(given_at: datetime, hours: int) -> datetime:
    """The moment ``hours`` working hours after the lead was given to someone."""
    moment = given_at.astimezone(IST)
    left = timedelta(hours=hours)
    while True:
        opens = datetime.combine(moment.date(), WORK_FROM, tzinfo=IST)
        closes = datetime.combine(moment.date(), WORK_TO, tzinfo=IST)
        start = max(moment, opens)
        if start < closes:
            if start + left <= closes:
                return start + left
            left -= closes - start
        moment = opens + timedelta(days=1)


def tell_about_late_calls(db: Session, user: User) -> None:
    if user.company_id is None or not manages_team(user):
        return
    hours = db.scalar(select(Company.late_call_hours).where(Company.id == user.company_id))
    if hours is None:
        return
    now = datetime.now(UTC)
    # Someone who was called before, by anyone or in an imported file, is no new lead.
    called = exists().where(LeadCall.lead_id == Lead.id)
    # A follow-up planned for later is not late before that time.
    due = func.greatest(Lead.owner_since, Lead.next_followup_at)
    leads = db.scalars(
        select(Lead)
        .where(
            Lead.company_id == user.company_id,
            Lead.is_deleted.is_(False),
            Lead.late_told_at.is_(None),
            due.between(now - _LOOK_BACK, now - timedelta(hours=hours)),
            Lead.owner_since.is_not(None),
            Lead.owner_id.in_(lead_worker_ids(db, user.company_id)),
            not_(closed_lead_condition()),
            not_(called),
        )
        .order_by(Lead.owner_since)
        # Two open windows of the same business must not send it twice.
        .with_for_update(skip_locked=True)
    ).all()
    late = [
        lead
        for lead in leads
        if call_deadline(max(at for at in (lead.owner_since, lead.next_followup_at) if at), hours) <= now
    ]
    if not late:
        db.rollback()
        return
    for lead in late:
        lead.late_told_at = now
    _tell_managers(db, user.company_id, late)
    db.commit()


def _tell_managers(db: Session, company_id: uuid.UUID, late: list[Lead]) -> None:
    names = user_names(db, {lead.owner_id for lead in late})
    for manager in team_managers(db, company_id):
        mine = project_ids_for_member(db, manager.id)
        leads = [lead for lead in late if lead.project_id is None or lead.project_id in mine]
        if len(leads) == 1:
            owner = names.get(leads[0].owner_id, "a former member")
            text = f"Not called yet: {lead_name(leads[0])}, with {owner}."
            notify(db, user_id=manager.id, kind=LATE_CALL, text=text, lead=leads[0])
        elif leads:
            counts = Counter(names.get(lead.owner_id, "a former member") for lead in leads)
            people = ", ".join(f"{name} {count}" for name, count in counts.most_common())
            notify(db, user_id=manager.id, kind=LATE_CALL, text=f"{len(leads)} new leads not called yet: {people}.")
