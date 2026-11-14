"""Encryption compatible with VoTT's ``src/common/crypto.ts`` (crypto-js).

VoTT encrypts the connection settings (folder paths) inside the ``.vott`` file
with a per-project *security token*: a random 32-byte key, base64-encoded,
stored in the VoTT app settings under the token name written in the project.

Algorithm: AES-256-CBC with PKCS7 padding. VoTT generates a 24-byte IV, but
AES blocks are 16 bytes, so crypto-js only uses the first 16; all 24 are stored.
Payload = base64( JSON {"ciphertext": hex, "iv": hex} ).
"""

import base64
import json
import os
from typing import Any

from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes


def generate_key(size: int = 32) -> str:
    return base64.b64encode(os.urandom(size)).decode("ascii")


def encrypt(message: str, secret: str, iv: bytes | None = None) -> str:
    iv = iv if iv is not None else os.urandom(24)
    padder = padding.PKCS7(128).padder()
    data = padder.update(message.encode("utf-8")) + padder.finalize()
    enc = Cipher(algorithms.AES(base64.b64decode(secret)), modes.CBC(iv[:16])).encryptor()
    ciphertext = enc.update(data) + enc.finalize()
    payload = json.dumps({"ciphertext": ciphertext.hex(), "iv": iv.hex()}, separators=(",", ":"))
    return base64.b64encode(payload.encode("utf-8")).decode("ascii")


def decrypt(payload: str, secret: str) -> str:
    try:
        params = json.loads(base64.b64decode(payload))
        iv = bytes.fromhex(params["iv"])
        dec = Cipher(algorithms.AES(base64.b64decode(secret)), modes.CBC(iv[:16])).decryptor()
        data = dec.update(bytes.fromhex(params["ciphertext"])) + dec.finalize()
        unpadder = padding.PKCS7(128).unpadder()
        return (unpadder.update(data) + unpadder.finalize()).decode("utf-8")
    except Exception as e:  # wrong key -> bad padding or invalid utf-8
        raise ValueError(f"Error decrypting data - {e}") from e


def encrypt_object(obj: Any, secret: str) -> str:
    return encrypt(json.dumps(obj, separators=(",", ":"), ensure_ascii=False), secret)


def decrypt_object(payload: str, secret: str) -> Any:
    return json.loads(decrypt(payload, secret))
