import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {checkArtifact} from './unified-artifact.mjs';

function artifact() {
  const output=fs.mkdtempSync(path.join(fs.realpathSync(process.env.IAM_TEST_ROOT),'artifact-'));
  const stamp={profile:'qr-lan',deploymentId:'fixture',buildId:'fixture-build',
    issuer:'https://iam.fixture.home.arpa/realms/company-iam-qr-lan',redirectUri:'https://web.fixture.home.arpa/'};
  const options={stamp,publicValues:[stamp.redirectUri],markers:['synthetic-private-value']};
  const write=(name,data)=>fs.writeFileSync(path.join(output,name),data);
  fs.mkdirSync(path.join(output,'assets'));
  write('index.html','<script type="module" src="/assets/app.js"></script>');
  write('assets/app.js',JSON.stringify(stamp.redirectUri));
  return {stamp,options,write,check:()=>checkArtifact(output,options)};
}

test('separate Copy-Dev and LAN stamp policies',()=>{
  const f=artifact();
  assert.throws(f.check,/MANIFEST_INVALID/);
  const stamp=f.options.stamp;
  delete f.options.stamp;
  f.check();
  f.write('qr-lan-build.json',JSON.stringify(stamp));
  assert.throws(f.check,/UNEXPECTED_LAN_MANIFEST/);
  f.options.stamp=stamp;
  f.check();
});

test('wrong issuer, callback or build instance fails even with the expected JS hostname',()=>{
  const f=artifact();
  for(const key of Object.keys(f.stamp)){
    f.write('qr-lan-build.json',JSON.stringify({...f.stamp,[key]:'foreign'}));
    assert.throws(f.check,/MANIFEST_MISMATCH/);
  }
});

test('private canary in nested asset is rejected without including its value in the error',()=>{
  const f=artifact();
  f.write('assets/other.css',f.options.markers[0]);
  assert.throws(f.check,{message:'PRIVATE_VALUE_IN_ARTIFACT'});
});

test('missing public value and private files both fail validation',()=>{
  const f=artifact();
  f.write('assets/app.js','"foreign origin"');
  assert.throws(f.check,/BUILD_PUBLIC_CONFIG/);
  f.write('assets/.env.local','');
  assert.throws(f.check,/PRIVATE_BUILD_FILE/);
});
