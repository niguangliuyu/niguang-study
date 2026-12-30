#!/usr/bin/env python3
"""Manage the existing domain route and the new public-IP HTTPS route.

Configuration and --dry-run never connect to a server or request certificates.
Requires only Python's standard library; Docker Compose is used for deployment.
"""
import argparse
import locale
import ipaddress
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request


def tr(zh, en):
    """Use the requested interface language, then the system locale."""
    lang = os.getenv("CODEXVIEW_LANG") or locale.getlocale()[0] or "en"
    return zh if lang.lower().startswith(("zh", "chinese")) else en


ROOT = Path(__file__).resolve().parent
PRODUCTION_CA = 'https://acme-v02.api.letsencrypt.org/directory'
STAGING_CA = 'https://acme-staging-v02.api.letsencrypt.org/directory'
MODES = {'domain': 'compose.yaml', 'ip': 'compose.ip.yaml'}


def public_ip(value):
    if '%' in value:
        raise ValueError(tr('请填写公网 IP，不含接口名、端口或前缀长度。', "Enter a public IP without an interface name, port or prefix length."))
    try:
        address = ipaddress.ip_address(value.strip())
    except ValueError:
        raise ValueError(tr('请填写服务器的公网 IPv4 或 IPv6 地址，不是云实例 ID。', "Enter the server's public IPv4 or IPv6 address, not its instance ID.")) from None
    if not address.is_global or address.is_multicast or address.is_reserved:
        raise ValueError(tr('IP 证书方案需要你控制的公网 IP，不接受内网、回环或文档示例地址。', "IP certificates need a public IP you control. Private, loopback and documentation IPs are invalid."))
    return str(address)


def ip_host(value):
    address = ipaddress.ip_address(public_ip(value))
    return f'[{address}]' if address.version == 6 else str(address)


def hostname(value):
    value = value.strip().rstrip('.').lower()
    try:
        ipaddress.ip_address(value)
    except ValueError:
        pass
    else:
        raise ValueError(tr('域名方案请填域名；纯 IP 请使用 configure-ip。', "For an IP address use configure-ip instead of a domain name."))
    try:
        value = value.encode('idna').decode('ascii')
    except UnicodeError:
        raise ValueError(tr('域名格式无效。', "Invalid domain.")) from None
    if len(value) > 253 or '.' not in value or any(not re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', p) for p in value.split('.')):
        raise ValueError(tr('请填纯域名，不含协议、路径或端口。', "Enter just the domain without scheme, path or port."))
    return value


def contact_email(value):
    value = value.strip()
    if len(value) > 254 or not re.fullmatch(r'[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', value):
        raise ValueError(tr('请填可接收证书通知的邮箱地址。', "Enter an email address for certificate notices."))
    return value


def write_env(path, values, overwrite=False):
    if path.is_symlink():
        raise ValueError(tr('配置文件不能是符号链接。', "Configuration cannot be a symbolic link."))
    content = ''.join(f'{key}={value}\n' for key, value in values.items())
    if path.exists() and path.read_text(encoding='utf-8') != content and not overwrite:
        raise ValueError(tr(f'{path.name} 已有不同配置；确认要修改时加 --overwrite。', f"{path.name} already has different settings. Pass --overwrite to change them."))
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent, prefix=path.name + '-', suffix='.tmp', delete=False) as handle:
            temporary = Path(handle.name)
            handle.write(content)
        try:
            temporary.chmod(0o600)
        except OSError:
            pass
        os.replace(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def configure_ip(ip, email, staging=False, overwrite=False, root=ROOT, keep_http=False):
    ip = public_ip(ip)
    values = {'CODEXVIEW_PUBLIC_IP': ip, 'CODEXVIEW_IP_HOST': ip_host(ip), 'CODEXVIEW_ACME_EMAIL': contact_email(email), 'CODEXVIEW_ACME_DIRECTORY': STAGING_CA if staging else PRODUCTION_CA}
    values['CODEXVIEW_KEEP_HTTP'] = '1' if keep_http else '0'
    write_env(root / '.env.ip', values, overwrite)
    return values


def configure_domain(domain, overwrite=False, root=ROOT):
    values = {'CODEXVIEW_HOSTNAME': hostname(domain)}
    # Keep the original .env and legacy `docker compose up` workflow intact.
    write_env(root / '.env.domain', values, overwrite)
    return values


def mode_config(mode, root=ROOT):
    path = root / ('.env.ip' if mode == 'ip' else '.env.domain')
    if mode == 'domain' and not path.exists():
        path = root / '.env'
    if not path.is_file() or path.is_symlink():
        raise ValueError(tr(f'缺少 {mode} 配置，请先运行 configure-{mode}。', f"Missing {mode} configuration. Run configure-{mode} first."))
    values = {}
    for raw in path.read_text(encoding='utf-8-sig').splitlines():
        raw = raw.strip()
        if not raw or raw.startswith('#'):
            continue
        key, separator, value = raw.partition('=')
        if not separator:
            raise ValueError(tr(f'{path.name} 中存在不支持的配置行。', f"Unsupported configuration line in {path.name}."))
        values[key.strip()] = value.strip().strip('"').strip("'")
    if values.get('CODEXVIEW_IMAGE_SOURCE', 'dockerhub') not in ('dockerhub', 'ecr'):
        raise ValueError(tr('镜像来源只能是 dockerhub 或 ecr。', "Use dockerhub or ecr as the image source."))
    if mode == 'ip':
        ip = public_ip(values.get('CODEXVIEW_PUBLIC_IP', ''))
        if values.get('CODEXVIEW_IP_HOST') != ip_host(ip):
            raise ValueError(tr('IP 与 URL 地址不一致，请重新运行 configure-ip。', "IP address and URL differ. Run configure-ip again."))
        contact_email(values.get('CODEXVIEW_ACME_EMAIL', ''))
        if values.get('CODEXVIEW_ACME_DIRECTORY', PRODUCTION_CA) not in (PRODUCTION_CA, STAGING_CA):
            raise ValueError(tr('此部署方案只接受预设的 Let’s Encrypt 正式或测试 CA。', "Only the configured production or staging Let's Encrypt CAs are supported."))
        if values.get('CODEXVIEW_KEEP_HTTP', '0') not in ('0', '1'):
            raise ValueError(tr('CODEXVIEW_KEEP_HTTP 只能为 0 或 1。', "CODEXVIEW_KEEP_HTTP must be 0 or 1."))
        url = f'https://{ip_host(ip)}'
    else:
        url = f"https://{hostname(values.get('CODEXVIEW_HOSTNAME', ''))}"
    return path, values, url


def select_registry(mode, source, root=ROOT):
    if source not in ('dockerhub', 'ecr'):
        raise ValueError(tr('镜像来源只能是 dockerhub 或 ecr。', "Use dockerhub or ecr as the image source."))
    path, values, _ = mode_config(mode, root)
    values['CODEXVIEW_IMAGE_SOURCE'] = source
    write_env(path, values, overwrite=True)
    return source


def compose_prefix(mode, project='codexview', root=ROOT):
    if not re.fullmatch(r'[a-z0-9][a-z0-9_-]{0,62}', project):
        raise ValueError(tr('项目名只能使用小写字母、数字、下划线和连字符。', "Use only lowercase letters, digits, underscores or hyphens in the project name."))
    env_path, values, _ = mode_config(mode, root)
    custom = os.environ.get('CODEXVIEW_COMPOSE_BIN')
    if custom:
        command = [custom]
    elif shutil.which('docker'):
        command = ['docker', 'compose']
    elif shutil.which('docker-compose'):
        command = ['docker-compose']
    else:
        raise ValueError(tr('请先安装 Docker Engine 和 Docker Compose。', "Install Docker Engine and Docker Compose first."))
    result = command + ['--project-name', project, '--env-file', str(env_path), '-f', str(root / MODES[mode])]
    if values.get('CODEXVIEW_IMAGE_SOURCE') == 'ecr':
        result += ['-f', str(root / 'compose.ecr.yaml')]
    if mode == 'ip' and values.get('CODEXVIEW_KEEP_HTTP') == '1':
        result += ['-f', str(root / 'compose.ip.keep-http.yaml')]
    return result


def plan(mode, action, project='codexview', root=ROOT):
    suffix = {
        'up': ['up', '-d', '--build'],
        'config': ['config'],
        'status': ['ps'],
        'logs': ['logs', '--tail=80'],
        'down': ['down'],
    }[action]
    return compose_prefix(mode, project, root) + suffix


def compose_env(mode, root=ROOT):
    _, values, _ = mode_config(mode, root)
    keys = ('CODEXVIEW_HOSTNAME',) if mode == 'domain' else ('CODEXVIEW_PUBLIC_IP', 'CODEXVIEW_IP_HOST', 'CODEXVIEW_ACME_EMAIL', 'CODEXVIEW_ACME_DIRECTORY')
    result = dict(os.environ)
    for key in keys:
        result.pop(key, None)
    result.update({key: values[key] for key in keys if key in values})
    return result


def health(mode, root=ROOT):
    _, values, url = mode_config(mode, root)
    if values.get('CODEXVIEW_ACME_DIRECTORY') == STAGING_CA:
        raise ValueError(tr('当前使用测试 CA，证书不被应用信任；正式使用前重新配置为正式 CA。', "The staging CA is not trusted by the app. Reconfigure for production before signing in."))
    # System certificate verification and IP SAN matching remain enabled.
    with urllib.request.urlopen(url + '/health', timeout=15) as response:
        result = json.load(response)
    if result.get('service') != 'codexview':
        raise ValueError(tr('目标没有返回预期的 CodexView 服务标识。', "The endpoint did not return a CodexView service identifier."))
    return {'url': url, 'health': result}


def main(argv=None):
    parser = argparse.ArgumentParser(description=tr('保留原域名 HTTPS 部署，另行配置公网 IP HTTPS 直连', "Configure domain or IP HTTPS for CodexView"))
    commands = parser.add_subparsers(dest='command', required=True)
    domain = commands.add_parser('configure-domain', help=tr('写入独立 .env.domain，不修改原 .env', "Write .env.domain separately and preserve .env"))
    domain.add_argument('--hostname', required=True)
    domain.add_argument('--overwrite', action='store_true')
    ip = commands.add_parser('configure-ip', help=tr('准备公网 IP 证书配置，不发起网络请求', "Prepare IP certificate settings without network access"))
    ip.add_argument('--ip', required=True)
    ip.add_argument('--email', required=True)
    ip.add_argument('--staging', action='store_true')
    ip.add_argument('--keep-http', action='store_true', help=tr('保留已有 Nginx 等服务的 80 端口，仅使用 443 和 TLS-ALPN 证书验证', "Keep port 80 for other services. Use port 443 and TLS-ALPN validation only."))
    ip.add_argument('--overwrite', action='store_true')
    for name in ('up', 'config', 'status', 'logs', 'down'):
        command = commands.add_parser(name)
        command.add_argument('mode', choices=MODES)
        command.add_argument('--project', default='codexview')
        command.add_argument('--dry-run', action='store_true')
    check = commands.add_parser('health')
    check.add_argument('mode', choices=MODES)
    registry = commands.add_parser('registry', help=tr('只切换镜像分发来源，保留已配置地址、邮箱及端口模式', "Change only the image registry. Preserve address, email and port mode."))
    registry.add_argument('mode', choices=MODES)
    registry.add_argument('source', choices=('dockerhub', 'ecr'))
    args = parser.parse_args(argv)
    try:
        if args.command == 'configure-domain':
            values = configure_domain(args.hostname, args.overwrite)
            print(tr(f"已准备域名方案：https://{values['CODEXVIEW_HOSTNAME']}。尚未启动服务。", f"Domain ready: https://{values['CODEXVIEW_HOSTNAME']}. Service not started."))
        elif args.command == 'configure-ip':
            values = configure_ip(args.ip, args.email, args.staging, args.overwrite, keep_http=args.keep_http)
            print(tr(f"已准备 IP 方案：https://{values['CODEXVIEW_IP_HOST']}。尚未申请证书或启动服务。", f"IP ready: https://{values['CODEXVIEW_IP_HOST']}. No certificate requested or service started."))
            if args.staging:
                print(tr('当前是测试 CA；测试证书不能用于手机正式登录。', "Staging certificates cannot be used for phone sign-in."))
        elif args.command == 'registry':
            source = select_registry(args.mode, args.source)
            print(tr(f'已保存镜像来源：{source}。地址、邮箱及端口配置保留，尚未启动服务。', f"Image registry: {source}. Address, email and ports preserved. Service not started."))
        elif args.command == 'health':
            print(json.dumps(health(args.mode), ensure_ascii=False))
        else:
            command = plan(args.mode, args.command, args.project)
            if args.dry_run:
                print(json.dumps({'command': command, 'executes': False}, ensure_ascii=False))
            else:
                subprocess.run(command, cwd=ROOT, env=compose_env(args.mode), check=True)
                if args.command == 'up':
                    print(tr('容器启动不等于证书签发成功。请检查 logs 和 health 后再填写客户端地址。', "Startup does not confirm certificate issuance. Check logs and health before configuring clients."))
        return 0
    except (ValueError, OSError, urllib.error.URLError, subprocess.CalledProcessError) as error:
        print(tr(f'操作未完成：{error}', f"Action failed: {error}"), file=sys.stderr)
        return 1


if __name__ == '__main__':
    if sys.stdout is not None:
        sys.stdout.reconfigure(encoding='utf-8')
    if sys.stderr is not None:
        sys.stderr.reconfigure(encoding='utf-8')
    raise SystemExit(main())
