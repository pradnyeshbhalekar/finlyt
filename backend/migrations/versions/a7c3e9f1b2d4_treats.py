"""treats: a payback can be a treat instead of money, and a debt can be settled by a treat

Revision ID: a7c3e9f1b2d4
Revises: f2a9c4d7e1b3
Create Date: 2026-12-12 12:00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "a7c3e9f1b2d4"
down_revision: Union[str, Sequence[str], None] = "f2a9c4d7e1b3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_constraint(op.f("ck_settlements_method"), "settlements", type_="check")
    op.create_check_constraint(
        op.f("ck_settlements_method"), "settlements", "method IN ('txn', 'cash', 'import', 'treat')"
    )
    op.add_column("debts", sa.Column("settled_by", sa.String(length=8), nullable=True))


def downgrade() -> None:
    op.drop_column("debts", "settled_by")
    op.execute("DELETE FROM settlements WHERE method = 'treat'")
    op.drop_constraint(op.f("ck_settlements_method"), "settlements", type_="check")
    op.create_check_constraint(op.f("ck_settlements_method"), "settlements", "method IN ('txn', 'cash', 'import')")
