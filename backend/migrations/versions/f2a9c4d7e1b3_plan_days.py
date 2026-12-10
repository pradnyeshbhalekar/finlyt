"""plan days: which days I said are bigger days (or said aren't)

Revision ID: f2a9c4d7e1b3
Revises: e8f3a1c6b5d2
Create Date: 2026-12-10 12:00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "f2a9c4d7e1b3"
down_revision: Union[str, Sequence[str], None] = "e8f3a1c6b5d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "plan_days",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("big", sa.Boolean(), nullable=False),
        sa.Column("limit_paise", sa.BigInteger(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("limit_paise IS NULL OR limit_paise > 0", name=op.f("ck_plan_days_limit_positive")),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_plan_days_user_id_users"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_plan_days")),
        sa.UniqueConstraint("user_id", "day", name="uq_plan_days_user_id_day"),
    )


def downgrade() -> None:
    op.drop_table("plan_days")
