from sightgeist_core import safety as S

H = S.HIDDEN


def test_known_keys_hidden():
    for k in ["ghp_" + "a" * 36, "sk-proj-" + "b" * 40, "sk-ant-" + "c" * 40, "AKIA" + "A" * 16,
              "AIza" + "d" * 35, "xoxb-1234567890-abcdef", "hf_" + "e" * 34,
              "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop"]:
        assert S.redact(f"key {k} here") == f"key {H} here", k


def test_env_lines_and_plain_words():
    assert S.redact("SARVAM_API_KEY=abc123def456") == f"SARVAM_API_KEY={H}"
    assert S.redact('export GITHUB_TOKEN="zzzzzzzzzz"') == f'export GITHUB_TOKEN="{H}"'
    assert S.redact("password: hunter22") == f"password: {H}"
    assert S.redact('{"apiKey": "abcdefghij"}') == f'{{"apiKey": "{H}"}}'
    assert S.redact("Authorization: Bearer abcdefghijklmnopqrstu") == f"Authorization: Bearer {H}"
    assert S.redact("postgres://admin:s3cretpw@db:5432/x") == f"postgres://admin:{H}@db:5432/x"
    k = "-----BEGIN PRIVATE KEY-----\nMIIabc\n-----END PRIVATE KEY-----"
    assert S.redact(k) == H


def test_ordinary_text_untouched():
    for t in ["AUTHOR=Ivan", "PWD=/Users/me/project", "My monkey eats bananas", "key: Enter to send",
              "Q3 revenue grew 14% to ₹61.7 crore", "https://sightgeist.wingit.tech/app?x=1",
              "commit 9e4d2a4b3c", "तुम क्या-क्या कर सकते हो?", "Click Q3 Regional Sales Review"]:
        assert S.redact(t) == t, t


def test_messages_copy_and_tool_calls():
    msgs = [{"role": "user", "content": "SECRET_KEY=abcdefgh"},
            {"role": "user", "content": [{"type": "text", "text": "ghp_" + "a" * 36},
                                         {"type": "image_url", "image_url": {"url": "data:x"}}]},
            {"role": "assistant", "content": "", "tool_calls": [
                {"id": "1", "type": "function", "function": {"name": "type_text",
                                                             "arguments": '{"text": "TOKEN=abcdefgh"}'}}]}]
    out = S.redact_messages(msgs)
    assert out[0]["content"] == f"SECRET_KEY={H}" and msgs[0]["content"] == "SECRET_KEY=abcdefgh"
    assert out[1]["content"][0]["text"] == H and out[1]["content"][1]["type"] == "image_url"
    assert H in out[2]["tool_calls"][0]["function"]["arguments"]


def test_secret_window():
    assert S.secret_window("1Password", "Vault")
    assert S.secret_window("Code", ".env — Sightgeist")
    assert S.secret_window("Zed", "id_rsa")
    assert S.secret_window("Chrome", "Docs", "OPENAI_API_KEY=sk-" + "x" * 30)
    assert S.secret_window("Chrome", "Q3 Regional Sales Review", "Revenue grew") is None
    assert S.secret_window("Code", "environment.ts") is None
