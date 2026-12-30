"""Dependency-free relay client and per-Windows-user protected sender configuration."""
import base64
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
import pathlib
import urllib.error
import urllib.parse
import urllib.request
from pack import tr

ERRORS = {
    "不是有效的 CodexView 展示包": "Invalid CodexView package.",
    "操作过于频繁，请稍后再试": "Too many requests. Please wait.",
    "文件超过 50 MB": "File exceeds 50 MB.",
    "请先登录": "Sign in first.",
    "登录已失效，请重新登录": "Session expired. Sign in again.",
    "用户名不可用，请换一个": "Username unavailable. Try another.",
    "用户名或密码错误": "Invalid username or password.",
    "接收 ID 或配对码无效，请在手机上重新生成": "Invalid ID or code. Generate a new pairing code on the phone.",
    "最多添加 100 个接收 ID": "Limit of 100 receivers reached.",
    "尚未添加已配对的接收 ID": "Pair a receiver first.",
    "文件校验值不匹配": "File checksum mismatch.",
    "接收授权已撤销": "Receiver access was revoked.",
    "服务端存储额度不足，请在电脑管理器中删除旧文件": "Relay storage full. Delete old files in the desktop manager.",
    "文件不存在或你没有访问权限": "File missing or access denied.",
    "文件已移除": "File removed.",
    "文件不存在或你没有管理权限": "File missing or management permission denied."
}


def config_path():
    directory = pathlib.Path(os.environ.get('LOCALAPPDATA', pathlib.Path.home() / '.local/share')) / 'CodexView'
    return directory / 'sender.json'


def protect(data: bytes, decrypt=False):
    if os.name != 'nt':
        raise RuntimeError(tr('电脑凭证保护目前仅支持 Windows；其他系统请使用临时 CODEXVIEW_TOKEN 环境变量。', "Protected credentials require Windows. On other systems set a temporary CODEXVIEW_TOKEN."))
    class Blob(ctypes.Structure):
        _fields_ = [('size', wintypes.DWORD), ('data', ctypes.POINTER(ctypes.c_byte))]
    buffer = ctypes.create_string_buffer(data)
    source = Blob(len(data), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_byte)))
    result = Blob()
    crypt = ctypes.WinDLL('crypt32', use_last_error=True)
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    fn = crypt.CryptUnprotectData if decrypt else crypt.CryptProtectData
    fn.argtypes = [ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(Blob)]
    fn.restype = wintypes.BOOL
    if not fn(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(result)):
        raise ctypes.WinError(ctypes.get_last_error())
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    kernel.LocalFree.restype = ctypes.c_void_p
    try:
        return ctypes.string_at(result.data, result.size)
    finally:
        kernel.LocalFree(result.data)


def valid_server(url):
    url = url.strip().rstrip('/')
    parsed = urllib.parse.urlsplit(url)
    loopback = parsed.hostname in ('localhost', '127.0.0.1', '::1')
    if parsed.scheme != 'https' and not (parsed.scheme == 'http' and loopback):
        raise ValueError(tr('服务地址须为 HTTPS；仅本机 localhost 联调允许 HTTP。', "Use HTTPS. HTTP is only available on localhost for testing."))
    if not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in ('', '/'):
        raise ValueError(tr('请输入服务根地址，例如 https://sync.example.com，不含账号、路径或参数。', "Enter a server origin such as https://sync.example.com without credentials, path or query."))
    return url


def load_config():
    path = config_path()
    if os.environ.get('CODEXVIEW_SERVER_URL') and os.environ.get('CODEXVIEW_TOKEN'):
        return {'server': valid_server(os.environ['CODEXVIEW_SERVER_URL']), 'token': os.environ['CODEXVIEW_TOKEN'], 'recipients': []}
    if not path.is_file():
        return {}
    value = json.loads(path.read_text(encoding='utf-8'))
    value['token'] = protect(base64.b64decode(value.pop('protected_token')), decrypt=True).decode()
    value['server'] = valid_server(value['server'])
    return value


def save_config(value):
    value = dict(value)
    token = value.pop('token')
    value['server'] = valid_server(value['server'])
    value['protected_token'] = base64.b64encode(protect(token.encode())).decode()
    path = config_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
    os.replace(temporary, path)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def api(config, method, path, body=None, raw=None, headers=None):
    if not config.get('server'):
        raise ValueError(tr('尚未配置同步服务，请先打开电脑管理器。', "Open the desktop manager to configure sync first."))
    request_headers = {'Accept': 'application/json', **(headers or {})}
    if config.get('token'):
        request_headers['Authorization'] = 'Bearer ' + config['token']
    if raw is not None:
        data = raw
        request_headers['Content-Type'] = 'application/octet-stream'
    elif body is not None:
        data = json.dumps(body).encode()
        request_headers['Content-Type'] = 'application/json'
    else:
        data = None
    req = urllib.request.Request(valid_server(config['server']) + path, data=data, headers=request_headers, method=method)
    try:
        with urllib.request.build_opener(NoRedirect).open(req, timeout=180) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        try:
            detail = json.load(error).get('detail', tr('请求失败', "Request failed"))
            if not isinstance(detail, str):
                detail = tr('输入内容不符合要求，请检查用户名、密码长度与填写格式。', "Check the format of your username, password and other fields.")
        except (ValueError, OSError):
            detail = tr(f'服务返回 HTTP {error.code}', f"Server returned HTTP {error.code}")
        raise RuntimeError(tr(detail, ERRORS.get(detail, detail))) from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise RuntimeError(tr('无法连接同步服务，请检查地址、网络和证书。', "Cannot connect. Check the server URL, network and certificate.")) from None


def upload(path):
    path = pathlib.Path(path)
    if path.stat().st_size > 50 * 1024 * 1024:
        raise ValueError(tr('展示包超过 50 MB。', "The package exceeds 50 MB."))
    config = load_config()
    if not config:
        return {'status': 'local_only', 'reason': tr('未配置联网同步', "Sync is not configured"), 'path': str(path.resolve())}
    recipients = api(config, 'GET', '/v1/recipients')['recipients']
    if not recipients:
        return {'status': 'local_only', 'reason': tr('没有已配对的接收 ID', "No paired receivers"), 'path': str(path.resolve())}
    data = path.read_bytes()
    result = api(config, 'POST', '/v1/files', raw=data, headers={'Idempotency-Key': hashlib.sha256(data).hexdigest()})
    return {'status': 'uploaded', 'path': str(path.resolve()), 'file_id': result['file_id'], 'recipient_count': len(result['recipients']), 'recipients': result['recipients']}
