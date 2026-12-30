"""Symmetric Fernet encryption helpers for opt-in Moodle token storage.

Security invariant: NEVER include encryption keys, plaintext secrets, or ciphertexts
in logs, exception messages, or AppError details.
"""

from cryptography.fernet import Fernet, InvalidToken
from fastapi import status

from app.infra.errors import AppError, ErrorCode


def _build_fernet(key: str) -> Fernet:
    raw_key = key.strip()
    if not raw_key:
        raise AppError(
            code=ErrorCode.INTERNAL_SERVER_ERROR,
            message="Server-side Moodle token storage is not configured.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    try:
        return Fernet(raw_key.encode("utf-8"))
    except (ValueError, TypeError) as exc:
        raise AppError(
            code=ErrorCode.INTERNAL_SERVER_ERROR,
            message="Server-side Moodle token storage is not configured.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        ) from exc


def is_encryption_configured(key: str) -> bool:
    """Return True when a valid Fernet key is present in server settings."""
    raw_key = key.strip()
    if not raw_key:
        return False
    try:
        Fernet(raw_key.encode("utf-8"))
    except (ValueError, TypeError):
        return False
    return True


def encrypt_secret(plaintext: str, key: str) -> str:
    """Encrypt a plaintext secret using Fernet (AES-128-CBC + HMAC-SHA256)."""
    fernet = _build_fernet(key)
    return fernet.encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_secret(ciphertext: str, key: str) -> str:
    """Decrypt a Fernet ciphertext; raises 424 if the stored token cannot be decrypted."""
    fernet = _build_fernet(key)
    try:
        return fernet.decrypt(ciphertext.encode("utf-8")).decode("utf-8")
    except (InvalidToken, ValueError, TypeError) as exc:
        raise AppError(
            code=ErrorCode.MOODLE_TOKEN_REQUIRED,
            message="Stored Moodle token could not be decrypted. Please save it again.",
            status_code=status.HTTP_424_FAILED_DEPENDENCY,
        ) from exc
