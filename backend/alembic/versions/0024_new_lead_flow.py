"""Leave, notifications, late calls and a website form per project.

Revision ID: 0024_new_lead_flow
Revises: 0023_lead_turns
Create Date: 2026-12-26

Leads from before this version have no owner_since, so nobody is told about old uncalled leads.
"""

import sqlalchemy as sa
from alembic import op

revision = "0024_new_lead_flow"
down_revision = "0023_lead_turns"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("away_until", sa.Date(), nullable=True))
    op.add_column("leads", sa.Column("owner_since", sa.DateTime(timezone=True), nullable=True))
    op.add_column("leads", sa.Column("late_told_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index(
        "ix_leads_company_owner_since",
        "leads",
        ["company_id", "owner_since"],
        postgresql_where=sa.text("late_told_at IS NULL AND owner_since IS NOT NULL"),
    )
    op.add_column("companies", sa.Column("late_call_hours", sa.Integer(), nullable=True, server_default="4"))
    op.create_check_constraint("late_call_hours", "companies", "late_call_hours IS NULL OR late_call_hours > 0")
    op.add_column("projects", sa.Column("form_key", sa.String(40), nullable=True))
    op.add_column("projects", sa.Column("form_is_on", sa.Boolean(), nullable=False, server_default=sa.text("false")))
    op.create_unique_constraint("uq_projects_form_key", "projects", ["form_key"])
    op.create_table(
        "notifications",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("lead_id", sa.Uuid(), sa.ForeignKey("leads.id", ondelete="CASCADE"), nullable=True),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("text", sa.String(300), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_notifications_user_created", "notifications", ["user_id", "created_at"])
    op.create_index("ix_notifications_lead_id", "notifications", ["lead_id"])


def downgrade() -> None:
    op.drop_table("notifications")
    op.drop_constraint("uq_projects_form_key", "projects", type_="unique")
    op.drop_column("projects", "form_is_on")
    op.drop_column("projects", "form_key")
    op.drop_constraint("late_call_hours", "companies", type_="check")
    op.drop_column("companies", "late_call_hours")
    op.drop_index("ix_leads_company_owner_since", table_name="leads")
    op.drop_column("leads", "late_told_at")
    op.drop_column("leads", "owner_since")
    op.drop_column("users", "away_until")
