"""Local-only hardening: Host allow-list (DNS rebinding) + Origin check + custom header for state changes (CSRF)."""
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse

from app import config
from app.api.common import error_body

UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}


class LocalGuardMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        host = (request.headers.get("host") or "").rsplit(":", 1)[0].strip("[]")
        if host not in config.ALLOWED_HOSTS:
            return JSONResponse(error_body("FORBIDDEN_HOST", "허용되지 않은 Host입니다."), status_code=403)
        if request.method in UNSAFE and request.url.path.startswith("/api/"):
            origin = request.headers.get("origin")
            if origin and origin not in config.ALLOWED_ORIGINS:
                return JSONResponse(error_body("FORBIDDEN_ORIGIN", "허용되지 않은 출처의 요청입니다."), status_code=403)
            if request.headers.get(config.CSRF_HEADER) != "1":
                return JSONResponse(error_body("CSRF_HEADER_MISSING", "요청 헤더가 올바르지 않습니다."), status_code=403)
        return await call_next(request)
