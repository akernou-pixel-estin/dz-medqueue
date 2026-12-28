"""Une seule forme d'erreur pour toute l'API : {"error": {"code", "message"}}."""

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.domain.state_machine import IllegalTransition


class AppError(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status, self.code, self.message = status, code, message
        super().__init__(message)


def not_found(what: str, message: str) -> AppError:
    return AppError(404, f"{what}_NOT_FOUND", message)


def conflict(code: str, message: str) -> AppError:
    return AppError(409, code, message)


def forbidden(message: str = "Vous n'avez pas accès à cette action.") -> AppError:
    return AppError(403, "FORBIDDEN", message)


def _response(status: int, code: str, message: str, **extra) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message, **extra}}, status)


def too_large() -> JSONResponse:
    return _response(413, "FILE_TOO_LARGE", "Ce fichier est trop lourd.")


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def app_error(_: Request, e: AppError):
        response = _response(e.status, e.code, e.message)
        if e.status == 401:
            response.headers["WWW-Authenticate"] = "Bearer"
        return response

    @app.exception_handler(IllegalTransition)
    async def illegal_transition(_: Request, e: IllegalTransition):
        return _response(409, "ILLEGAL_TRANSITION", str(e))

    @app.exception_handler(RequestValidationError)
    async def validation(_: Request, e: RequestValidationError):
        fields = {
            ".".join(str(p) for p in err["loc"][1:]) or "body": err["msg"] for err in e.errors()
        }
        return _response(
            422, "VALIDATION_ERROR", "Certaines informations sont invalides.", fields=fields
        )

    @app.exception_handler(HTTPException)
    async def http_error(_: Request, e: HTTPException):
        return _response(e.status_code, f"HTTP_{e.status_code}", str(e.detail))
