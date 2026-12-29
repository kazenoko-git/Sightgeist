"""Where a background job runs, and the CSV saved from a server answer. No network."""
import asyncio

import pytest

from sightgeist_core import account, background as B, prefs


@pytest.fixture
def setting(monkeypatch):
    def set_(choice="auto", signed=True):
        monkeypatch.setattr(prefs, "load", lambda: {"background": choice})
        monkeypatch.setattr(account, "signed_in", lambda: signed)
    return set_


def test_auto_sends_files_and_code_to_cowork(setting):
    setting()
    for t in ["make a PDF of it", "compare them in a spreadsheet", "write a python script", "draw two charts",
              "calculate the EMI"]:
        assert B.route(t) == "cowork", t
    for t in ["best laptops under ₹80k", "find the pin code of Indiranagar", "dress code at Indian temples",
              "how to file my ITR this year", "research the Chartered Accountant syllabus"]:
        assert B.route(t) == "servers", t


def test_setting_and_sign_in_decide(setting):
    setting("servers")
    assert B.route("make a PDF") == "servers"
    setting("cowork")
    assert B.route("best laptops") == "cowork"
    setting("auto", signed=False)
    assert B.route("best laptops") == "cowork"


def test_first_table_saved_as_csv(tmp_path, monkeypatch):
    monkeypatch.setattr(B, "OUT", tmp_path)
    text = ("Here:\n\n| Laptop | Price |\n|---|---:|\n| **A** | ₹70,000 |\n| [B](https://b.in) | ₹75,000 |\n\n"
            "Sources:\n| Other | Table |\n|--|--|\n| x | y |")
    [path] = B._save_table(text, "लैपटॉप की कीमत: a/b")
    assert path.parent == tmp_path and path.name == "लैपटॉप की कीमत ab.csv"
    assert path.read_text(encoding="utf-8-sig").splitlines() == ["Laptop,Price", 'A,"₹70,000"', 'B,"₹75,000"']
    [again] = B._save_table(text, "लैपटॉप की कीमत: a/b")
    assert again != path and path.exists()
    assert B._save_table("no table here | at all", "x") == []


def test_a_dropped_poll_does_not_fail_the_job(monkeypatch):
    answers = [{"id": 1}, OSError("reset"), {"state": "running"}, {"state": "done", "result": "ok"}]

    async def call(*_a, **_k):
        a = answers.pop(0)
        if isinstance(a, Exception):
            raise a
        return a

    async def no_wait(_s):
        pass

    monkeypatch.setattr(account, "_call", call)
    monkeypatch.setattr(B.asyncio, "sleep", no_wait)
    assert asyncio.run(B._run_server("research", "t")) == ("ok", [])
