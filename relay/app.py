"""Small, self-hosted authenticated CodexView relay. Run one worker per SQLite DB."""
import hashlib
import json
import os
import pathlib
import re
import secrets
import sqlite3
import tempfile
import threading
import time
import zipfile
from collections import defaultdict, deque
from contextlib import contextmanager

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

MAX_PACKAGE = 50 * 1024 * 1024
SUPPORTED = re.compile(r"\.(html?|pdf|docx?|png|jpe?g|webp|gif|bmp|svg|avif)$", re.I)


class Credentials(BaseModel):
    username: str = Field(pattern=r"^[A-Za-z0-9_]{3,32}$")
    password: str = Field(min_length=12, max_length=128)


class Pairing(BaseModel):
    receiver_id: str = Field(min_length=5, max_length=40)
    pairing_code: str = Field(min_length=8, max_length=64)
    label: str = Field(default="", max_length=80)


def digest(value: str):
    return hashlib.sha256(value.encode()).hexdigest()


def validate_package(path):
    try:
        with zipfile.ZipFile(path) as archive:
            entries = archive.infolist()
            if len(entries) > 1000 or sum(i.file_size for i in entries) > 150 * 1024 * 1024:
                raise ValueError("展示包展开后过大")
            names = set()
            for info in entries:
                name = info.filename
                if info.is_dir():
                    continue
                if name in names or name.startswith('/') or len(name) >= 240 or '\\' in name or ':' in name or any(p in ('', '.', '..') for p in name.split('/')) or re.search(r"[\x00-\x1f]", name):
                    raise ValueError("展示包路径无效")
                if (info.external_attr >> 16) & 0o170000 == 0o120000:
                    raise ValueError("不允许符号链接")
                names.add(name)
            info = archive.getinfo('manifest.json')
            if info.file_size > 256 * 1024:
                raise ValueError("展示包元数据过大")
            m = json.loads(archive.read(info))
            if not isinstance(m, dict) or m.get('format') != 'codexview' or m.get('version') != 1:
                raise ValueError("展示包版本不支持")
            if not isinstance(m.get('title'), str) or not m['title'].strip() or len(m['title']) > 200:
                raise ValueError("标题无效")
            entry = m.get('entry')
            if entry not in names or not entry.endswith('.md') or archive.getinfo(entry).file_size > 2 * 1024 * 1024:
                raise ValueError("正文缺失或过大")
            archive.read(entry).decode('utf-8')
            if not isinstance(m.get('tags'), list) or len(m['tags']) > 20 or any(not isinstance(t, str) or len(t) > 40 for t in m['tags']):
                raise ValueError("标签无效")
            attachments = m.get('attachments')
            if not isinstance(attachments, list) or any(not isinstance(a, dict) or a.get('path') not in names or not SUPPORTED.search(a['path']) or not isinstance(a.get('name'), str) for a in attachments):
                raise ValueError("附件无效")
            return m
    except (ValueError, KeyError, TypeError, zipfile.BadZipFile, UnicodeError, RuntimeError) as error:
        raise HTTPException(400, "不是有效的 CodexView 展示包") from error


def create_app(data_dir=None, testing=False):
    root = pathlib.Path(data_dir or os.environ.get('CODEXVIEW_DATA_DIR', '.relay-data')).resolve()
    root.mkdir(parents=True, exist_ok=True)
    (root / 'files').mkdir(exist_ok=True)
    db_path = root / 'relay.sqlite3'

    @contextmanager
    def db():
        connection = sqlite3.connect(db_path, timeout=20)
        connection.row_factory = sqlite3.Row
        connection.execute('PRAGMA foreign_keys = ON')
        try:
            yield connection
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.close()

    with db() as c:
        c.executescript('''
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, password TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id), expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS pair_codes(receiver_id TEXT PRIMARY KEY REFERENCES users(id), hash TEXT NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS grants(sender_id TEXT REFERENCES users(id), receiver_id TEXT REFERENCES users(id), label TEXT NOT NULL, PRIMARY KEY(sender_id,receiver_id));
        CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, sender_id TEXT REFERENCES users(id), sha TEXT NOT NULL, title TEXT NOT NULL, size INTEGER NOT NULL, created INTEGER NOT NULL, UNIQUE(sender_id,sha));
        CREATE TABLE IF NOT EXISTS deliveries(file_id TEXT REFERENCES files(id) ON DELETE CASCADE, receiver_id TEXT REFERENCES users(id), PRIMARY KEY(file_id,receiver_id));
        CREATE INDEX IF NOT EXISTS deliveries_receiver ON deliveries(receiver_id);
        ''')

    app = FastAPI(title='CodexView Relay', version='0.2.0', docs_url=None, redoc_url=None, openapi_url=None)
    allowed = os.environ.get('CODEXVIEW_CORS_ORIGINS', 'https://localhost,capacitor://localhost,http://localhost').split(',')
    app.add_middleware(CORSMiddleware, allow_origins=allowed, allow_methods=['GET', 'POST', 'DELETE'], allow_headers=['Authorization', 'Content-Type', 'Idempotency-Key'], expose_headers=['Content-Disposition'])
    hasher = PasswordHasher()
    dummy_hash = hasher.hash(secrets.token_urlsafe(20))
    counters = defaultdict(deque)
    limiter_lock = threading.Lock()

    def rate(key, maximum, interval=60):
        if testing:
            return
        now = time.monotonic()
        with limiter_lock:
            if len(counters) > 10000:
                for old in list(counters):
                    if not counters[old] or counters[old][-1] < now - 3600:
                        del counters[old]
            queue = counters[key]
            while queue and queue[0] <= now - interval:
                queue.popleft()
            if len(queue) >= maximum:
                raise HTTPException(429, '操作过于频繁，请稍后再试', headers={'Retry-After': str(interval)})
            queue.append(now)

    @app.middleware('http')
    async def headers(request: Request, call_next):
        if request.headers.get('content-length', '').isdigit() and int(request.headers['content-length']) > MAX_PACKAGE:
            from fastapi.responses import JSONResponse
            return JSONResponse({'detail': '文件超过 50 MB'}, status_code=413)
        response = await call_next(request)
        response.headers['Cache-Control'] = 'no-store'
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['Referrer-Policy'] = 'no-referrer'
        return response

    def user(authorization: str = Header(default='')):
        if not authorization.startswith('Bearer '):
            raise HTTPException(401, '请先登录')
        with db() as c:
            row = c.execute('SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.hash=? AND s.expires>?', (digest(authorization[7:]), int(time.time()))).fetchone()
        if not row:
            raise HTTPException(401, '登录已失效，请重新登录')
        return dict(row)

    def session(c, account):
        token = secrets.token_urlsafe(32)
        c.execute('DELETE FROM sessions WHERE expires<=?', (int(time.time()),))
        c.execute('INSERT INTO sessions VALUES (?,?,?)', (digest(token), account['id'], int(time.time()) + 30 * 86400))
        return {'token': token, 'user_id': account['id'], 'username': account['username'], 'expires_in': 30 * 86400}

    @app.get('/health')
    def health():
        return {'service': 'codexview', 'version': '0.2.0'}

    @app.post('/v1/auth/register')
    def register(body: Credentials, request: Request):
        rate(('register', request.client.host), 5, 3600)
        password = hasher.hash(body.password)
        account = {'id': 'CV-' + secrets.token_hex(8).upper(), 'username': body.username.lower()}
        try:
            with db() as c:
                c.execute('INSERT INTO users VALUES (?,?,?)', (account['id'], account['username'], password))
                return session(c, account)
        except sqlite3.IntegrityError as error:
            raise HTTPException(409, '用户名不可用，请换一个') from error

    @app.post('/v1/auth/login')
    def login(body: Credentials, request: Request):
        rate(('login', request.client.host), 10)
        with db() as c:
            row = c.execute('SELECT * FROM users WHERE username=?', (body.username.lower(),)).fetchone()
            try:
                hasher.verify(row['password'] if row else dummy_hash, body.password)
            except VerificationError:
                raise HTTPException(401, '用户名或密码错误')
            if not row:
                raise HTTPException(401, '用户名或密码错误')
            return session(c, row)

    @app.get('/v1/me')
    def me(account=Depends(user)):
        return {'user_id': account['id'], 'username': account['username']}

    @app.post('/v1/auth/logout')
    def logout(authorization: str = Header(default=''), account=Depends(user)):
        with db() as c:
            c.execute('DELETE FROM sessions WHERE hash=?', (digest(authorization[7:]),))
        return {'ok': True}

    @app.post('/v1/pair-code')
    def pair_code(account=Depends(user)):
        rate(('new-code', account['id']), 10)
        code = secrets.token_urlsafe(9)
        with db() as c:
            c.execute('INSERT OR REPLACE INTO pair_codes VALUES (?,?,?)', (account['id'], digest(code), int(time.time()) + 600))
        return {'receiver_id': account['id'], 'pairing_code': code, 'expires_in': 600}

    @app.get('/v1/recipients')
    def recipients(account=Depends(user)):
        with db() as c:
            rows = c.execute('SELECT receiver_id,label FROM grants WHERE sender_id=? ORDER BY label,receiver_id', (account['id'],)).fetchall()
        return {'recipients': [dict(r) for r in rows]}

    @app.post('/v1/recipients')
    def add_recipient(body: Pairing, account=Depends(user)):
        rate(('pair', account['id']), 10)
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            row = c.execute('SELECT * FROM pair_codes WHERE receiver_id=? AND expires>?', (body.receiver_id, int(time.time()))).fetchone()
            if not row or not secrets.compare_digest(row['hash'], digest(body.pairing_code)):
                raise HTTPException(400, '接收 ID 或配对码无效，请在手机上重新生成')
            if c.execute('SELECT COUNT(*) FROM grants WHERE sender_id=?', (account['id'],)).fetchone()[0] >= 100:
                raise HTTPException(400, '最多添加 100 个接收 ID')
            c.execute('INSERT OR REPLACE INTO grants VALUES (?,?,?)', (account['id'], body.receiver_id, body.label))
            c.execute('DELETE FROM pair_codes WHERE receiver_id=?', (body.receiver_id,))
        return {'ok': True}

    @app.delete('/v1/recipients/{receiver_id}')
    def remove_recipient(receiver_id: str, account=Depends(user)):
        with db() as c:
            c.execute('DELETE FROM grants WHERE sender_id=? AND receiver_id=?', (account['id'], receiver_id))
            # A later re-pairing does not silently restore access to historical files.
            c.execute('DELETE FROM deliveries WHERE receiver_id=? AND file_id IN (SELECT id FROM files WHERE sender_id=?)', (receiver_id, account['id']))
        return {'ok': True}

    @app.post('/v1/files')
    async def upload(request: Request, account=Depends(user)):
        rate(('upload', account['id']), 20)
        with db() as c:
            if not c.execute('SELECT 1 FROM grants WHERE sender_id=?', (account['id'],)).fetchone():
                raise HTTPException(409, '尚未添加已配对的接收 ID')
        size = 0
        sha = hashlib.sha256()
        temporary = tempfile.NamedTemporaryFile(dir=root, suffix='.upload', delete=False)
        temp_path = pathlib.Path(temporary.name)
        try:
            with temporary:
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > MAX_PACKAGE:
                        raise HTTPException(413, '文件超过 50 MB')
                    temporary.write(chunk)
                    sha.update(chunk)
            manifest = validate_package(temp_path)
            checksum = sha.hexdigest()
            expected = request.headers.get('idempotency-key')
            if expected and expected != checksum:
                raise HTTPException(400, '文件校验值不匹配')
            with db() as c:
                c.execute('BEGIN IMMEDIATE')
                grant_rows = c.execute('SELECT receiver_id FROM grants WHERE sender_id=?', (account['id'],)).fetchall()
                if not grant_rows:
                    raise HTTPException(409, '接收授权已撤销')
                existing = c.execute('SELECT id FROM files WHERE sender_id=? AND sha=?', (account['id'], checksum)).fetchone()
                file_id = existing['id'] if existing else secrets.token_hex(16)
                if not existing:
                    own_size, own_count = c.execute('SELECT COALESCE(SUM(size),0),COUNT(*) FROM files WHERE sender_id=?', (account['id'],)).fetchone()
                    global_size = c.execute('SELECT COALESCE(SUM(size),0) FROM files').fetchone()[0]
                    if own_size + size > 500 * 1024 * 1024 or own_count >= 1000 or global_size + size > int(os.environ.get('CODEXVIEW_STORAGE_LIMIT_MB', '5120')) * 1024 * 1024:
                        raise HTTPException(413, '服务端存储额度不足，请在电脑管理器中删除旧文件')
                    c.execute('INSERT INTO files VALUES (?,?,?,?,?,?)', (file_id, account['id'], checksum, manifest['title'], size, int(time.time())))
                    os.replace(temp_path, root / 'files' / f'{file_id}.codexview')
                for row in grant_rows:
                    c.execute('INSERT OR IGNORE INTO deliveries VALUES (?,?)', (file_id, row['receiver_id']))
            return {'file_id': file_id, 'sha256': checksum, 'title': manifest['title'], 'recipients': [r['receiver_id'] for r in grant_rows]}
        finally:
            temp_path.unlink(missing_ok=True)

    @app.get('/v1/inbox')
    def inbox(account=Depends(user)):
        with db() as c:
            rows = c.execute('''SELECT f.id,f.sha AS sha256,f.title,f.size,f.created,f.sender_id FROM files f
            JOIN deliveries d ON d.file_id=f.id JOIN grants g ON g.sender_id=f.sender_id AND g.receiver_id=d.receiver_id
            WHERE d.receiver_id=? ORDER BY f.created DESC,f.id LIMIT 1000''', (account['id'],)).fetchall()
        return {'files': [dict(r) for r in rows]}

    @app.get('/v1/files/{file_id}/content')
    def download(file_id: str, account=Depends(user)):
        with db() as c:
            row = c.execute('''SELECT f.id FROM files f JOIN deliveries d ON d.file_id=f.id
            JOIN grants g ON g.sender_id=f.sender_id AND g.receiver_id=d.receiver_id
            WHERE f.id=? AND d.receiver_id=?''', (file_id, account['id'])).fetchone()
        if not row or not re.fullmatch('[a-f0-9]{32}', file_id):
            raise HTTPException(404, '文件不存在或你没有访问权限')
        path = root / 'files' / f'{file_id}.codexview'
        if not path.is_file():
            raise HTTPException(404, '文件已移除')
        return FileResponse(path, media_type='application/octet-stream', filename=f'{file_id}.codexview')

    @app.get('/v1/sent')
    def sent(account=Depends(user)):
        with db() as c:
            rows = c.execute('SELECT id,title,size,created FROM files WHERE sender_id=? ORDER BY created DESC LIMIT 1000', (account['id'],)).fetchall()
        return {'files': [dict(r) for r in rows]}

    @app.delete('/v1/files/{file_id}')
    def delete_file(file_id: str, account=Depends(user)):
        with db() as c:
            row = c.execute('SELECT id FROM files WHERE id=? AND sender_id=?', (file_id, account['id'])).fetchone()
            if not row:
                raise HTTPException(404, '文件不存在或你没有管理权限')
            c.execute('DELETE FROM files WHERE id=?', (file_id,))
        (root / 'files' / f'{file_id}.codexview').unlink(missing_ok=True)
        return {'ok': True}

    return app


app = create_app()
