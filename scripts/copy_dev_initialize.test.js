const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {removeOwnTemporaryFiles,applyNewDatabase,failureReport}=require('./copy_dev_initialize');

const suffixes=['','-wal','-shm','-journal'];
function errorWithCode(code) { return Object.assign(new Error(code),{code}); }
function hashFile(file) { return createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
function createFixture(t, options={}) {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'zt-copy-dev-provision-lifecycle-'));
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const target=path.join(directory,'copy-dev-new.sqlite');
  const protectedDb=path.join(directory,'attendance.sqlite');
  const db=new DatabaseSync(protectedDb);
  db.exec("CREATE TABLE attendance(id TEXT PRIMARY KEY, note TEXT NOT NULL); INSERT INTO attendance VALUES('fixture-row','preserve-me');");
  db.close();
  const protectedHash=hashFile(protectedDb);
  let tempPath=null, verifyCount=0, identityCalls=0, openCalls=0;
  const fileSystem={
    existsSync: file=>fs.existsSync(file),
    lstatSync: file=>fs.lstatSync(file),
    statSync: file=>fs.statSync(file),
    unlinkSync(file) {
      const suffix=tempPath && suffixes.find(value=>file===tempPath+value);
      if (suffix !== undefined && options.failUnlinkSuffix===suffix && !options.unlinkFailureUsed) {
        options.unlinkFailureUsed=true;
        throw errorWithCode(options.unlinkErrorCode||'EPERM');
      }
      return fs.unlinkSync(file);
    },
    linkSync: (source,destination)=>fs.linkSync(source,destination),
  };
  function assertAbsent(file) {
    for(const suffix of suffixes) if(fs.existsSync(file+suffix)) throw errorWithCode('DATABASE_ALREADY_EXISTS_NO_MIGRATION');
  }
  const dependencies={
    fileSystem,
    assertTargetAbsent:assertAbsent,
    assertNoRedirectedParents:()=>{},
    openStore(filename) {
      tempPath=filename; openCalls++;
      fs.writeFileSync(filename,'temporary-database-before-write');
      for(const suffix of ['-wal','-shm','-journal']) fs.writeFileSync(filename+suffix,'temporary-sidecar');
      return {filename,db:{close(){
        if(!options.leaveSidecarsOnClose) for(const suffix of ['-wal','-shm','-journal']) {
          try { fs.unlinkSync(filename+suffix); } catch(error) { if(error.code!=='ENOENT') throw error; }
        }
      }}};
    },
    async verifyCopyDevIdentities() {
      identityCalls++;
      if(options.failIdentityAt===identityCalls) throw errorWithCode(options.identityErrorCode||'COPY_DEV_IDENTITY_UNAVAILABLE');
      return {revision:'fixture-identity'};
    },
    sameIdentitySnapshot:()=>true,
    writeCopyDevDatabase({store}) {
      fs.writeFileSync(store.filename,'fixture-provisioned-database');
      if(options.failWrite) throw errorWithCode('FIXTURE_WRITE_FAILED');
      return {fixture:true};
    },
    verifyReadOnlyDatabase(filename) {
      verifyCount++;
      if(options.failVerifyAt===verifyCount) throw errorWithCode('COPY_DEV_DATABASE_POSTCHECK_FAILED');
      if(options.addSidecarsAfterPublish && filename===target) {
        for(const suffix of ['-wal','-shm','-journal']) fs.writeFileSync(tempPath+suffix,'late fixture sidecar');
      }
    },
  };
  return {
    directory,target,protectedDb,protectedHash,fileSystem,dependencies,
    inputs:{databasePath:target,manifest:{project:'fixture'},staff:[],accounts:[]},
    plan:{revision:'fixture-identity'},options:{approveAdmin01LocalTest:false},
    get tempPath(){return tempPath;}, get verifyCount(){return verifyCount;},
    get identityCalls(){return identityCalls;}, get openCalls(){return openCalls;},
    assertProtectedAttendanceUnchanged() {
      assert.equal(hashFile(protectedDb),protectedHash);
      const readOnly=new DatabaseSync(protectedDb,{readOnly:true});
      try { assert.deepEqual(readOnly.prepare('SELECT id,note FROM attendance').all().map(row=>({...row})),[{id:'fixture-row',note:'preserve-me'}]); }
      finally { readOnly.close(); }
    },
  };
}
async function provision(fixture) {
  return applyNewDatabase(fixture.inputs,fixture.plan,fixture.options,fixture.dependencies);
}

test('successful provision cleans all temporary names and preserves existing attendance database',async t=>{
  const fixture=createFixture(t);
  const result=await provision(fixture);
  assert.equal(result.status,'PROVISIONED');
  assert.equal(fs.readFileSync(fixture.target,'utf8'),'fixture-provisioned-database');
  for(const suffix of suffixes) assert.equal(fs.existsSync(fixture.tempPath+suffix),false);
  fixture.assertProtectedAttendanceUnchanged();
});

test('failure before publication cleans temporary main and every sidecar',async t=>{
  const fixture=createFixture(t,{failIdentityAt:1});
  await assert.rejects(provision(fixture),error=>error.code==='COPY_DEV_IDENTITY_UNAVAILABLE'&&error.provisionPublished===false);
  assert.equal(fs.existsSync(fixture.target),false);
  for(const suffix of suffixes) assert.equal(fs.existsSync(fixture.tempPath+suffix),false);
  fixture.assertProtectedAttendanceUnchanged();
});

test('writer exception before publication cleans the partially created temporary database',async t=>{
  const fixture=createFixture(t,{failWrite:true});
  await assert.rejects(provision(fixture),error=>error.code==='FIXTURE_WRITE_FAILED'&&error.provisionPublished===false);
  assert.equal(fs.existsSync(fixture.target),false);
  for(const suffix of suffixes) assert.equal(fs.existsSync(fixture.tempPath+suffix),false);
  fixture.assertProtectedAttendanceUnchanged();
});

test('failure after publication keeps the published database but cleans only temporary links',async t=>{
  const fixture=createFixture(t,{failVerifyAt:2});
  await assert.rejects(provision(fixture),error=>error.code==='COPY_DEV_DATABASE_POSTCHECK_FAILED'&&error.provisionPublished===true);
  assert.equal(fs.readFileSync(fixture.target,'utf8'),'fixture-provisioned-database');
  for(const suffix of suffixes) assert.equal(fs.existsSync(fixture.tempPath+suffix),false);
  fixture.assertProtectedAttendanceUnchanged();
});

for(const suffix of suffixes) {
  const label=suffix||'database main';
  test(`published provision is blocked and identifies ${label} when cleanup cannot remove it`,async t=>{
    const fixture=createFixture(t,{addSidecarsAfterPublish:true,failUnlinkSuffix:suffix});
    await assert.rejects(provision(fixture),error=>{
      assert.equal(error.code,'PROVISIONED_TEMP_LINK_CLEANUP_REQUIRED');
      assert.equal(error.cleanupCode,'PROVISION_TEMP_CLEANUP_REQUIRED');
      assert.equal(error.provisionPublished,true);
      const expected=[{file:fixture.tempPath+suffix,reason:'EPERM'}];
      if(suffix && fs.existsSync(fixture.tempPath)) expected.push({file:fixture.tempPath,reason:'RETAINED_FOR_SIDECAR_RECOVERY'});
      assert.deepEqual(error.cleanupFailures,expected);
      return true;
    });
    assert.equal(fs.readFileSync(fixture.target,'utf8'),'fixture-provisioned-database');
    for(const item of suffixes) assert.equal(fs.existsSync(fixture.tempPath+item),item===suffix || (Boolean(suffix) && item===''));
    fixture.assertProtectedAttendanceUnchanged();
  });
}

for(const suffix of suffixes) {
  const label=suffix||'database main';
  test(`cleanup reports exact ${label} residue and continues attempting other paths`,t=>{
    const fixture=createFixture(t);
    const temporary=path.join(fixture.directory,'.attendance.sqlite.provision-42-12345678-1234-1234-1234-123456789abc');
    for(const item of suffixes) fs.writeFileSync(temporary+item,'temporary');
    fixture.dependencies.fileSystem.unlinkSync=file=>{
      if(file===temporary+suffix) throw errorWithCode('EACCES');
      return fs.unlinkSync(file);
    };
    assert.throws(()=>removeOwnTemporaryFiles(temporary,{fileSystem:fixture.dependencies.fileSystem}),error=>{
      assert.equal(error.code,'PROVISION_TEMP_CLEANUP_REQUIRED');
      const expected=[{file:temporary+suffix,reason:'EACCES'}];
      if(suffix) expected.push({file:temporary,reason:'RETAINED_FOR_SIDECAR_RECOVERY'});
      assert.deepEqual(error.cleanupFailures,expected);
      return true;
    });
    for(const item of suffixes) assert.equal(fs.existsSync(temporary+item),item===suffix || (Boolean(suffix) && item===''));
    fixture.assertProtectedAttendanceUnchanged();
  });
}

test('cleanup failure does not replace the original pre-publish provision error',async t=>{
  const fixture=createFixture(t,{failIdentityAt:1,leaveSidecarsOnClose:true});
  const originalUnlink=fixture.dependencies.fileSystem.unlinkSync;
  fixture.dependencies.fileSystem.unlinkSync=file=>{
    if(file===fixture.tempPath+'-wal') throw errorWithCode('EBUSY');
    return originalUnlink(file);
  };
  await assert.rejects(provision(fixture),error=>{
    assert.equal(error.code,'COPY_DEV_IDENTITY_UNAVAILABLE');
    assert.equal(error.cleanupCode,'PROVISION_TEMP_CLEANUP_REQUIRED');
    assert.equal(error.provisionPublished,false);
    assert.deepEqual(error.cleanupFailures,[
      {file:fixture.tempPath+'-wal',reason:'EBUSY'},
      {file:fixture.tempPath,reason:'RETAINED_FOR_SIDECAR_RECOVERY'},
    ]);
    return true;
  });
  assert.equal(fs.existsSync(fixture.target),false);
  for(const suffix of ['-shm','-journal']) assert.equal(fs.existsSync(fixture.tempPath+suffix),false);
  assert.equal(fs.existsSync(fixture.tempPath),true);
  assert.equal(fs.existsSync(fixture.tempPath+'-wal'),true);
  fixture.assertProtectedAttendanceUnchanged();
});

test('interrupted cleanup is idempotently resumable without touching primary database',t=>{
  const fixture=createFixture(t);
  const temporary=path.join(fixture.directory,'.attendance.sqlite.provision-43-12345678-1234-1234-1234-123456789abc');
  for(const suffix of suffixes) fs.writeFileSync(temporary+suffix,'temporary');
  let interrupted=true;
  const firstPassFs={
    existsSync:file=>fs.existsSync(file),
    lstatSync:file=>fs.lstatSync(file),
    unlinkSync(file) {
      if(interrupted&&file===temporary+'-wal') { interrupted=false; throw errorWithCode('EINTR'); }
      return fs.unlinkSync(file);
    },
  };
  assert.throws(()=>removeOwnTemporaryFiles(temporary,{fileSystem:firstPassFs}),error=>{
    assert.deepEqual(error.cleanupFailures,[
      {file:temporary+'-wal',reason:'EINTR'},
      {file:temporary,reason:'RETAINED_FOR_SIDECAR_RECOVERY'},
    ]);
    return true;
  });
  removeOwnTemporaryFiles(temporary);
  for(const suffix of suffixes) assert.equal(fs.existsSync(temporary+suffix),false);
  fixture.assertProtectedAttendanceUnchanged();
});

test('metadata access failure is reported instead of treating a sidecar as absent',t=>{
  const fixture=createFixture(t);
  const temporary=path.join(fixture.directory,'.attendance.sqlite.provision-44-12345678-1234-1234-1234-123456789abc');
  for(const suffix of suffixes) fs.writeFileSync(temporary+suffix,'temporary');
  const fileSystem={
    lstatSync(file){if(file===temporary+'-wal') throw errorWithCode('EACCES');return fs.lstatSync(file);},
    unlinkSync:file=>fs.unlinkSync(file),
  };
  assert.throws(()=>removeOwnTemporaryFiles(temporary,{fileSystem}),error=>{
    assert.deepEqual(error.cleanupFailures,[
      {file:temporary+'-wal',reason:'VERIFY_EACCES'},
      {file:temporary,reason:'RETAINED_FOR_SIDECAR_RECOVERY'},
    ]);
    return true;
  });
  assert.equal(fs.existsSync(temporary+'-wal'),true);
  assert.equal(fs.existsSync(temporary),true);
  for(const suffix of ['-shm','-journal']) assert.equal(fs.existsSync(temporary+suffix),false);
  fixture.assertProtectedAttendanceUnchanged();
});

test('a second provision attempt refuses an existing target and leaves its contents unchanged',async t=>{
  const fixture=createFixture(t);
  await provision(fixture);
  const before=hashFile(fixture.target);
  await assert.rejects(provision(fixture),error=>error.code==='DATABASE_ALREADY_EXISTS_NO_MIGRATION');
  assert.equal(hashFile(fixture.target),before);
  assert.equal(fixture.openCalls,1);
  fixture.assertProtectedAttendanceUnchanged();
});

test('cleanup rejects paths that are not generated provision names',t=>{
  const fixture=createFixture(t);
  assert.throws(()=>removeOwnTemporaryFiles(fixture.protectedDb),error=>error.code==='PROVISION_TEMP_PATH_INVALID');
  fixture.assertProtectedAttendanceUnchanged();
});

test('CLI failure report exposes exact residue and safe reason without raw error text',()=>{
  const error=Object.assign(new Error('do not expose raw details'),{
    code:'COPY_DEV_IDENTITY_UNAVAILABLE',cleanupCode:'PROVISION_TEMP_CLEANUP_REQUIRED',provisionPublished:true,
    cleanupFailures:[{file:'C:\\fixture\\.attendance.sqlite.provision-7-12345678-1234-1234-1234-123456789abc-wal',reason:'EACCES'}],
  });
  const report=failureReport(error);
  assert.deepEqual(report,{
    status:'BLOCKED',code:'COPY_DEV_IDENTITY_UNAVAILABLE',cleanupCode:'PROVISION_TEMP_CLEANUP_REQUIRED',provisionPublished:true,
    cleanupFailures:error.cleanupFailures,
  });
  assert.equal(JSON.stringify(report).includes(error.message),false);
});
