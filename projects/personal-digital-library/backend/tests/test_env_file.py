from app.env_file import load_env_file, parse_env_lines


def test_parses_comments_quotes_and_export():
    text = """
# a comment
PDL_ENV=development
export PDL_API_PORT=5000
PDL_SECRET_KEY="quoted value # not a comment"
PDL_CORS_ORIGINS=http://localhost:5173   # trailing comment
EMPTY=
bad line without equals
1BAD=x
"""
    assert parse_env_lines(text) == {
        "PDL_ENV": "development",
        "PDL_API_PORT": "5000",
        "PDL_SECRET_KEY": "quoted value # not a comment",
        "PDL_CORS_ORIGINS": "http://localhost:5173",
        "EMPTY": "",
    }


def test_values_with_equals_signs_survive():
    assert parse_env_lines("URL=postgresql://u:p@h/db?sslmode=require") == {"URL": "postgresql://u:p@h/db?sslmode=require"}


def test_real_environment_wins_over_the_file(tmp_path):
    env_file = tmp_path / ".env"
    env_file.write_text("A=from-file\nB=from-file\n")
    environ = {"A": "from-environment"}
    added = load_env_file(env_file, environ)
    assert environ == {"A": "from-environment", "B": "from-file"}
    assert added == ["B"]


def test_missing_file_is_not_an_error(tmp_path):
    assert load_env_file(tmp_path / "nope.env", {}) == []
