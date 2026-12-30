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
