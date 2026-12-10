"""salary month: the day my salary came in starts the month it pays for

Revision ID: d7e2b4a9c3f1
Revises: c1d5a9e3f7b2
Create Date: 2026-12-05 12:00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "d7e2b4a9c3f1"
down_revision: Union[str, Sequence[str], None] = "c1d5a9e3f7b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "pay_days",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("month", sa.Date(), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_pay_days_user_id_users"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_pay_days")),
        sa.UniqueConstraint("user_id", "month", name="uq_pay_days_user_id_month"),
    )


def downgrade() -> None:
    op.drop_table("pay_days")
