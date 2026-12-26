"""Won date and winner on the lead, imported notes, session families, shared follow-up plan, owner lead rights.

Revision ID: 0022_backend_fixes
Revises: 0021_owner_role_rights
Create Date: 2026-12-25

- leads.won_at / won_by_id: written once when a lead is won, so handing the lead over
  later does not move the revenue to someone else. Filled in for leads already won.
- lead_calls.is_imported: notes that came from Excel. They are history, not calls.
- refresh_tokens.family_id / rotated_at: two tabs may refresh at the same moment.
- companies.followup_plan: the follow-up steps, shared by the whole business.
- Stage flags: a stage is won or lost, never both.
- Stored mobile numbers lose spaces, dashes and the 91 prefix (10 digits). Not undone on downgrade.
- Business Owner may add, edit and delete leads. The built-in Salesperson may no longer delete.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0022_backend_fixes"
down_revision = "0021_owner_role_rights"
branch_labels = None
depends_on = None

ROLE_BUSINESS_OWNER = "b0000000-0000-4000-8000-000000000002"
ROLE_SALESPERSON = "b0000000-0000-4000-8000-000000000003"
OWNER_KEYS = ("leads.create", "leads.update", "leads.delete")


def _grant(role_id: str, key: str) -> None:
    op.execute(
        sa.text(
            "INSERT INTO role_permissions (role_id, permission_id) "
            "SELECT CAST(:role_id AS uuid), p.id FROM permissions p WHERE p.key = :key "
            "AND NOT EXISTS (SELECT 1 FROM role_permissions rp "
            "WHERE rp.role_id = CAST(:role_id AS uuid) AND rp.permission_id = p.id)"
        ).bindparams(role_id=role_id, key=key)
    )


def _revoke(role_id: str, key: str) -> None:
    op.execute(
        sa.text(
            "DELETE FROM role_permissions WHERE role_id = CAST(:role_id AS uuid) "
            "AND permission_id = (SELECT id FROM permissions WHERE key = :key)"
        ).bindparams(role_id=role_id, key=key)
    )


def upgrade() -> None:
    op.add_column("leads", sa.Column("won_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "leads",
        sa.Column("won_by_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
    )
    op.create_index("ix_leads_company_won_at", "leads", ["company_id", "won_at"])
    op.add_column("lead_calls", sa.Column("is_imported", sa.Boolean(), nullable=False, server_default=sa.text("false")))
    op.add_column("companies", sa.Column("followup_plan", JSONB(), nullable=True))

    op.add_column("refresh_tokens", sa.Column("family_id", sa.Uuid(), nullable=True))
    op.add_column("refresh_tokens", sa.Column("rotated_at", sa.DateTime(timezone=True), nullable=True))
    op.execute("UPDATE refresh_tokens SET family_id = id")
    op.alter_column("refresh_tokens", "family_id", nullable=False)
    op.create_index("ix_refresh_tokens_family_id", "refresh_tokens", ["family_id"])

    # The built-in Won and Lost stages always counted as won and lost, whatever their flags said.
    op.execute("UPDATE pipeline_stages SET is_won = true, is_lost = false WHERE key = 'won'")
    op.execute("UPDATE pipeline_stages SET is_lost = true, is_won = false WHERE key = 'lost'")
    op.execute("UPDATE pipeline_stages SET is_lost = false WHERE is_won AND is_lost")
    op.create_check_constraint("ck_pipeline_stages_one_outcome", "pipeline_stages", "NOT (is_won AND is_lost)")

    op.execute(
        """
        UPDATE leads l
        SET won_by_id = l.owner_id,
            won_at = COALESCE(
                (SELECT max(a.created_at) FROM audit_logs a
                  WHERE a.target_type = 'lead' AND a.target_id = l.id AND a.action = 'lead_updated'
                    AND a.metadata #>> '{changes,status,to}' = l.status),
                (l.enquiry_date + time '12:00') AT TIME ZONE 'Asia/Kolkata',
                l.created_at)
        WHERE lower(l.status) = 'won'
           OR EXISTS (SELECT 1 FROM pipeline_stages s
                       WHERE s.project_id = l.project_id AND s.key = l.status AND s.is_won)
        """
    )

    op.execute(
        r"""
        UPDATE leads SET mobile = right(regexp_replace(mobile, '\D', '', 'g'), 10)
        WHERE regexp_replace(mobile, '\D', '', 'g') ~ '^(91|0)?[0-9]{10}$'
        """
    )

    for key in OWNER_KEYS:
        _grant(ROLE_BUSINESS_OWNER, key)
    _revoke(ROLE_SALESPERSON, "leads.delete")


def downgrade() -> None:
    _grant(ROLE_SALESPERSON, "leads.delete")
    for key in OWNER_KEYS:
        _revoke(ROLE_BUSINESS_OWNER, key)
    op.drop_constraint("ck_pipeline_stages_one_outcome", "pipeline_stages", type_="check")
    op.drop_index("ix_refresh_tokens_family_id", table_name="refresh_tokens")
    op.drop_column("refresh_tokens", "rotated_at")
    op.drop_column("refresh_tokens", "family_id")
    op.drop_column("companies", "followup_plan")
    op.drop_column("lead_calls", "is_imported")
    op.drop_index("ix_leads_company_won_at", table_name="leads")
    op.drop_column("leads", "won_by_id")
    op.drop_column("leads", "won_at")
