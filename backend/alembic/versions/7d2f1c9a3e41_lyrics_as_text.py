"""store lyrics as text without index

Revision ID: 7d2f1c9a3e41
Revises: 4b8a0efc70ed
Create Date: 2026-12-14

PostgreSQL btree index entries are limited to ~2.7 KB, so indexing the
full lyrics made long lyrics fail on insert.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '7d2f1c9a3e41'
down_revision: Union[str, Sequence[str], None] = '4b8a0efc70ed'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_index(op.f('ix_songs_file_lyric'), table_name='songs', if_exists=True)
    op.alter_column(
        'songs', 'file_lyric',
        existing_type=sa.String(),
        type_=sa.Text(),
        existing_nullable=False,
    )


def downgrade() -> None:
    op.alter_column(
        'songs', 'file_lyric',
        existing_type=sa.Text(),
        type_=sa.String(),
        existing_nullable=False,
    )
    op.create_index(op.f('ix_songs_file_lyric'), 'songs', ['file_lyric'], unique=False)
