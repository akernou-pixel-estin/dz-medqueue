import threading
import time
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError

from app.config import get_settings
from app.errors import AppError

_hasher = PasswordHasher()
_DUMMY_HASH = _hasher.hash("compte-inexistant")


# Un hachage argon2 prend 64 Mio : deux à la fois au plus, pour tenir sur l'offre gratuite.
_slots = threading.BoundedSemaphore(2)


def hash_password(password: str) -> str:
    with _slots:
        return _hasher.hash(password)


def verify_password(password: str, hashed: str | None) -> bool:
    """Sans compte, on vérifie un faux hachage : la durée ne révèle pas si l'email existe."""
    try:
        with _slots:
            return _hasher.verify(hashed or _DUMMY_HASH, password) and hashed is not None
    except (VerifyMismatchError, InvalidHashError):
        return False


def create_token(user_id: int) -> str:
    s = get_settings()
    now = datetime.now(UTC)
    claims = {"sub": str(user_id), "iat": now, "exp": now + timedelta(minutes=s.jwt_minutes)}
    return jwt.encode(claims, s.jwt_secret, algorithm="HS256")


def read_token(token: str) -> tuple[int, datetime]:
    """Compte, et date de création de la session."""
    try:
        claims = jwt.decode(
            token,
            get_settings().jwt_secret,
            algorithms=["HS256"],
            options={"require": ["exp", "iat", "sub"]},
        )
        return int(claims["sub"]), datetime.fromtimestamp(claims["iat"], UTC)
    except (jwt.InvalidTokenError, ValueError, TypeError) as e:
        raise AppError(401, "UNAUTHENTICATED", "Session expirée. Reconnectez-vous.") from e


class RateLimiter:
    """Freine les essais répétés. En mémoire : suffisant pour une seule instance."""

    def __init__(self, window_seconds: int = 60):
        self.window = window_seconds
        self._hits: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def take(self, limits: dict[str, int]) -> None:
        """Compte l'essai avant le calcul lent : des essais simultanés sont comptés aussi."""
        now = time.monotonic()
        with self._lock:
            if len(self._hits) > 10_000:
                self._hits.clear()
            recent = {
                key: [t for t in self._hits.get(key, []) if t > now - self.window] for key in limits
            }
            if any(len(recent[key]) >= limit for key, limit in limits.items()):
                raise AppError(
                    429, "TOO_MANY_ATTEMPTS", "Trop d'essais. Réessayez dans une minute."
                )
            for key, hits in recent.items():
                self._hits[key] = [*hits, now]

    def forgive(self, *keys: str) -> None:
        """Connexion réussie : l'essai ne compte plus."""
        with self._lock:
            for key in keys:
                if self._hits.get(key):
                    self._hits[key].pop()


limiter = RateLimiter()
