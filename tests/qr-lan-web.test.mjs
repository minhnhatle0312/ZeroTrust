import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {lanBuild} from '../web-unified/vite.qr-lan.config.mjs';
import copy from '../web-unified/vite.config.mjs';
import {createAuthController} from '../shared/auth-controller.mjs';
import {verifyBrowserIdentity} from '../web-unified/src/identity-profile.mjs';
import fixture from './fixtures/qr-lan.cjs';

test('old build entry keeps Copy-Dev constants, port and output', () => {
  const def = k => JSON.parse(copy.define['import.meta.env.'+k]);
  assert.equal(def('VITE_API_URL'),'http://localhost:13001');
  assert.equal(def('VITE_KEYCLOAK_URL'),'http://localhost:18080');
  assert.equal(def('VITE_KEYCLOAK_REALM'),'company-iam-copy-dev');
  assert.equal(copy.server.port,15175);
  assert.ok(copy.build.outDir.endsWith(path.join('copy-dev','build','unified')));
});

test('LAN build is production only with same-origin API, isolated output and explicit public fields', () => {
  const {root,manifest,inherited} = fixture.publicFixture();
  const config = lanBuild('build',root,{...inherited,VITE_UNRELATED:'fixture-private'});
  assert.deepEqual(config.envPrefix,[]);
  assert.ok(!JSON.stringify(config.define).includes('fixture-private'));
  assert.equal(config.define['import.meta.env.VITE_API_URL'],'""');
  assert.equal(JSON.parse(config.define.__QR_LAN_CALLBACK__),manifest.webOrigin+'/');
  assert.notEqual(config.cacheDir,copy.cacheDir);
  assert.ok(path.dirname(config.build.outDir).endsWith(path.join('qr-lan','build','unified',manifest.deploymentId)));
  const plugin=config.plugins.find(p=>p.name==='qr-lan-deployment');
  let stamp;
  plugin.generateBundle.call({emitFile:item=>{stamp=JSON.parse(item.source);}});
  assert.equal(stamp.buildId,path.basename(config.build.outDir));
  assert.equal(stamp.issuer,manifest.publicIssuer);
  const validate=plugin.configResolved;
  const resolved={...config,base:'/',mode:'production'};
  validate(resolved);
  assert.throws(()=>validate({...resolved,base:'/enroll/'}),/BUILD_CONTRACT/);
  assert.throws(()=>validate({...resolved,build:copy.build}),/BUILD_CONTRACT/);
  assert.throws(()=>lanBuild('serve',root,inherited),/BUILD_ONLY/);
});

for (const [name,edit] of Object.entries({
  'missing selector': f=>delete f.inherited.ZT_APP_PROFILE,
  'legacy selector': f=>f.inherited.ZT_APP_PROFILE='copy-dev',
  'missing manifest': f=>fs.unlinkSync(path.join(f.root,'manifest.json')),
  'wrong realm': f=>f.manifest.realm='company-iam-copy-dev',
  'wrong issuer': f=>f.manifest.publicIssuer='http://localhost:18080/realms/company-iam-copy-dev',
  'redirect contains a path': f=>f.manifest.redirectUri=f.manifest.webOrigin+'/enroll',
  'shared origins': f=>f.manifest.publicIssuer=f.manifest.webOrigin+'/realms/'+f.manifest.realm,
  'missing API base': f=>delete f.web.VITE_API_URL,
  'foreign API base': f=>f.web.VITE_API_URL='http://localhost:13001',
  'foreign env file variable': f=>f.inherited.IAM_BACKEND_ENV='copy-dev',
  'conflicting ambient realm': f=>f.inherited.VITE_KEYCLOAK_REALM='company-iam-copy-dev',
  'private key in web env': f=>f.web.PRIVATE_FIELD='fixture',
})) test('LAN build rejects '+name, () => {
  const f = fixture.publicFixture();
  edit(f);
  if (name !== 'missing manifest') fs.writeFileSync(path.join(f.root,'manifest.json'),JSON.stringify(f.manifest));
  fixture.writeEnv(path.join(f.root,'web-unified.env'),f.web);
  assert.throws(()=>lanBuild('build',f.root,f.inherited),/QR_LAN_INVALID/);
});

test('browser denies foreign origin, deep-link callback, realm or mixed-content API before adapter initialization',()=>{
  const f=fixture.publicFixture(), conf={realm:f.manifest.realm,url:f.web.VITE_KEYCLOAK_URL,clientId:'employee-portal'};
  const options={origin:f.manifest.webOrigin,callback:f.manifest.redirectUri,apiBase:''};
  verifyBrowserIdentity(conf,options);
  for(const edit of [{origin:'http://localhost:15175'},{callback:f.manifest.redirectUri+'enroll'},
    {apiBase:'http://localhost:13001'},{callback:null}]){
    assert.throws(()=>verifyBrowserIdentity(conf,{...options,...edit}));
  }
  assert.throws(()=>verifyBrowserIdentity({...conf,realm:'company-iam-copy-dev'},options));
});

test('adapter init and interactive login both use the approved HTTPS root',async () => {
  const f = fixture.publicFixture();
  const {define} = lanBuild('build',f.root,f.inherited);
  const root = JSON.parse(define.__QR_LAN_CALLBACK__);
  const calls = [];
  const adapter = {init:async opts=>{calls.push(opts);return false;},login:async opts=>calls.push(opts)};
  const controller=createAuthController({keycloak:adapter,redirectUri:root+'enroll',fixedCallback:root});
  await controller.start();
  await controller.login();
  assert.equal(calls[0].redirectUri,root);
  assert.equal(calls[0].pkceMethod,'S256');
  assert.equal(calls[0].flow,'standard');
  assert.equal(calls[1].redirectUri,root);
});
