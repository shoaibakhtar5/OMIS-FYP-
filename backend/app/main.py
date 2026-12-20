"""FastAPI application entry point (CMP-03, CI-02, CI-08, NFR-SEC-06)."""

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import Settings, get_settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging
from app.routers import health


def create_app(settings_override: Settings | None = None) -> FastAPI:
    """Construct and configure the FastAPI application."""
    settings = settings_override or get_settings()
    configure_logging(settings.log_level)

    app = FastAPI(
        title="OMIS Backend API",
        version="1.0.0",
        description=(
            "Organizational Meeting Intelligence System (OMIS) REST API. "
            "Implements SDS v1.1 (WP B-01: authentication, RBAC, user management, "
            "organization settings, and audit logging)."
        ),
        openapi_url=f"{settings.api_v1_prefix}/openapi.json",
        docs_url=f"{settings.api_v1_prefix}/docs",
        redoc_url=f"{settings.api_v1_prefix}/redoc",
    )

    # CORS restricted to configured frontend origins (CI-08)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Accept"],
    )

    @app.middleware("http")
    async def add_security_headers(request: Request, call_next) -> Response:
        response: Response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        if not request.url.path.endswith(("/docs", "/redoc")):
            response.headers.setdefault(
                "Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"
            )
        if settings.environment == "production":
            response.headers.setdefault(
                "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
            )
        return response

    register_exception_handlers(app)
    app.include_router(health.router)
    app.include_router(health.router, prefix=settings.api_v1_prefix)

    from app.routers import analysis as analysis_router
    from app.routers import auth as auth_router
    from app.routers import dashboard as dashboard_router
    from app.routers import live as live_router
    from app.routers import meetings as meetings_router
    from app.routers import notifications as notifications_router
    from app.routers import organization as org_router
    from app.routers import platform as platform_router
    from app.routers import recordings as recordings_router
    from app.routers import search as search_router
    from app.routers import tasks as tasks_router
    from app.routers import transcripts as transcripts_router
    from app.routers import users as users_router

    app.include_router(auth_router.router, prefix=settings.api_v1_prefix)
    app.include_router(users_router.router, prefix=settings.api_v1_prefix)
    app.include_router(org_router.router, prefix=settings.api_v1_prefix)
    app.include_router(meetings_router.router, prefix=settings.api_v1_prefix)
    app.include_router(recordings_router.router, prefix=settings.api_v1_prefix)
    app.include_router(transcripts_router.router, prefix=settings.api_v1_prefix)
    app.include_router(platform_router.router, prefix=settings.api_v1_prefix)
    app.include_router(analysis_router.router, prefix=settings.api_v1_prefix)
    app.include_router(dashboard_router.router, prefix=settings.api_v1_prefix)
    app.include_router(tasks_router.meeting_tasks_router, prefix=settings.api_v1_prefix)
    app.include_router(tasks_router.router, prefix=settings.api_v1_prefix)
    app.include_router(live_router.router, prefix=settings.api_v1_prefix)
    app.include_router(search_router.router, prefix=settings.api_v1_prefix)
    app.include_router(notifications_router.router, prefix=settings.api_v1_prefix)

    return app


app = create_app()
