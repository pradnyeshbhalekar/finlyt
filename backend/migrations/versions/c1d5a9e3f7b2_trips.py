"""trip budgets: trips, their parts, and which trip an expense belongs to

Revision ID: c1d5a9e3f7b2
Revises: b8e3f6a2c1d7
Create Date: 2026-11-21 12:00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c1d5a9e3f7b2"
down_revision: Union[str, Sequence[str], None] = "b8e3f6a2c1d7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

KINDS = "'travel', 'travel_snacks', 'stay', 'breakfast', 'brunch', 'lunch', 'snacks', 'dinner', 'activity', 'other'"


def upgrade() -> None:
    op.create_table(
        "trips",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("place", sa.String(length=80), nullable=True),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("ends_on", sa.Date(), nullable=False),
        sa.Column("people", sa.SmallInteger(), server_default=sa.text("1"), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("ends_on >= starts_on", name=op.f("ck_trips_dates_in_order")),
        sa.CheckConstraint("people BETWEEN 1 AND 50", name=op.f("ck_trips_people_range")),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_trips_user_id_users"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_trips")),
    )
    op.create_index("ix_trips_user_starts_on", "trips", ["user_id", "starts_on"], unique=False)
    op.create_table(
        "trip_items",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("trip_id", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("day", sa.Date(), nullable=True),
        sa.Column("label", sa.String(length=80), nullable=False),
        sa.Column("status", sa.String(length=8), server_default=sa.text("'to_spend'"), nullable=False),
        sa.Column("limit_paise", sa.BigInteger(), server_default=sa.text("0"), nullable=False),
        sa.Column("paid_paise", sa.BigInteger(), server_default=sa.text("0"), nullable=False),
        sa.Column("paid_logged", sa.Boolean(), nullable=True),
        sa.Column("estimate", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("sort_order", sa.SmallInteger(), server_default=sa.text("0"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(f"kind IN ({KINDS})", name=op.f("ck_trip_items_kind")),
        sa.CheckConstraint("status IN ('to_spend', 'sorted')", name=op.f("ck_trip_items_status")),
        sa.CheckConstraint("limit_paise >= 0", name=op.f("ck_trip_items_limit_not_negative")),
        sa.CheckConstraint("paid_paise >= 0", name=op.f("ck_trip_items_paid_not_negative")),
        sa.ForeignKeyConstraint(["trip_id"], ["trips.id"], name=op.f("fk_trip_items_trip_id_trips"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_trip_items")),
    )
    op.create_index(op.f("ix_trip_items_trip_id"), "trip_items", ["trip_id"], unique=False)
    op.add_column("expenses", sa.Column("trip_id", sa.Integer(), nullable=True))
    op.add_column("expenses", sa.Column("trip_item_id", sa.Integer(), nullable=True))
    op.add_column("expenses", sa.Column("trip_prepaid", sa.Boolean(), server_default=sa.text("false"), nullable=False))
    op.create_index(op.f("ix_expenses_trip_id"), "expenses", ["trip_id"], unique=False)
    op.create_foreign_key(op.f("fk_expenses_trip_id_trips"), "expenses", "trips", ["trip_id"], ["id"], ondelete="SET NULL")
    op.create_foreign_key(
        op.f("fk_expenses_trip_item_id_trip_items"), "expenses", "trip_items", ["trip_item_id"], ["id"], ondelete="SET NULL"
    )


def downgrade() -> None:
    op.drop_constraint(op.f("fk_expenses_trip_item_id_trip_items"), "expenses", type_="foreignkey")
    op.drop_constraint(op.f("fk_expenses_trip_id_trips"), "expenses", type_="foreignkey")
    op.drop_index(op.f("ix_expenses_trip_id"), table_name="expenses")
    op.drop_column("expenses", "trip_prepaid")
    op.drop_column("expenses", "trip_item_id")
    op.drop_column("expenses", "trip_id")
    op.drop_index(op.f("ix_trip_items_trip_id"), table_name="trip_items")
    op.drop_table("trip_items")
    op.drop_index("ix_trips_user_starts_on", table_name="trips")
    op.drop_table("trips")
