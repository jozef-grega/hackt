from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, JSONResponse

from app.api import (routes_advice, routes_dashboard, routes_instruments, routes_portfolio, routes_settings,
                     routes_signals)
from app.config import REPO_ROOT
from app.data.fx import FxMissing
from app.portfolio.lots import OversellError

app = FastAPI(title="Investment Advisor")
# DNS-rebinding guard: only answer requests addressed to this machine ("testserver" is TestClient).
ALLOWED_HOSTS = ["127.0.0.1", "localhost", "testserver"]
app.add_middleware(TrustedHostMiddleware, allowed_hosts=ALLOWED_HOSTS)


@app.exception_handler(OversellError)
def _oversell(_: Request, exc: OversellError) -> JSONResponse:
    return JSONResponse({"detail": str(exc)}, status_code=422)


@app.exception_handler(FxMissing)
def _fx_missing(_: Request, exc: FxMissing) -> JSONResponse:
    return JSONResponse(
        {"detail": f"Missing FX rate ({exc}). Refresh data or check the trade currency."}, status_code=422)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


for _module in (routes_advice, routes_dashboard, routes_instruments, routes_signals, routes_portfolio, routes_settings):
    app.include_router(_module.router, prefix="/api")


def mount_spa(target: FastAPI, dist: Path) -> None:
    """Serve the built frontend; unknown non-API paths fall back to index.html."""
    root = dist.resolve()

    @target.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(404, "Not Found")
        candidate = (root / full_path).resolve()
        if full_path and candidate.is_file() and candidate.is_relative_to(root):
            return FileResponse(candidate)
        return FileResponse(root / "index.html")


_DIST = REPO_ROOT / "frontend" / "dist"
if _DIST.is_dir():
    mount_spa(app, _DIST)
