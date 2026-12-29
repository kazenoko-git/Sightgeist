"""Finding the user's own .mid file by the name they said."""
from sightgeist_core import midi


def test_local_matches_words_in_any_order(tmp_path, monkeypatch):
    monkeypatch.setattr(midi.Path, "home", lambda: tmp_path)
    (tmp_path / "Downloads").mkdir()
    for n in ["vivaldi-winter.mid", "a-winter-wonderland-jazz.mid", "rush_e.mid", "notes.txt"]:
        (tmp_path / "Downloads" / n).touch()
    for said in ["Vivaldi's Winter", "Winter by Vivaldi", "vivaldi winter", "Winter"]:
        assert midi.local(said).name == "vivaldi-winter.mid", said
    assert midi.local("Rush E").name == "rush_e.mid"
    assert midi.local("Vivaldi Summer") is None
    assert midi.local("play piano") is None and midi.local("") is None
