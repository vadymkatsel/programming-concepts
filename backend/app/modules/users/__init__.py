"""Users & allowed emails vertical slice (/api/v1/users, /api/v1/allowed-emails)."""

from app.modules.users.router import router

__all__ = ["router"]
