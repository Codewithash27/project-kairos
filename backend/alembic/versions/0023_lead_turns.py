"""Remember who was last given a lead on a project, so sharing goes on where it stopped.

Revision ID: 0023_lead_turns
Revises: 0022_backend_fixes
Create Date: 2026-12-26

Filled in from the newest lead each person has on the project.
"""

import sqlalchemy as sa
from alembic import op

revision = "0023_lead_turns"
down_revision = "0022_backend_fixes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("project_members", sa.Column("last_lead_at", sa.DateTime(timezone=True), nullable=True))
    op.execute(
        "UPDATE project_members pm SET last_lead_at = newest.at FROM ("
        "SELECT project_id, owner_id, max(created_at) AS at FROM leads "
        "WHERE project_id IS NOT NULL GROUP BY project_id, owner_id"
        ") newest WHERE newest.project_id = pm.project_id AND newest.owner_id = pm.user_id"
    )


def downgrade() -> None:
    op.drop_column("project_members", "last_lead_at")
