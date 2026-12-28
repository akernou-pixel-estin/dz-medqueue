from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.api import patient, public, staff
from app.config import get_settings
from app.errors import install_error_handlers, too_large
from app.services import medical
from app.services.files import MAX_FILE

MAX_BODY = MAX_FILE + 100_000  # le fichier et son enveloppe


@asynccontextmanager
async def lifespan(_: FastAPI):
    medical.load_in_background()
    yield


def create_app() -> FastAPI:
    app = FastAPI(
        lifespan=lifespan,
        title="DZ-MedQueue",
        version="1.0.0",
        description="File d'attente en temps réel pour cabinets médicaux.",
        # Noms de routes lisibles dans le contrat et dans les types du frontend.
        generate_unique_id_function=lambda route: route.name,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_settings().cors_origins,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
        max_age=3600,
    )

    @app.middleware("http")
    async def limited_size(request: Request, call_next):
        """Un envoi trop gros est refusé avant d'être lu."""
        size = request.headers.get("content-length", "0")
        if size.isdigit() and int(size) > MAX_BODY:
            return too_large()
        return await call_next(request)

    @app.middleware("http")
    async def private_answers(request: Request, call_next):
        """Informations personnelles : aucune réponse ne reste dans un cache."""
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    install_error_handlers(app)
    for module in (public, patient, staff):
        app.include_router(module.router)
    return app


app = create_app()
