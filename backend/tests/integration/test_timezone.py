from sqlalchemy import text


def test_every_connection_speaks_algiers_time(db):
    """Le serveur de base peut être en UTC (Neon, GitHub) : les heures de l'API ne changent pas."""
    assert db.execute(text("SHOW timezone")).scalar() == "Africa/Algiers"
    db.rollback()
    assert db.execute(text("SHOW timezone")).scalar() == "Africa/Algiers"
