"""Web Push's wire format: RFC 8291's encryption and RFC 8292's VAPID token."""

import json

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from shelter_notify.webpush import (
    b64d,
    b64e,
    content_keys,
    encrypt,
    private_key_from,
    vapid_authorization,
)

# RFC 8291, Appendix A.
PLAINTEXT = b64d("V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24")
AS_PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"
AS_PUBLIC = (
    "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"
)
UA_PRIVATE = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"
UA_PUBLIC = (
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
)
SALT = "DGv6ra1nlYgDCS1FRnbzlw"
AUTH = "BTBZMqHH6r4Tts7J_aSIgg"
CEK = "oIhVW04MRdy2XN9CiKLxTg"
NONCE = "4h_95klXJ5E_qnoN"
HEADER = (
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWA"
    "mS6TlzAC8wEqKK6PBru3jl7A8"
)


def test_encryption_matches_rfc_8291s_example() -> None:
    assert PLAINTEXT == b"When I grow up, I want to be a watermelon"
    sender = private_key_from(b64d(AS_PRIVATE))
    cek, nonce = content_keys(sender, b64d(UA_PUBLIC), b64d(AUTH), b64d(SALT))
    assert (b64e(cek), b64e(nonce)) == (CEK, NONCE)

    body = encrypt(PLAINTEXT, b64d(UA_PUBLIC), b64d(AUTH), sender=sender, salt=b64d(SALT))
    header = b64d(HEADER)
    assert len(header) == 86 and body.startswith(header)
    assert b64e(body[21:86]) == AS_PUBLIC

    # The browser's side: its own key, the sender's public key from the header.
    receiver = private_key_from(b64d(UA_PRIVATE))
    peer = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), body[21:86])
    secret = receiver.exchange(ec.ECDH(), peer)
    assert b64e(secret) == "kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs"
    assert AESGCM(cek).decrypt(nonce, body[86:], None) == PLAINTEXT + b"\x02"


def test_vapid_token_is_signed_for_the_push_service() -> None:
    key = ec.generate_private_key(ec.SECP256R1())
    auth = vapid_authorization(
        "https://fcm.googleapis.com/fcm/send/abc", key, "mailto:x@y", now=1000
    )
    token, k = auth.removeprefix("vapid t=").split(", k=")
    head, claims, sig = token.split(".")
    assert json.loads(b64d(claims)) == {
        "aud": "https://fcm.googleapis.com",
        "exp": 1000 + 43200,
        "sub": "mailto:x@y",
    }
    raw = b64d(sig)
    der = encode_dss_signature(int.from_bytes(raw[:32]), int.from_bytes(raw[32:]))
    public = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), b64d(k))
    public.verify(der, f"{head}.{claims}".encode(), ec.ECDSA(hashes.SHA256()))
