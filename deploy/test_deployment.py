import json
import os
from pathlib import Path
import subprocess
import pytest
from deploy import manage

PROJECT = Path(__file__).resolve().parents[1]
CHECKS = Path(os.getenv('DEPLOYMENT_CHECKS', PROJECT / '.toolchain/deployment-checks'))
COMPOSE = CHECKS / 'docker-compose.exe'
CADDY = CHECKS / 'caddy/caddy.exe'


def test_ip_config_is_separate_and_keeps_original_domain_files(tmp_path):
    (tmp_path / '.env').write_text('CODEXVIEW_HOSTNAME=old.example.com\n')
    original = (tmp_path / '.env').read_bytes()
    manage.configure_ip('8.8.8.8', 'owner@example.com', root=tmp_path)
    assert manage.mode_config('ip', tmp_path)[2] == 'https://8.8.8.8'
    assert manage.mode_config('domain', tmp_path)[2] == 'https://old.example.com'
    assert (tmp_path / '.env').read_bytes() == original
    manage.configure_domain('SYNC.Example.com', root=tmp_path)
    assert manage.mode_config('domain', tmp_path)[2] == 'https://sync.example.com'
    assert (tmp_path / '.env').read_bytes() == original


def test_ipv6_host_and_staging_cannot_be_mistaken_for_production(tmp_path):
    values = manage.configure_ip('2606:4700:4700::1111', 'owner@example.com', staging=True, root=tmp_path)
    assert values['CODEXVIEW_IP_HOST'] == '[2606:4700:4700::1111]'
    assert manage.mode_config('ip', tmp_path)[2] == 'https://[2606:4700:4700::1111]'
    with pytest.raises(ValueError, match='测试 CA|staging CA'):
        manage.health('ip', tmp_path)


def test_invalid_ip_and_config_injection_are_rejected(tmp_path):
    for value in ('127.0.0.1', '10.0.0.1', '203.0.113.10', '224.0.0.1', '0.0.0.0', 'fe80::1', '::1', '8.8.8.8:443', '8.8.8.8\nX=1', 'instance-i-123', '2606:4700::1%eth0'):
        with pytest.raises(ValueError):
            manage.configure_ip(value, 'owner@example.com', root=tmp_path)
    for email in ('owner@example.com\nX=1', '$(touch x)@example.com', 'a b@example.com'):
        with pytest.raises(ValueError):
            manage.configure_ip('8.8.8.8', email, root=tmp_path)
    assert not (tmp_path / '.env.ip').exists()


def test_existing_config_needs_explicit_overwrite_and_health_validates_tls(tmp_path, monkeypatch):
    manage.configure_ip('8.8.8.8', 'owner@example.com', root=tmp_path)
    with pytest.raises(ValueError, match='已有不同配置|already has different settings'):
        manage.configure_ip('1.1.1.1', 'owner@example.com', root=tmp_path)
    manage.configure_ip('1.1.1.1', 'owner@example.com', overwrite=True, root=tmp_path)
    seen = {}
    class Response:
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def read(self): return b'{"service":"codexview","version":"0.2.0"}'
    def open_url(url, **kwargs):
        seen.update(url=url, kwargs=kwargs)
        return Response()
    monkeypatch.setattr(manage.urllib.request, 'urlopen', open_url)
    assert manage.health('ip', tmp_path)['health']['service'] == 'codexview'
    assert seen == {'url': 'https://1.1.1.1/health', 'kwargs': {'timeout': 15}}


def test_switching_modes_keeps_project_and_never_requests_volume_deletion(tmp_path, monkeypatch):
    monkeypatch.setenv('CODEXVIEW_COMPOSE_BIN', 'docker-compose')
    manage.configure_domain('sync.example.com', root=tmp_path)
    manage.configure_ip('8.8.8.8', 'owner@example.com', root=tmp_path)
    for mode in ('ip', 'domain'):
        command = manage.plan(mode, 'up', root=tmp_path)
        assert command[1:3] == ['--project-name', 'codexview']
        assert command[-3:] == ['up', '-d', '--build']
        assert '--remove-orphans' not in command
        down = manage.plan(mode, 'down', root=tmp_path)
        assert down[-1] == 'down' and '-v' not in down and '--volumes' not in down
    monkeypatch.setenv('CODEXVIEW_PUBLIC_IP', 'malicious-override')
    assert manage.compose_env('ip', tmp_path)['CODEXVIEW_PUBLIC_IP'] == '8.8.8.8'


def test_delivery_keeps_templates_but_excludes_real_endpoint_configs():
    from tools.release import distributable
    assert distributable(Path('deploy/.env.example'))
    assert distributable(Path('deploy/.env.ip.example'))
    for name in ('.env', '.env.domain', '.env.ip', '.env.ip-123.tmp', 'server.key', 'server.pem'):
        assert not distributable(Path('deploy') / name)


@pytest.mark.skipif(not COMPOSE.is_file(), reason='Download official Compose CLI to run integration check')
def test_real_compose_parser_keeps_service_storage_and_limits_identical(tmp_path, monkeypatch):
    monkeypatch.setenv('CODEXVIEW_COMPOSE_BIN', str(COMPOSE))
    manage.configure_domain('sync.example.com', root=tmp_path)
    manage.configure_ip('8.8.8.8', 'owner@example.com', root=tmp_path)
    # Compose resolves relative Dockerfile/Caddyfile paths from the original files.
    def parse(mode):
        env_path, _, _ = manage.mode_config(mode, tmp_path)
        command = [str(COMPOSE), '--project-name', 'codexview', '--env-file', str(env_path), '-f', str(PROJECT / 'deploy' / manage.MODES[mode]), 'config', '--format', 'json']
        return json.loads(subprocess.check_output(command, env=manage.compose_env(mode, tmp_path), text=True))
    domain, ip = parse('domain'), parse('ip')
    assert domain['services']['relay'] == ip['services']['relay']
    assert domain['volumes'] == ip['volumes']
    assert ip['services']['https']['image'] == 'caddy:2.11.9'
    assert domain['services']['https']['ports'] == ip['services']['https']['ports']
    assert 'ports' not in ip['services']['relay']
    assert {v['source'] for v in ip['services']['https']['volumes'] if v['type'] == 'volume'} == {'caddy_data', 'caddy_config'}


@pytest.mark.skipif(not CADDY.is_file(), reason='Download pinned Caddy CLI to run integration check')
@pytest.mark.parametrize('address', ['8.8.8.8', '2606:4700:4700::1111'])
def test_real_caddy_parser_uses_public_ip_ca_profile_and_nat_sni(address):
    env = {**os.environ, 'CODEXVIEW_PUBLIC_IP': address, 'CODEXVIEW_IP_HOST': manage.ip_host(address), 'CODEXVIEW_ACME_EMAIL': 'owner@example.com', 'CODEXVIEW_ACME_DIRECTORY': manage.PRODUCTION_CA}
    command = [str(CADDY), 'adapt', '--config', str(PROJECT / 'deploy/Caddyfile.ip'), '--adapter', 'caddyfile']
    config = json.loads(subprocess.check_output(command, env=env, text=True, encoding='utf-8'))
    policies = config['apps']['tls']['automation']['policies']
    policy = next(p for p in policies if address in p.get('subjects', []))
    assert policy['issuers'] == [{'module': 'acme', 'ca': manage.PRODUCTION_CA, 'email': 'owner@example.com', 'profile': 'shortlived'}]
    server = next(s for s in config['apps']['http']['servers'].values() if ':443' in s['listen'])
    assert any(p.get('default_sni') == address for p in server['tls_connection_policies'])
    serialized = json.dumps(config)
    assert 'relay:8000' in serialized
    assert '"max_size": 52428800' in serialized
    assert '"module": "internal"' not in serialized


@pytest.mark.skipif(not COMPOSE.is_file() or not CADDY.is_file(), reason='Official deployment check tools required')
def test_existing_nginx_can_keep_port_80_and_ip_validation_uses_only_443(tmp_path, monkeypatch):
    monkeypatch.setenv('CODEXVIEW_COMPOSE_BIN', str(COMPOSE))
    manage.configure_ip('8.8.8.8', 'owner@example.com', root=tmp_path, keep_http=True)
    planned = manage.plan('ip', 'up', root=tmp_path)
    assert str(tmp_path / 'compose.ip.keep-http.yaml') in planned
    env_path, _, _ = manage.mode_config('ip', tmp_path)
    command = [str(COMPOSE), '--project-name', 'codexview', '--env-file', str(env_path), '-f', str(PROJECT / 'deploy/compose.ip.yaml'), '-f', str(PROJECT / 'deploy/compose.ip.keep-http.yaml'), 'config', '--format', 'json']
    config = json.loads(subprocess.check_output(command, env=manage.compose_env('ip', tmp_path), text=True))
    assert [str(port['published']) for port in config['services']['https']['ports']] == ['443']
    assert len([v for v in config['services']['https']['volumes'] if v['target'] == '/etc/caddy/Caddyfile']) == 1
    assert any(v['source'].replace('\\', '/').endswith('Caddyfile.ip.keep-http') for v in config['services']['https']['volumes'])
    env = {**manage.compose_env('ip', tmp_path)}
    adapted = json.loads(subprocess.check_output([str(CADDY), 'adapt', '--config', str(PROJECT / 'deploy/Caddyfile.ip.keep-http'), '--adapter', 'caddyfile'], env=env, text=True, encoding='utf-8'))
    policy = next(p for p in adapted['apps']['tls']['automation']['policies'] if '8.8.8.8' in p.get('subjects', []))
    issuer = policy['issuers'][0]
    assert issuer['challenges']['http']['disabled'] is True
    assert not issuer['challenges'].get('tls-alpn', {}).get('disabled', False)
    server = next(s for s in adapted['apps']['http']['servers'].values() if ':443' in s['listen'])
    assert server['automatic_https']['disable_redirects'] is True


@pytest.mark.skipif(not COMPOSE.is_file(), reason='Official Compose parser required')
@pytest.mark.parametrize('mode', ['domain', 'ip'])
def test_ecr_registry_selection_preserves_settings_and_uses_ecr_for_both_images(tmp_path, monkeypatch, mode):
    monkeypatch.setenv('CODEXVIEW_COMPOSE_BIN', str(COMPOSE))
    if mode == 'ip':
        manage.configure_ip('8.8.8.8', 'owner@example.com', root=tmp_path, keep_http=True)
    else:
        manage.configure_domain('sync.example.com', root=tmp_path)
    _, before, _ = manage.mode_config(mode, tmp_path)
    manage.select_registry(mode, 'ecr', tmp_path)
    path, after, _ = manage.mode_config(mode, tmp_path)
    assert all(after[key] == value for key, value in before.items())
    assert after['CODEXVIEW_IMAGE_SOURCE'] == 'ecr'
    planned = manage.plan(mode, 'up', root=tmp_path)
    assert str(tmp_path / 'compose.ecr.yaml') in planned
    args = [str(COMPOSE), '--project-name', 'codexview', '--env-file', str(path), '-f', str(PROJECT / 'deploy' / manage.MODES[mode]), '-f', str(PROJECT / 'deploy/compose.ecr.yaml')]
    if mode == 'ip':
        args += ['-f', str(PROJECT / 'deploy/compose.ip.keep-http.yaml')]
    config = json.loads(subprocess.check_output(args + ['config', '--format', 'json'], env=manage.compose_env(mode, tmp_path), text=True))
    assert config['services']['https']['image'] == 'public.ecr.aws/docker/library/caddy:2.11.9'
    assert config['services']['relay']['build']['args']['PYTHON_IMAGE'] == 'public.ecr.aws/docker/library/python:3.12-slim'
    assert config['volumes']['codexview_files']['name'] == 'codexview_codexview_files'
    if mode == 'ip':
        assert [str(p['published']) for p in config['services']['https']['ports']] == ['443']
    manage.select_registry(mode, 'dockerhub', tmp_path)
    assert str(tmp_path / 'compose.ecr.yaml') not in manage.plan(mode, 'up', root=tmp_path)
