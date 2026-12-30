import io
import json
import unittest
import urllib.parse
import urllib.request
import threading
from unittest.mock import patch
from deploy import setup


class SetupTest(unittest.TestCase):
    def test_protection(self):
        info = {'protection_rules':[{'type':'required_reviewers','prevent_self_review':False,'reviewers':[
            {'type':'User','reviewer':{'id':714080}}]}],
            'deployment_branch_policy':{'custom_branch_policies':True,'protected_branches':False}}
        rules = {'total_count':1,'branch_policies':[{'name':'main','type':'branch'}]}
        self.assertTrue(setup.protected(info,rules))
        self.assertFalse(setup.protected(info,dict(rules,total_count=2)))
        self.assertFalse(setup.protected(dict(info,protection_rules=[]),rules))
        info['protection_rules'][0]['prevent_self_review']=True
        self.assertFalse(setup.protected(info,rules))
        info['protection_rules'][0]['prevent_self_review']=False
        rules['branch_policies'][0]['type']='tag'
        self.assertFalse(setup.protected(info,rules))

    def test_loopback(self):
        local=urllib.request.build_opener(urllib.request.ProxyHandler({}))
        def browser(location):
            params=urllib.parse.parse_qs(urllib.parse.urlsplit(location).query)
            self.assertEqual(params['code_challenge_method'],['S256'])
            self.assertEqual(set(params['scope'][0].split()),setup.SCOPES)
            def callback():
                with local.open(params['redirect_uri'][0]+'?code=test&state='+params['state'][0],timeout=5):
                    pass
            threading.Thread(target=callback).start()
            return True

        opener=urllib.request.build_opener(setup.NoRedirect())
        result=json.dumps({'scope':' '.join(setup.SCOPES),'refresh_token':'fake'}).encode()
        with patch.object(setup.webbrowser,'open',browser), patch.object(setup.request,'build_opener',return_value=opener), \
             patch.object(opener,'open',return_value=io.BytesIO(result)) as token:
            self.assertEqual(setup.oauth({'client_id':'sample','client_secret':'example'}),'fake')
            self.assertIn(b'code_verifier=',token.call_args.args[1])
            self.assertEqual(token.call_args.args[0],'https://oauth2.googleapis.com/token')

    def test_cloud_callback(self):
        import http.client
        from concurrent.futures import ThreadPoolExecutor
        origin='https://private.example.test'
        result=json.dumps({'scope':' '.join(setup.SCOPES),'refresh_token':'fake'}).encode()
        real_server=setup.http.server.HTTPServer
        ready=threading.Event()
        ports=[]
        def listener(address,handler):
            self.assertEqual(address,('0.0.0.0',3000))
            server=real_server(('127.0.0.1',0),handler)
            ports.append(server.server_port)
            ready.set()
            return server
        def get(path,headers=None):
            conn=http.client.HTTPConnection('127.0.0.1',ports[0],timeout=3)
            conn.request('GET',path,headers=headers or {})
            response=conn.getresponse()
            response.read()
            conn.close()
            return response
        opener=urllib.request.build_opener(setup.NoRedirect())
        with patch.object(setup.http.server,'HTTPServer',listener), patch.object(setup.webbrowser,'open') as browser, \
             patch.object(setup.request,'build_opener',return_value=opener), \
             patch.object(opener,'open',return_value=io.BytesIO(result)) as token, ThreadPoolExecutor(1) as pool:
            job=pool.submit(setup.oauth,{'client_id':'sample','client_secret':'example'},origin)
            self.assertTrue(ready.wait(3))
            self.assertEqual(get('/').status,200)
            start=get('/start')
            cookie=start.getheader('Set-Cookie')
            self.assertIn('Secure; HttpOnly; SameSite=Lax',cookie)
            params=urllib.parse.parse_qs(urllib.parse.urlsplit(start.getheader('Location')).query)
            self.assertEqual(params['redirect_uri'],[origin+'/oauth/callback'])
            path='/oauth/callback?code=synthetic&state='
            headers={'Cookie':cookie.split(';')[0]}
            self.assertEqual(get(path+params['state'][0]).status,403)
            self.assertEqual(get(path+'invalid',headers).status,400)
            self.assertEqual(get(path+params['state'][0],headers).status,200)
            self.assertEqual(job.result(timeout=3),'fake')
            browser.assert_not_called()
            self.assertEqual(urllib.parse.parse_qs(token.call_args.args[1])[b'redirect_uri'],[(origin+'/oauth/callback').encode()])

    def test_cloud_rejects_existing_secrets_before_consent(self):
        with patch.object(setup.sys,'argv',['setup.py','--cloud']), patch.object(setup,'verify'), \
             patch.object(setup,'api',side_effect=[{'id':714080},{'id':1514464066},{'total_count':1}]), \
             patch.object(setup,'oauth') as oauth:
            with self.assertRaisesRegex(ValueError,'already exist'):
                setup.main()
            oauth.assert_not_called()

    def test_cloud_requires_https_origin(self):
        for value in ['http://private.example','https://private.example/path','https://user@private.example','']:
            with self.assertRaises(ValueError):
                setup.cloud_redirect(value)

    def test_cloud_upload_rechecks_concurrent_setup(self):
        settings=dict(MAIL_PREVIEW_ORIGIN='https://private.example.test', GOOGLE_CLIENT_ID='sample',
                      GOOGLE_CLIENT_SECRET='example', ARCHIVE_SCRIPT_ID='a'*40, SPAM_SCRIPT_ID='s'*40)
        for count in [0,1]:
            results=[{'id':714080},{'id':1514464066},{'total_count':0},{'total_count':count},
                     {'secrets':[{'name':key} for key in setup.KEYS]}]
            with patch.dict(setup.os.environ,settings), patch.object(setup.sys,'argv',['setup.py','--cloud']), \
                 patch.object(setup,'verify'), patch.object(setup,'api',side_effect=results), \
                 patch.object(setup,'oauth',return_value='fake'), patch.object(setup,'gh') as gh:
                if count:
                    with self.assertRaisesRegex(ValueError,'already exist'):
                        setup.main()
                    gh.assert_not_called()
                else:
                    setup.main()
                    self.assertEqual([call.args[2] for call in gh.call_args_list],list(setup.KEYS))
                    self.assertTrue(all(call.args[-2:]==('--env','production') for call in gh.call_args_list))
                    self.assertEqual(gh.call_args_list[2].kwargs['data'],b'fake')
