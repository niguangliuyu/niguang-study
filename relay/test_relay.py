import hashlib
import io
import json
import pathlib
import sqlite3
import sys
import zipfile
import pytest
from fastapi.testclient import TestClient
from relay.app import create_app

ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'plugin/skills/codexview/scripts'
sys.path.insert(0, str(SCRIPTS))
from pack import package
from export_reply import export
import client as sender_client


@pytest.fixture
def service(tmp_path):
    with TestClient(create_app(tmp_path, testing=True)) as client:
        yield client, tmp_path


def register(client, name):
    response = client.post('/v1/auth/register', json={'username': name, 'password': 'Strong-test-pass_293!'})
    assert response.status_code == 200, response.text
    data = response.json()
    return data, {'Authorization': 'Bearer ' + data['token']}


def pair(client, writer, receiver, receiver_auth, label='我的手机'):
    code = client.post('/v1/pair-code', headers=receiver_auth).json()['pairing_code']
    response = client.post('/v1/recipients', headers=writer, json={'receiver_id': receiver['user_id'], 'pairing_code': code, 'label': label})
    assert response.status_code == 200, response.text
    return code


def send(client, writer, data=None):
    data = data or package('完整回答', '## 正文\n\n**保留格式** $x^2$')
    return client.post('/v1/files', headers={**writer, 'Idempotency-Key': hashlib.sha256(data).hexdigest()}, content=data)


def test_multiple_receivers_and_object_level_access(service):
    client, _ = service
    sender, writer = register(client, 'sender')
    first, auth_a = register(client, 'phone_a')
    second, auth_b = register(client, 'phone_b')
    stranger, auth_c = register(client, 'outsider')
    pair(client, writer, first, auth_a)
    pair(client, writer, second, auth_b)
    data = package('完整回答', '## 原始正文\n\n**这是发给两台手机的文件。**')
    uploaded = send(client, writer, data)
    assert uploaded.status_code == 200, uploaded.text
    result = uploaded.json()
    assert set(result['recipients']) == {first['user_id'], second['user_id']}
    for auth in (auth_a, auth_b):
        inbox = client.get('/v1/inbox', headers=auth).json()['files']
        assert len(inbox) == 1
        assert client.get('/v1/files/' + result['file_id'] + '/content', headers=auth).content == data
    assert client.get('/v1/inbox', headers=auth_c).json()['files'] == []
    assert client.get('/v1/files/' + result['file_id'] + '/content', headers=auth_c).status_code == 404
    assert client.get('/v1/files/' + result['file_id'] + '/content').status_code == 401
    assert client.delete('/v1/files/' + result['file_id'], headers=auth_c).status_code == 404


def test_revocation_repair_and_idempotent_resend(service):
    client, _ = service
    _, writer = register(client, 'sender')
    receiver, auth = register(client, 'phone')
    pair(client, writer, receiver, auth)
    data = package('回答', '不应默默恢复历史权限')
    first = send(client, writer, data).json()
    assert send(client, writer, data).json()['file_id'] == first['file_id']
    assert client.delete('/v1/recipients/' + receiver['user_id'], headers=writer).status_code == 200
    assert client.get('/v1/inbox', headers=auth).json()['files'] == []
    assert client.get(f"/v1/files/{first['file_id']}/content", headers=auth).status_code == 404
    pair(client, writer, receiver, auth)
    assert client.get('/v1/inbox', headers=auth).json()['files'] == []
    assert send(client, writer, data).json()['file_id'] == first['file_id']
    assert len(client.get('/v1/inbox', headers=auth).json()['files']) == 1
    assert client.delete('/v1/files/' + first['file_id'], headers=writer).status_code == 200
    assert client.get(f"/v1/files/{first['file_id']}/content", headers=auth).status_code == 404


def test_pairing_code_cannot_be_reused_or_just_guessed_from_id(service):
    client, _ = service
    _, writer = register(client, 'sender')
    receiver, auth = register(client, 'phone')
    wrong = client.post('/v1/recipients', headers=writer, json={'receiver_id': receiver['user_id'], 'pairing_code': 'incorrect-code'})
    assert wrong.status_code == 400
    code = pair(client, writer, receiver, auth)
    assert client.post('/v1/recipients', headers=writer, json={'receiver_id': receiver['user_id'], 'pairing_code': code}).status_code == 400
    assert client.get('/v1/recipients', headers=auth).json()['recipients'] == []


def test_passwords_and_tokens_are_not_stored_in_plaintext_and_logout_revokes(service):
    client, root = service
    account, auth = register(client, 'owner')
    with sqlite3.connect(root / 'relay.sqlite3') as db:
        assert db.execute('SELECT password FROM users').fetchone()[0].startswith('$argon2id$')
        assert db.execute('SELECT hash FROM sessions').fetchone()[0] != account['token']
    assert client.post('/v1/auth/login', json={'username': 'owner', 'password': 'incorrect-pass-293!'}).status_code == 401
    assert client.get('/v1/me', headers=auth).status_code == 200
    assert client.post('/v1/auth/logout', headers=auth).status_code == 200
    assert client.get('/v1/me', headers=auth).status_code == 401


def test_upload_requires_pairing_and_valid_archive(service):
    client, _ = service
    _, writer = register(client, 'sender')
    assert send(client, writer).status_code == 409
    receiver, auth = register(client, 'phone')
    pair(client, writer, receiver, auth)
    assert send(client, writer, b'not a zip').status_code == 400
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w') as z:
        z.writestr('../escape.pdf', b'bad')
    assert send(client, writer, buffer.getvalue()).status_code == 400
    data = package('校验', '完整内容')
    assert client.post('/v1/files', headers={**writer, 'Idempotency-Key': '0' * 64}, content=data).status_code == 400


def test_skill_export_preserves_body_rewrites_assets_and_keeps_private_files_out(tmp_path):
    image = tmp_path / '阅读图.svg'
    image.write_text('<svg xmlns="http://www.w3.org/2000/svg"/>', encoding='utf-8')
    private = tmp_path / 'secret.json'
    private.write_text('PRIVATE-TOKEN-SHOULD-NOT-LEAK')
    markdown = tmp_path / 'reply.md'
    markdown.write_text(f'## 完整主体\n\n**粗体** $x$\n\n![图](<{image.as_posix()}>)\n', encoding='utf-8')
    output = export(markdown, '真实最终回复', [str(image)], tmp_path / 'reply.codexview')
    with zipfile.ZipFile(output) as archive:
        assert set(archive.namelist()) == {'manifest.json', 'content.md', 'assets/阅读图.svg'}
        body = archive.read('content.md').decode()
        assert '完整主体' in body and '**粗体** $x$' in body
        assert 'assets/阅读图.svg' in body and str(tmp_path) not in body
        assert b'PRIVATE-TOKEN' not in output.read_bytes()


@pytest.mark.skipif(sys.platform != 'win32', reason='Windows DPAPI integration')
def test_desktop_secret_is_windows_protected(tmp_path, monkeypatch):
    monkeypatch.setenv('LOCALAPPDATA', str(tmp_path))
    sender_client.save_config({'server': 'https://sync.example.com', 'token': 'SECRET-TEST-TOKEN', 'user_id': 'CV-EXAMPLE', 'recipients': []})
    assert 'SECRET-TEST-TOKEN' not in sender_client.config_path().read_text(encoding='utf-8')
    assert sender_client.load_config()['token'] == 'SECRET-TEST-TOKEN'


@pytest.mark.parametrize("language, heading, failure", [
    ("zh", "随附文件", "标题"),
    ("en", "Attachments", "Title"),
])
def test_localized_export(tmp_path, monkeypatch, language, heading, failure):
    monkeypatch.setenv("CODEXVIEW_LANG", language)
    source = tmp_path / "notes.md"
    source.write_text("资料库 / Library $x$", encoding="utf8")
    pdf = tmp_path / "示例.pdf"
    pdf.write_bytes(b"%PDF-1.4")
    file = export(source, "Mixed", [str(pdf)], tmp_path / "notes.codexview")
    with zipfile.ZipFile(file) as archive:
        body = archive.read("content.md").decode()
        assert body.startswith("资料库 / Library $x$")
        assert "## " + heading in body
        assert "assets/示例.pdf" in body
    with pytest.raises(ValueError, match=failure):
        package("hello", "")


def test_standalone_and_plugin_packers_match():
    assert (ROOT / "tools/pack.py").read_bytes() == (SCRIPTS / "pack.py").read_bytes()
