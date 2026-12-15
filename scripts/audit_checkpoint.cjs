// Explicit offline tool. Never emits event payloads or secrets.
const fs=require('node:fs'),path=require('node:path'),{createHmac,timingSafeEqual}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const [mode,source,destination]=process.argv.slice(2);
try{
 if(!['seal','verify'].includes(mode)||!source||!destination)throw Error('USAGE: seal|verify database checkpoint');
 const secret=Buffer.from(process.env.IAM_AUDIT_SEAL_KEY||'','base64');if(secret.length<32)throw Error('AUDIT_SEAL_KEY_REQUIRED');
 const db=new DatabaseSync(path.resolve(source),{readOnly:true});
 try{
  db.exec('BEGIN');const store={one:(sql,...a)=>db.prepare(sql).get(...a),all:(sql,...a)=>db.prepare(sql).all(...a)};
  const observed=require('../backend/audit-integrity').verify(store);
  if(mode==='seal'){
   const payload={schema:1,...observed,createdAt:new Date().toISOString()},encoded=JSON.stringify(payload);
   fs.writeFileSync(destination,JSON.stringify({payload,signature:createHmac('sha256',secret).update(encoded).digest('hex')}),{flag:'wx',mode:0o600});
   console.log('AUDIT_CHECKPOINT_CREATED');
  }else{
   const {payload,signature}=JSON.parse(fs.readFileSync(destination,'utf8'));
   const actual=createHmac('sha256',secret).update(JSON.stringify(payload)).digest(),expected=Buffer.from(signature,'hex');
   if(actual.length!==expected.length||!timingSafeEqual(actual,expected))throw Error('CHECKPOINT_SIGNATURE_MISMATCH');
   const anchored=payload.lastId===null?'0'.repeat(64):store.one('SELECT chain_hash FROM audit_integrity WHERE event_id=?',payload.lastId)?.chain_hash;
   if(anchored!==payload.head||observed.count<payload.count||observed.firstId!==payload.firstId)throw Error('CHECKPOINT_HISTORY_MISMATCH');
   console.log('AUDIT_CHECKPOINT_VERIFIED');
  }
  db.exec('COMMIT');
 }finally{db.close();secret.fill(0);}
}catch(e){console.error(/^[A-Z_ :|]+$/.test(e.message)?e.message:'AUDIT_CHECKPOINT_FAILED');process.exitCode=1;}
