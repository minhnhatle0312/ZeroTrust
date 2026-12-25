'use strict';
const {createHash}=require('node:crypto');
const {isIP}=require('node:net');
const digest=value=>createHash('sha256').update(value).digest('hex');
const windowMs=5*60_000, threshold=5, maxRows=3000;
const violations=['INSUFFICIENT_ROLE','CROSS_TEAM','NOT_OWNER','ADMIN_SCOPE_REQUIRED',
  'DASHBOARD_ACCESS_DENIED','CLIENT_SCOPE_DENIED','PROTECTED_ADMIN','SELF_APPROVAL'];
const iso=ms=>new Date(ms).toISOString();

// Use the same clock and reference format as store.event. A pause is derived
// from existing denials, never extended by the requests it blocks.
function remaining(store,actor,sid,ms){
  if(!sid)return 0; // Production JWT verification requires a nonempty sid.
  const oldest=store.one(`SELECT time FROM events WHERE actor_id=? AND time>? AND time<=?
    AND session_ref=? AND status=403 AND reason IN (${violations.map(()=>'?').join(',')})
    ORDER BY time DESC LIMIT 1 OFFSET ?`,actor,iso(ms-windowMs),iso(ms),
    digest(String(sid)).slice(0,24),...violations,threshold-1);
  return oldest?Math.ceil((Date.parse(oldest.time)+windowMs-ms)/1000):0;
}
function writeGuard(store,reject){
  return (req,res,next)=>{
    if(req.method!=='GET' && /^\/(admin|security|governance)(?:\/|$)/i.test(req.path)){
      const seconds=remaining(store,req.staff.id,req.claims.sid,Date.now());
      if(seconds>0){
        res.set('Retry-After',String(seconds));
        reject(429,'RISK_WRITE_PAUSED',`Phiên có nhiều lần bị từ chối quyền. Tạm dừng thao tác ghi quản trị. Kiểm tra lại sau ${seconds} giây.`);
      }
    }
    next();
  };
}

const rules=[
  ['MULTI_ACCOUNT','high','identity'],
  ['LOGIN_RECOVERY','high','identity'],
  ['SESSION_NETWORK','medium','api'],
  ['ACCESS_BURST','high','api'],
  ['REVOKED_REUSE','high','api'],
  ['WRITE_PAUSED','high','api'],
];
function analyze(api,identity){
  const groups=new Map();
  function group(rule,key){
    const id=JSON.stringify([rule,...key]);
    if(!groups.has(id))groups.set(id,{rule,count:0,first:null,last:null,values:new Set()});
    return groups.get(id);
  }
  function record(g,row,value){
    if(!g.first)g.first=row.time;
    g.last=row.time;g.count++;
    if(value)g.values.add(value);
  }
  // Rows are ordered chronologically. An earlier success never completes a
  // later run of failures. Require an unambiguous account and client pair.
  const attempts=new Map();
  for(const e of identity){
    const ip=isIP(e.ip_address||'')?e.ip_address:null;
    if(e.type==='LOGIN_ERROR'&&ip&&e.username&&e.username!=='Chưa xác định')
      record(group('MULTI_ACCOUNT',[ip]),e,e.username.toLowerCase().trim());
    if(!e.user_id||!e.client_id)continue;
    const key=JSON.stringify([e.user_id,e.client_id]);
    if(e.type==='LOGIN_ERROR'){
      const list=attempts.get(key)||[];
      list.push(e.time);attempts.set(key,list);
    }else if(e.type==='LOGIN'){
      const list=attempts.get(key)||[];
      if(list.length>=3&&list.at(-1)<e.time){
        const g=group('LOGIN_RECOVERY',[key]);
        g.first??=list[0];g.count+=list.length;g.last=e.time;
      }
      attempts.delete(key);
    }
  }
  for(const e of api){
    if(!e.actor_id||!e.session_ref)continue;
    const key=[e.actor_id,e.session_ref];
    if(e.decision==='ALLOW'&&isIP(e.ip_address||''))record(group('SESSION_NETWORK',key),e,e.ip_address);
    if(e.status===403&&violations.includes(e.reason))record(group('ACCESS_BURST',key),e);
    if(e.status===401&&['SESSION_REVOKED','SSO_SESSION_ENDED'].includes(e.reason))record(group('REVOKED_REUSE',key),e);
    if(e.status===429&&e.reason==='RISK_WRITE_PAUSED')record(group('WRITE_PAUSED',key),e);
  }
  const hit={
    MULTI_ACCOUNT:g=>g.values.size>=5,
    LOGIN_RECOVERY:()=>true,
    SESSION_NETWORK:g=>g.values.size>=3,
    ACCESS_BURST:g=>g.count>=threshold,
    REVOKED_REUSE:g=>g.count>=2,
    WRITE_PAUSED:()=>true,
  };
  return rules.map(([code,severity,source])=>{
    const matches=[...groups.values()].filter(g=>g.rule===code&&hit[code](g));
    return {code,severity,source,groups:matches.length,
      evidence:matches.sort((a,b)=>b.last.localeCompare(a.last)).slice(0,10)
        .map(g=>({first:g.first,last:g.last,count:g.count,distinct:g.values.size}))};
  });
}
function overview(store,ms){
  const from=iso(ms-windowMs),until=iso(ms);
  const read=(fields,table,filter='')=>store.all(`SELECT ${fields} FROM ${table}
    WHERE time>? AND time<=? ${filter} ORDER BY time DESC,rowid DESC LIMIT ?`,from,until,maxRows+1);
  const api=read('time,actor_id,session_ref,ip_address,status,decision,reason','events');
  const identity=read('time,type,user_id,username,client_id,ip_address','identity_events',"AND type IN ('LOGIN','LOGIN_ERROR')");
  const coverage=rows=>({sample:Math.min(maxRows,rows.length),limited:rows.length>maxRows});
  return {from,until,api:coverage(api),identity:coverage(identity),threshold,
    rules:analyze(api.slice(0,maxRows).reverse(),identity.slice(0,maxRows).reverse())};
}

// Independently verify a bounded suffix of the existing audit-integrity.js
// format. The preceding link is a local anchor, not an external attestation.
function integrity(store,ms){
  const result={at:iso(ms),checked:0,scope:'recent',limit:500};
  if(!store.one("SELECT 1 FROM sqlite_schema WHERE name='audit_integrity'"))
    return {...result,state:'unavailable'};
  const first=store.one('SELECT event_id FROM audit_integrity ORDER BY event_id LIMIT 1');
  if(!first)return {...result,state:'uncovered'};
  const rows=store.all('SELECT * FROM events WHERE id>=? ORDER BY id DESC LIMIT 500',first.event_id).reverse();
  if(!rows.length)return {...result,state:'gap'};
  const links=store.all('SELECT * FROM audit_integrity WHERE event_id>=? ORDER BY event_id LIMIT 501',rows[0].id);
  const anchor=store.one('SELECT chain_hash FROM audit_integrity WHERE event_id<? ORDER BY event_id DESC LIMIT 1',rows[0].id);
  result.firstId=rows[0].id;result.lastId=rows.at(-1).id;
  result.earlier=!!anchor||!!store.one('SELECT 1 FROM events WHERE id<? LIMIT 1',rows[0].id);
  let previous=anchor?anchor.chain_hash:'0'.repeat(64);
  for(const [i,row] of rows.entries()){
    const link=links[i];
    if(link?.event_id!==row.id)return {...result,state:'gap',atId:row.id};
    const hash=digest(JSON.stringify(Object.keys(row).sort().map(k=>[k,row[k]])));
    if(link.previous_hash!==previous||link.content_hash!==hash||link.chain_hash!==digest(previous+':'+row.id+':'+hash))
      return {...result,state:'mismatch',atId:row.id};
    previous=link.chain_hash;result.checked++;
  }
  return {...result,state:links.length===rows.length?'consistent':'gap'};
}
function register(app,{store,roles,send,now}){
  const read=roles('admin','auditor');
  app.get('/api/security/defense',read,(req,res)=>send(req,res,200,overview(store,now().getTime())));
  app.get('/api/security/defense/integrity',read,(req,res)=>send(req,res,200,integrity(store,now().getTime())));
}
module.exports={register,writeGuard,analyze,remaining,overview,integrity};
