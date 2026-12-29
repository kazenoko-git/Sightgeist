"""The screenshot guard: what stops a picture of a secret from being taken."""
import pytest

from sightgeist_core import vision


def test_capture_is_refused_before_any_picture(monkeypatch):
    monkeypatch.setattr(vision, "guard", lambda: "a key is showing")
    monkeypatch.setattr(vision, "_grab_mac", lambda r: pytest.fail("took a screenshot"))
    monkeypatch.setattr(vision, "_grab_windows", lambda r, s: pytest.fail("took a screenshot"))
    with pytest.raises(vision.SecretOnScreen):
        vision.capture(None, (100, 100))
