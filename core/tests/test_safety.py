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


def test_code_and_form_labels_untouched():
    for t in ["password: required", "Password: Forgot your password?", "password = input('Enter password: ')",
              "const password = req.body.password;", "apiKey: config.apiKey", "self.api_key = api_key",
              "secret = os.environ['X']", "TOKEN_LIMIT = 200000", "PRIMARY_KEY = user_id", "SARVAM_API_KEY=your_key_here",
              "Password: ••••••••", "Your password is incorrect", "The password is stored safely",
              "password is required to continue", "KEYBOARD: english", "AUTHENTICATION=required",
              "CREDENTIALS: Managed by admin", "Bearer authentication-scheme-overview",
              "550e8400-e29b-41d4-a716-446655440000", "पासवर्ड क्या है", "git@github.com:Org/repo.git",
              '"client_secret": csecret, "code": c', 'f(secret=clientsecret)', 'GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";',
              '"secret": "SLACK_CLIENT_SECRET"']:
        assert S.redact(t) == t, t


def test_more_key_shapes():
    keys = ["sk_abcd1234_" + "A1b2" * 6, "sk_" + "a1b2" * 12, "ASIA" + "ABCD1234ABCD1234", "tvly-" + "a1B2" * 8,
            "npm_" + "a1B2" * 9, "GOCSPX-" + "a1B2" * 6, "SG." + "a" * 22 + "." + "b" * 43]
    for k in keys:
        assert S.redact(f"key {k} here") == f"key {H} here", k
    for t in ["aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "DB_PASS=hunter2222",
              "db_password: Tr0ub4dor&3", "PASSWORD = 'p@ss#word,123'", "api-subscription-key: abcd1234efgh"]:
        assert H in S.redact(t), t


def test_secret_window_titles():
    for title in [".env", "● .env.local - site - Visual Studio Code", "vim /srv/app/.env", "server.pem — Zed",
                  "credentials.json — Code", "release.keystore"]:
        assert S.secret_window("Code", title), title
    for title in ["How to use .env files - Google Search", "Sightgeist — .env.example", "Forgot credentials? - Login",
                  "Press the .key binding", "keystore — Android Studio", "AWS credentials guide - Chrome",
                  "id_rsa.pub"]:
        assert S.secret_window("Chrome", title) is None, title
    assert S.secret_window("Keynote", "Pitch deck.key") is None


def test_redact_data_reaches_nested_strings():
    out = S.redact_data({"request": "TOKEN=abcdefgh", "steps": ["ghp_" + "a" * 36], "n": 3})
    assert out == {"request": f"TOKEN={H}", "steps": [H], "n": 3}
