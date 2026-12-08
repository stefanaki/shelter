"""Web Push's wire format: a message encrypted for one subscriber (RFC 8291, `aes128gcm`
from RFC 8188) and the sender's VAPID token (RFC 8292)."""

import base64
import hashlib
import hmac
import json
import os
import struct
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

RECORD_SIZE = 4096
# 1-byte RFC 8188 final-record delimiter (0x02) + 16-byte AES-GCM authentication tag.
MAX_PLAINTEXT = RECORD_SIZE - 17
# A VAPID token's lifetime; RFC 8292 allows up to 24 hours.
TOKEN_SECONDS = 12 * 3600


def b64e(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def b64d(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _hmac(key: bytes, data: bytes) -> bytes:
    return hmac.new(key, data, hashlib.sha256).digest()


def raw_public(key: ec.EllipticCurvePublicKey) -> bytes:
    """The uncompressed point, as subscriptions and `applicationServerKey` carry it."""
    return key.public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )


def private_key_from(raw: bytes) -> ec.EllipticCurvePrivateKey:
    return ec.derive_private_key(int.from_bytes(raw, "big"), ec.SECP256R1())


def private_key_raw(key: ec.EllipticCurvePrivateKey) -> bytes:
    return key.private_numbers().private_value.to_bytes(32, "big")


def content_keys(
    sender: ec.EllipticCurvePrivateKey, ua_public: bytes, auth_secret: bytes, salt: bytes
) -> tuple[bytes, bytes]:
    """(CEK, nonce) for one message (RFC 8291 §3.4). HKDF with one output block each:
    extract is HMAC(salt, ikm), expand is HMAC(prk, info || 0x01)."""
    as_public = raw_public(sender.public_key())
    peer = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_public)
    ecdh_secret = sender.exchange(ec.ECDH(), peer)
    prk_key = _hmac(auth_secret, ecdh_secret)
    ikm = _hmac(prk_key, b"WebPush: info\x00" + ua_public + as_public + b"\x01")
    prk = _hmac(salt, ikm)
    cek = _hmac(prk, b"Content-Encoding: aes128gcm\x00\x01")[:16]
    nonce = _hmac(prk, b"Content-Encoding: nonce\x00\x01")[:12]
    return cek, nonce


def encrypt(
    plaintext: bytes,
    ua_public: bytes,
    auth_secret: bytes,
    *,
    sender: ec.EllipticCurvePrivateKey | None = None,
    salt: bytes | None = None,
) -> bytes:
    """One `aes128gcm` record for a subscriber (RFC 8291, RFC 8188 §2). `sender` and `salt`
    are fresh for every message; tests pass RFC 8291's example ones."""
    if len(plaintext) > MAX_PLAINTEXT:
        raise ValueError(f"payload exceeds RFC 8188 single-record limit ({MAX_PLAINTEXT} bytes)")
    sender = sender or ec.generate_private_key(ec.SECP256R1())
    salt = salt or os.urandom(16)
    cek, nonce = content_keys(sender, ua_public, auth_secret, salt)
    record = AESGCM(cek).encrypt(nonce, plaintext + b"\x02", None)  # 0x02: the last record
    as_public = raw_public(sender.public_key())
    header = salt + struct.pack("!I", RECORD_SIZE) + bytes([len(as_public)]) + as_public
    return header + record


def vapid_authorization(
    endpoint: str, key: ec.EllipticCurvePrivateKey, subject: str, now: float
) -> str:
    """`vapid t=<ES256 JWT>, k=<public key>` for the endpoint's push service (RFC 8292)."""
    parts = urlsplit(endpoint)
    claims = {
        "aud": f"{parts.scheme}://{parts.netloc}",
        "exp": int(now + TOKEN_SECONDS),
        "sub": subject,
    }
    header = {"typ": "JWT", "alg": "ES256"}
    signing_input = (
        b64e(json.dumps(header, separators=(",", ":")).encode())
        + "."
        + b64e(json.dumps(claims, separators=(",", ":")).encode())
    )
    r, s = decode_dss_signature(key.sign(signing_input.encode(), ec.ECDSA(hashes.SHA256())))
    signature = r.to_bytes(32, "big") + s.to_bytes(32, "big")
    token = f"{signing_input}.{b64e(signature)}"
    return f"vapid t={token}, k={b64e(raw_public(key.public_key()))}"
