from collections.abc import Iterator
from functools import lru_cache

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session

from app.config import get_settings


class Base(DeclarativeBase):
    pass


@lru_cache
def get_engine() -> Engine:
    # pool_pre_ping : Neon met la base en veille, une connexion ancienne peut être morte.
    engine = create_engine(get_settings().database_url, pool_pre_ping=True, pool_size=5)
    event.listen(engine, "connect", _use_algiers_time)
    return engine


def _use_algiers_time(connection, _record) -> None:
    # Neon est en UTC : sans cela, une même heure s'écrirait de deux façons dans l'API.
    connection.execute("SET TIME ZONE 'Africa/Algiers'")
    connection.commit()


def get_session() -> Iterator[Session]:
    with Session(get_engine(), expire_on_commit=False) as session:
        yield session
