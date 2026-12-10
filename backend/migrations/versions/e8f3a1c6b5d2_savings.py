"""savings: a running total, a saving percentage, and what the budget's spare is for

Revision ID: e8f3a1c6b5d2
Revises: d7e2b4a9c3f1
Create Date: 2026-12-05 18:00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e8f3a1c6b5d2"
down_revision: Union[str, Sequence[str], None] = "d7e2b4a9c3f1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "savings_entries",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=8), nullable=False),
        sa.Column("amount_paise", sa.BigInteger(), nullable=False),
        sa.Column("month", sa.Date(), nullable=True),
        sa.Column("note", sa.String(length=200), nullable=True),
        sa.Column("happened_on", sa.Date(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("kind IN ('start', 'month', 'add', 'take_out')", name=op.f("ck_savings_entries_kind")),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_savings_entries_user_id_users"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_savings_entries")),
        sa.UniqueConstraint("user_id", "month", name="uq_savings_entries_user_id_month"),
    )
    op.create_index("ix_savings_entries_user_id", "savings_entries", ["user_id"], unique=False)
    op.add_column("money_profiles", sa.Column("saving_percent", sa.SmallInteger(), nullable=True))
    op.add_column("budgets", sa.Column("spare_for", sa.String(length=12), nullable=True))


def downgrade() -> None:
    op.drop_column("budgets", "spare_for")
    op.drop_column("money_profiles", "saving_percent")
    op.drop_index("ix_savings_entries_user_id", table_name="savings_entries")
    op.drop_table("savings_entries")
