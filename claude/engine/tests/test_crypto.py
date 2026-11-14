import base64
import json

import pytest

from prolabeller.vott.crypto import decrypt, decrypt_object, encrypt, encrypt_object, generate_key

# Produced by crypto-js 4 exactly as VoTT's src/common/crypto.ts does (fixed IV for reproducibility).
SECRET = "q2WvJ0mXnU8s7cYbHkR1tLpE4aZ9dF3gV6wB5yN0oQI="
MESSAGE = '{"folderPath":"/Users/test/Video input AENEAS · 1"}'
PAYLOAD = (
    "eyJjaXBoZXJ0ZXh0IjoiMDdiY2QzZTMyZmRlNTdlZDFkZTIwMzkwYzM1ODgxODlhMjllZTk3ZmQ2NWMyZGEzMDk5MzZj"
    "MWE3ZTY1MmU4NzMwM2UzNTY1NTUyOTkzYWQ5MTU1MDBkMTVjMDA3ZGIwZDUwYWViYjA0NjEwNmUzYzhlNzk5OTQ4Zjc0"
    "NGNhYTUiLCJpdiI6IjAwMTEyMjMzNDQ1NTY2Nzc4ODk5YWFiYmNjZGRlZWZmMDAxMTIyMzM0NDU1NjY3NyJ9"
)


def test_decrypts_payload_made_by_crypto_js():
    assert decrypt(PAYLOAD, SECRET) == MESSAGE


def test_encrypt_reproduces_crypto_js_with_same_iv():
    iv = bytes.fromhex("00112233445566778899aabbccddeeff0011223344556677")
    assert encrypt(MESSAGE, SECRET, iv=iv) == PAYLOAD


def test_roundtrip_with_random_iv_of_24_bytes():
    key = generate_key()
    assert len(base64.b64decode(key)) == 32
    payload = encrypt("hello", key)
    assert len(json.loads(base64.b64decode(payload))["iv"]) == 48
    assert decrypt(payload, key) == "hello"


def test_object_helpers_use_compact_json_like_js():
    key = generate_key()
    obj = {"folderPath": "/a b"}
    assert decrypt(encrypt_object(obj, key), key) == '{"folderPath":"/a b"}'
    assert decrypt_object(encrypt_object(obj, key), key) == obj


def test_wrong_key_raises():
    with pytest.raises(ValueError):
        decrypt(PAYLOAD, generate_key())
