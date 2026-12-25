from collections.abc import Iterator
from functools import lru_cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.config import get_settings
from app.timing import track_queries


@lru_cache
def get_engine() -> Engine:
    # pool_pre_ping: Neon suspends idle computes, so stale connections are common.
    # hide_parameters: a failed query's error, which ends up in the logs, would list its values
    # (email addresses among them).
    engine = create_engine(get_settings().sqlalchemy_url, pool_pre_ping=True, hide_parameters=True)
    track_queries(engine)
    return engine


def get_db() -> Iterator[Session]:
    with sessionmaker(bind=get_engine(), expire_on_commit=False)() as session:
        yield session
