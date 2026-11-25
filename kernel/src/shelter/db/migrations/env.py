"""Alembic environment. Runs on a sync engine; the hub calls it in a thread."""

from alembic import context
from sqlalchemy import create_engine, pool

from shelter.db.tables import Base

url = context.config.get_main_option("sqlalchemy.url")
if not url:
    raise RuntimeError("set sqlalchemy.url (shelter.db.database._migrate does)")

engine = create_engine(url, poolclass=pool.NullPool)
with engine.connect() as connection:
    # SQLite cannot ALTER most things; batch mode rebuilds tables.
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        render_as_batch=True,
    )
    with context.begin_transaction():
        context.run_migrations()
engine.dispose()
