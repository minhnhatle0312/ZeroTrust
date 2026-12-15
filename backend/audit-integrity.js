const {createHash}=require('node:crypto');
function installSchema(db){db.exec(`CREATE TABLE IF NOT EXISTS audit_integrity (
 event_id INTEGER PRIMARY KEY REFERENCES events(id),previous_hash TEXT NOT NULL,content_hash TEXT NOT NULL,chain_hash TEXT NOT NULL)`);}
const digest=s=>createHash('sha256').update(s).digest('hex');
function content(row){return digest(JSON.stringify(Object.keys(row).sort().map(k=>[k,row[k]])));}
function append(store,id){
 if(!store.one("SELECT 1 FROM sqlite_schema WHERE name='audit_integrity'"))return;
 const row=store.one('SELECT * FROM events WHERE id=?',id),previous=store.one('SELECT chain_hash FROM audit_integrity ORDER BY event_id DESC LIMIT 1')?.chain_hash||'0'.repeat(64);
 const hash=content(row),chain=digest(previous+':'+String(id)+':'+hash);
 store.run('INSERT INTO audit_integrity VALUES(?,?,?,?)',id,previous,hash,chain);
}
function verify(store){
 let previous='0'.repeat(64),count=0,lastId=null;
 if(!store.one("SELECT 1 FROM sqlite_schema WHERE name='audit_integrity'"))throw Error('AUDIT_INTEGRITY_NOT_INSTALLED');
 const first=store.one('SELECT MIN(event_id) AS id FROM audit_integrity').id;
 for(const link of store.all('SELECT * FROM audit_integrity ORDER BY event_id')){
  const row=store.one('SELECT * FROM events WHERE id=?',link.event_id);
  if(!row||content(row)!==link.content_hash||link.previous_hash!==previous||link.chain_hash!==digest(previous+':'+String(link.event_id)+':'+link.content_hash))throw Error('AUDIT_INTEGRITY_MISMATCH');
  previous=link.chain_hash;lastId=link.event_id;count++;
 }
 if(first!==null&&store.one('SELECT COUNT(*) AS n FROM events WHERE id>=?',first).n!==count)throw Error('AUDIT_INTEGRITY_GAP');
 return {count,firstId:first,lastId,head:previous};
}
module.exports={installSchema,append,verify};
