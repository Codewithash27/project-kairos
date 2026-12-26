"""Lead field definitions and lead.extra_values.

Revision ID: 0008_lead_fields
Revises: 0007_project_owner_members
Create Date: 2026-10-30
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0008_lead_fields"
down_revision = "0007_project_owner_members"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "lead_fields",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("key", sa.String(length=40), nullable=False),
        sa.Column("label", sa.String(length=40), nullable=False),
        sa.Column("field_type", sa.String(length=20), nullable=False),
        sa.Column("options", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("is_required", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("show_in_list", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("sort_order", sa.Integer(), server_default=sa.text("1"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint(
            "field_type IN ("
            "'text', 'area', 'number', 'email', 'phone', 'select', 'multi', "
            "'radio', 'check', 'date', 'url')",
            name="ck_lead_fields_field_type",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["projects.id"],
            ondelete="CASCADE",
            name="fk_lead_fields_project_id",
        ),
        sa.UniqueConstraint("project_id", "key", name="uq_lead_fields_project_key"),
    )
    op.create_index("ix_lead_fields_project_sort", "lead_fields", ["project_id", "sort_order"])

    op.add_column(
        "leads",
        sa.Column("extra_values", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("leads", "extra_values")
    op.drop_index("ix_lead_fields_project_sort", table_name="lead_fields")
    op.drop_table("lead_fields")
