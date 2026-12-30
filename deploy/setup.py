"""Run locally or on a private Cloud preview with Python 3.10+ and an owner-authenticated GitHub CLI."""
import base64
import getpass
import hashlib
import http.server
import json
import os
import secrets
import re
import subprocess
import sys
import time
import urllib.parse as url
import urllib.request as request
import webbrowser
from pathlib import Path

REPO = 'qayshp/gmail-cleanup-scripts'
BASE = 'repos/' + REPO
ENV = BASE + '/environments/production'
SCOPES = {'https://www.googleapis.com/auth/script.' + s for s in ('projects', 'processes')}
KEYS = ('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN',
        'ARCHIVE_SCRIPT_ID', 'SPAM_SCRIPT_ID')


def require(ok, message):
    if not ok:
        raise ValueError(message)


def gh(*args, data=None):
    clean = {k: v for k, v in os.environ.items() if k not in (*KEYS, 'GH_DEBUG', 'GH_LOG_FILE')}
    clean['GH_HOST'] = 'github.com'
    result = subprocess.run(['gh', *args], input=data, capture_output=True, env=clean)
    require(result.returncode == 0, 'GitHub CLI failed at ' + args[0] + '. Check owner login and repository access.')
    return result.stdout


def api(path, method='GET', data=None):
    opts = ['api', path, '--method', method]
    if data is not None:
        opts.extend(['--input', '-'])
    return json.loads(gh(*opts, data=json.dumps(data).encode() if data is not None else None))


def protected(info, policies):
    rules = [p for p in info['protection_rules'] if p['type'] == 'required_reviewers']
    return (len(rules) == 1 and rules[0].get('prevent_self_review') is False and
            [(r['type'], r['reviewer']['id']) for r in rules[0]['reviewers']] == [('User', 714080)]
            and info['deployment_branch_policy'] == {'custom_branch_policies': True, 'protected_branches': False}
            and policies['total_count'] == 1 and policies['branch_policies'][0]['name'] == 'main'
            and policies['branch_policies'][0].get('type') == 'branch')


def environment():
    require(api('user')['id'] == 714080 and api(BASE)['id'] == 1514464066, 'Wrong GitHub identity.')
    listed = api(BASE + '/environments?per_page=100')
    require(listed['total_count'] == len(listed['environments']), 'Review environments manually.')
    if not any(e['name'].lower() == 'production' for e in listed['environments']):
        api(ENV, 'PUT', {'reviewers': [{'type':'User','id':714080}], 'prevent_self_review':False,
                         'deployment_branch_policy':{'protected_branches':False,'custom_branch_policies':True}})
        api(ENV + '/deployment-branch-policies', 'POST', {'type':'branch','name':'main'})
    verify()


def verify():
    require(protected(api(ENV), api(ENV + '/deployment-branch-policies')),
            'Review production protections. Require qayshp alone, allow self-review and restrict to the main branch.')
    print('Verified production reviewer and main-only access.')


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def cloud_redirect(origin):
    require(re.fullmatch(r'https://[A-Za-z0-9][A-Za-z0-9.-]*[A-Za-z0-9]', origin)
            and '.' in origin and '..' not in origin, 'Use the exact private HTTPS preview origin.')
    return origin + '/oauth/callback'


def oauth(client, origin=None):
    redirect = cloud_redirect(origin) if origin else None
    cookie = None
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(60)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
    codes = []

    class Callback(http.server.BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def setup(self):
            super().setup()
            self.connection.settimeout(5)

        def end_headers(self):
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Referrer-Policy', 'no-referrer')
            self.send_header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
            super().end_headers()

        def do_GET(self):
            nonlocal cookie, state
            parsed = url.urlsplit(self.path)
            if origin and parsed.path == '/':
                self.send_response(200)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.end_headers()
                self.wfile.write(b'<h1>Mail release setup</h1><a href="/start">Authorize Google Apps Script access</a>')
                return
            if origin and parsed.path == '/start':
                cookie = '__Host-mail-setup=' + secrets.token_urlsafe(32)
                state = secrets.token_urlsafe(32)
                params['state'] = state
                self.send_response(303)
                self.send_header('Set-Cookie', cookie + '; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=300')
                self.send_header('Location', authorize_url())
                self.end_headers()
                return
            if origin and (not cookie or cookie not in self.headers.get('Cookie', '').split('; ')):
                self.send_error(403)
                return
            values = url.parse_qs(parsed.query)
            if parsed.path != url.urlsplit(redirect).path or values.get('state') != [state]:
                self.send_error(400)
                return
            if 'error' in values:
                codes.append(None)
                self.send_error(403)
                return
            if len(values.get('code', [])) != 1:
                self.send_error(400)
                return
            codes.append(values['code'][0])
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b'Authorization received. Return to the setup session for verification.')

    address = ('0.0.0.0', 3000) if origin else ('127.0.0.1', 0)
    with http.server.HTTPServer(address, Callback) as server:
        redirect = redirect or 'http://127.0.0.1:' + str(server.server_port) + '/'
        params = dict(client_id=client['client_id'], redirect_uri=redirect, response_type='code',
                      scope=' '.join(sorted(SCOPES)), state=state, access_type='offline', prompt='consent',
                      code_challenge=challenge, code_challenge_method='S256')
        def authorize_url():
            return 'https://accounts.google.com/o/oauth2/v2/auth?' + url.urlencode(params)
        if origin:
            print('Open the private preview in your browser within five minutes:', origin, flush=True)
        else:
            require(webbrowser.open(authorize_url()), 'Open this helper on a computer with a browser.')
        server.timeout = 2
        limit = time.monotonic() + 300
        while not codes and time.monotonic() < limit:
            server.handle_request()
    require(codes and codes[0], 'Authorization cancelled or timed out.')
    body = url.urlencode(dict(code=codes[0], client_id=client['client_id'], client_secret=client['client_secret'],
                              redirect_uri=redirect, grant_type='authorization_code', code_verifier=verifier))
    with request.build_opener(NoRedirect()).open('https://oauth2.googleapis.com/token', body.encode(), timeout=30) as res:
        result = json.load(res)
    require(set(result['scope'].split()) == SCOPES, 'Unexpected Google scopes. No secrets uploaded.')
    return result['refresh_token']


def empty_environment():
    require(not api(ENV + '/secrets')['total_count'], 'Secrets already exist. Stop and review the other setup.')


def main():
    cloud = sys.argv[1:] == ['--cloud']
    if cloud:
        # No environment creation, permission changes or interactive prompts in Cloud.
        require(api('user')['id'] == 714080 and api(BASE)['id'] == 1514464066, 'Wrong GitHub identity.')
        verify()
    else:
        environment()
    if sys.argv[1:] == ['--environment-only']:
        return
    empty_environment()
    origin = None
    if cloud:
        origin = os.environ.get('MAIL_PREVIEW_ORIGIN', '')
        cloud_redirect(origin)
        require(all(os.environ.get(k) for k in (*KEYS[:2], *KEYS[3:])), 'Missing private Cloud settings.')
        client = dict(client_id=os.environ[KEYS[0]], client_secret=os.environ[KEYS[1]])
        ids = [os.environ[k] for k in KEYS[3:]]
    else:
        require(len(sys.argv) == 2 and sys.stdin.isatty(), 'Run interactively with a Desktop OAuth JSON path.')
        path = Path(sys.argv[1]).expanduser().resolve()
        require(Path(__file__).resolve().parents[1] not in path.parents, 'Keep client JSON outside this checkout.')
        client = json.loads(path.read_text())['installed']
        ids = [getpass.getpass(key + ': ').strip() for key in KEYS[3:]]
    require(len(set(ids)) == 2 and all(re.fullmatch(r'[\w-]{30,150}', i, re.ASCII) for i in ids),
            'Expected two distinct mail project IDs.')
    token = oauth(client, origin)
    verify()
    empty_environment()
    values = [client['client_id'], client['client_secret'], token, *ids]
    for key, value in zip(KEYS, values):
        gh('secret','set',key,'--repo',REPO,'--env','production',data=value.encode())
    require(set(KEYS) == {s['name'] for s in api(ENV + '/secrets')['secrets']}, 'Check uploaded secret names.')
    print('Five secret names verified. Run Mail release in preview mode.')


if __name__ == '__main__':
    try:
        main()
    except ValueError as exc:
        sys.exit(str(exc) if type(exc) is ValueError else 'Invalid configuration.')
    except Exception:
        sys.exit('Setup stopped. Check GitHub permissions, Google consent and partial uploads before retrying.')
