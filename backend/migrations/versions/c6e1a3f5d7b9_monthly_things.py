"""monthly things: recharges and subscriptions, set aside each month and kept off the day limits

Revision ID: c6e1a3f5d7b9
Revises: b4d8f2a6c9e1
Create Date: 2026-12-12 21:00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c6e1a3f5d7b9"
down_revision: Union[str, Sequence[str], None] = "b4d8f2a6c9e1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "monthly_things",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("amount_paise", sa.BigInteger(), nullable=False),
        sa.Column("words", postgresql.ARRAY(sa.String(length=40)), server_default="{}", nullable=False),
        sa.Column("category_id", sa.Integer(), nullable=True),
        sa.Column("day", sa.SmallInteger(), nullable=True),
        sa.Column("status", sa.String(length=10), server_default=sa.text("'on'"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("amount_paise > 0", name=op.f("ck_monthly_things_amount_positive")),
        sa.CheckConstraint("status IN ('on', 'off', 'declined')", name=op.f("ck_monthly_things_status")),
        sa.CheckConstraint("day IS NULL OR day BETWEEN 1 AND 31", name=op.f("ck_monthly_things_day_range")),
        sa.ForeignKeyConstraint(["category_id"], ["categories.id"], name=op.f("fk_monthly_things_category_id_categories"), ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_monthly_things_user_id_users"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_monthly_things")),
    )


def downgrade() -> None:
    op.drop_table("monthly_things")
