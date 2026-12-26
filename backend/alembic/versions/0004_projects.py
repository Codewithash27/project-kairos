"""Projects and assignments.

Revision ID: 0004_projects
Revises: 0003_leads
Create Date: 2026-10-30

"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0004_projects"
down_revision = "0003_leads"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("companies", sa.Column("plan_label", sa.String(length=20), nullable=True))
    op.create_table(
        "projects",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("code", sa.String(length=40), nullable=False),
        sa.Column("template", sa.String(length=40), nullable=False),
        sa.Column("description", sa.String(length=500), server_default=sa.text("''"), nullable=False),
        sa.Column("status", sa.String(length=20), server_default=sa.text("'active'"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("status IN ('active', 'inactive')", name="ck_projects_status"),
        sa.ForeignKeyConstraint(
            ["company_id"],
            ["companies.id"],
            ondelete="RESTRICT",
            name="fk_projects_company_id",
        ),
        sa.UniqueConstraint("company_id", "code", name="uq_projects_company_code"),
    )
    op.create_index("ix_projects_company_id", "projects", ["company_id"])
    op.create_table(
        "project_members",
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("assigned_by_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["projects.id"],
            ondelete="CASCADE",
            name="fk_project_members_project_id",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            ondelete="CASCADE",
            name="fk_project_members_user_id",
        ),
        sa.ForeignKeyConstraint(
            ["assigned_by_id"],
            ["users.id"],
            ondelete="SET NULL",
            name="fk_project_members_assigned_by_id",
        ),
        sa.PrimaryKeyConstraint("project_id", "user_id", name="pk_project_members"),
    )
    op.create_index("ix_project_members_user_id", "project_members", ["user_id"])

    op.drop_constraint("ck_leads_status", "leads", type_="check")
    op.drop_constraint("ck_leads_priority", "leads", type_="check")
    op.drop_constraint("uq_leads_lead_number", "leads", type_="unique")
    op.add_column("leads", sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("leads", sa.Column("enquiry_date", sa.Date(), nullable=True))
    op.add_column("leads", sa.Column("location", sa.String(length=100), nullable=True))
    op.add_column("leads", sa.Column("reference_name", sa.String(length=120), nullable=True))
    op.add_column("leads", sa.Column("call_summary", sa.Text(), nullable=True))
    op.add_column("leads", sa.Column("recruitment_stage", sa.String(length=80), nullable=True))
    op.add_column("leads", sa.Column("recruitment_outcome", sa.String(length=80), nullable=True))
    op.add_column("leads", sa.Column("site", sa.String(length=200), nullable=True))
    op.add_column("leads", sa.Column("order_amount", sa.Numeric(precision=15, scale=2), nullable=True))
    op.create_foreign_key(
        "fk_leads_project_id",
        "leads",
        "projects",
        ["project_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index("ix_leads_project_id", "leads", ["project_id"])
    op.create_unique_constraint("uq_leads_company_lead_number", "leads", ["company_id", "lead_number"])
    op.create_check_constraint(
        "ck_leads_status",
        "leads",
        "status IN ('new', 'contacted', 'qualified', 'unqualified', 'lost', "
        "'New', 'Contacted', 'In Progress', 'Qualified', 'Won', 'Lost', 'Nurture')",
    )
    op.create_check_constraint(
        "ck_leads_priority",
        "leads",
        "priority IN ('low', 'medium', 'high', 'Hot', 'Warm', 'Cold')",
    )
    op.create_check_constraint(
        "ck_leads_order_amount",
        "leads",
        "order_amount IS NULL OR order_amount >= 0",
    )


def downgrade() -> None:
    op.drop_constraint("ck_leads_order_amount", "leads", type_="check")
    op.drop_constraint("ck_leads_priority", "leads", type_="check")
    op.drop_constraint("ck_leads_status", "leads", type_="check")
    op.drop_constraint("uq_leads_company_lead_number", "leads", type_="unique")
    op.drop_index("ix_leads_project_id", table_name="leads")
    op.drop_constraint("fk_leads_project_id", "leads", type_="foreignkey")
    op.drop_column("leads", "order_amount")
    op.drop_column("leads", "site")
    op.drop_column("leads", "recruitment_outcome")
    op.drop_column("leads", "recruitment_stage")
    op.drop_column("leads", "call_summary")
    op.drop_column("leads", "reference_name")
    op.drop_column("leads", "location")
    op.drop_column("leads", "enquiry_date")
    op.drop_column("leads", "project_id")
    op.create_unique_constraint("uq_leads_lead_number", "leads", ["lead_number"])
    op.create_check_constraint(
        "ck_leads_status",
        "leads",
        "status IN ('new', 'contacted', 'qualified', 'unqualified', 'lost')",
    )
    op.create_check_constraint(
        "ck_leads_priority",
        "leads",
        "priority IN ('low', 'medium', 'high')",
    )
    op.drop_index("ix_project_members_user_id", table_name="project_members")
    op.drop_table("project_members")
    op.drop_index("ix_projects_company_id", table_name="projects")
    op.drop_table("projects")
    op.drop_column("companies", "plan_label")
