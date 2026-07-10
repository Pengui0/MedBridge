"""
Unit tests for auth and security utilities.
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

import pytest
from backend.core.security import hash_password, verify_password


class TestPasswordHashing:
    def test_hash_is_not_plaintext(self):
        hashed = hash_password("mysecretpassword")
        assert hashed != "mysecretpassword"

    def test_correct_password_verifies(self):
        hashed = hash_password("correct-horse-battery-staple")
        assert verify_password("correct-horse-battery-staple", hashed) is True

    def test_wrong_password_fails(self):
        hashed = hash_password("correct-horse-battery-staple")
        assert verify_password("wrong-password", hashed) is False

    def test_empty_password_hashes(self):
        hashed = hash_password("")
        assert isinstance(hashed, str)
        assert len(hashed) > 10

    def test_hash_is_bcrypt_format(self):
        hashed = hash_password("testpassword123")
        assert hashed.startswith("$2")  # bcrypt hash prefix

    def test_different_inputs_produce_different_hashes(self):
        h1 = hash_password("passwordA")
        h2 = hash_password("passwordB")
        assert h1 != h2

    def test_same_input_produces_different_hashes(self):
        # bcrypt uses random salt — same input should NOT produce same hash
        h1 = hash_password("samepassword")
        h2 = hash_password("samepassword")
        assert h1 != h2
        # But both should verify
        assert verify_password("samepassword", h1) is True
        assert verify_password("samepassword", h2) is True
