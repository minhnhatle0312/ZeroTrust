import React,{useEffect,useRef,useState} from 'react';
import {Dialog} from '../../shared/ui.jsx';
import {incidentRoute,stamp} from './security-data.mjs';
import './security-live.css';

const actions={reviewing:'Tiếp nhận điều tra',revoke:'Thu hồi toàn bộ phiên',disable:'Khóa tài khoản', 'require-mfa':'Yêu cầu xác thực MFA','revoke-devices':'Thu hồi thiết bị chấm công và phiên'};
function ResponseDialog({api,item,policy,profile,onClose,onSaved,onOpen}){
 const [detail,setDetail]=useState(null),[target,setTarget]=useState(null),[note,setNote]=useState(''),[action,setAction]=useState('reviewing');
 const [accepted,setAccepted]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState(null);
 useEffect(()=>{let alive=true;Promise.all([api('/api/security/alerts/'+encodeURIComponent(item.id)),api('/api/admin/users')]).then(([r,u])=>{
  if(!alive)return;setDetail(r.detail);setTarget(u.users.find(v=>v.id===r.detail.subject.userId)||null);
 }).catch(()=>alive&&setError('Chưa tải được bằng chứng. Hãy đóng và mở lại để thử lại.'));return()=>{alive=false;};},[api,item.id]);
 const allowed=target&&target.id!==profile.id&&target.role!=='admin'&&target.governanceState==='active'&&['open','reviewing'].includes(detail?.state);
 async function save(e){
  e.preventDefault();if(busy||result||!detail||!accepted||note.trim().length<10)return;
  setBusy(true);setError('');
  try{
   const payload={note:note.trim(),version:detail.version,status:'reviewing'};
   const reply=action==='reviewing'?await api('/api/security/alerts/'+encodeURIComponent(item.id),'PATCH',payload):
    await api('/api/admin/users/'+encodeURIComponent(target.id)+'/actions','POST',{action,note:note.trim(),incidentId:item.id,
     incidentVersion:detail.version,policyVersion:policy.version,policyAccepted:true});
   setResult({partial:reply.status==='PARTIAL',message:reply.message,actionId:reply.actionId});onSaved();
  }catch(e){
   if(!e.status||e.status>=500)setResult({partial:true,message:'Chưa xác nhận được kết quả. Mở hồ sơ sự cố và lịch sử xử lý trước khi thực hiện lại.'});
   else setError(e.message);
  }finally{setBusy(false);}
 }
 return <Dialog title="Xử lý cảnh báo thủ công" description={item.kind} onClose={onClose} busy={busy} wide>
  <p><strong>Tài khoản:</strong> {item.username} · <strong>Số lần:</strong> {item.count}</p>
  <p>Phát hiện bị từ chối không đồng nghĩa người dùng cố ý tấn công. Đối chiếu bằng chứng trước khi xử lý.</p>
  {detail&&<div className="security-response-evidence"><strong>Bằng chứng nguồn ({detail.evidence.items.length})</strong>
   <ul>{detail.evidence.items.slice(0,5).map(e=><li key={e.ref}>{e.type} · {e.decision} · {stamp(e.occurredAt)}<br/><code>{e.requestId||e.ref}</code></li>)}</ul>
   {!detail.evidence.items.length&&<p>Chưa có bằng chứng nguồn chính xác. Chỉ nên tiếp nhận để điều tra.</p>}
  </div>}
  <button type="button" className="ui-link-button" disabled={busy} onClick={onOpen}>Mở đầy đủ bằng chứng và lịch sử</button>
  {error&&<p role="alert" className="ui-notice error">{error}</p>}
  {result?<><p role="status" className={'ui-notice '+(result.partial?'warning':'')}>{result.message}</p>{result.actionId&&<p>Mã hành động: <code>{result.actionId}</code></p>}<p>Sự cố vẫn cần được kiểm tra độc lập trước khi đóng.</p></>:<form onSubmit={save}>
   <label>Biện pháp<select value={action} disabled={busy||!detail} onChange={e=>setAction(e.target.value)}>
    {Object.entries(actions).filter(([key])=>key==='reviewing'||allowed&&detail.evidence.items.length&&(key!=='require-mfa'||target.identitySource!=='ldap')).map(([key,label])=><option key={key} value={key}>{label}</option>)}
   </select></label>
   <label>Lý do và căn cứ<textarea required minLength={10} maxLength={300} disabled={busy} value={note} onChange={e=>setNote(e.target.value)} placeholder="Nêu bằng chứng đã đối chiếu và lý do chọn biện pháp này."/></label>
   <details open className="security-response-terms"><summary>Điều khoản xử lý · {policy.version}</summary><ol>{policy.terms.map(t=><li key={t}>{t}</li>)}</ol></details>
   <label className="security-response-consent"><input type="checkbox" checked={accepted} disabled={busy} onChange={e=>setAccepted(e.target.checked)}/>Tôi đã đối chiếu đối tượng, hiểu tác động và đồng ý các điều khoản trên.</label>
   <div className="ui-dialog-actions"><button type="button" className="ui-button secondary" disabled={busy} onClick={onClose}>Hủy</button><button className={'ui-button '+(action==='disable'?'danger':'')} disabled={busy||!detail||!accepted||note.trim().length<10}>{busy?'Đang xử lý…':actions[action]}</button></div>
  </form>}
 </Dialog>;
}

export function SecurityResponseButton({api,detail,profile,onSaved}){
 const [policy,setPolicy]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const changed=useRef(false);
 if(profile?.role!=='admin'||detail?.origin!=='sqlite'||!['open','reviewing'].includes(detail.state))return null;
 async function open(){setBusy(true);setError('');try{const r=await api('/api/security/live-alerts');setPolicy(r.policy);}catch{setError('Chưa tải được điều khoản xử lý. Hãy thử lại.');}finally{setBusy(false);}}
 function close(){setPolicy(null);if(changed.current){changed.current=false;onSaved?.();}}
 return <><button className="ui-button secondary" disabled={busy} onClick={open}>{busy?'Đang tải điều khoản…':'Xử lý sự cố thủ công'}</button>
  {error&&<p role="alert">{error}</p>}
  {policy&&<ResponseDialog api={api} item={{id:detail.id,kind:detail.type,username:detail.subject.username||'Chưa xác định',count:detail.facts.count}} policy={policy} profile={profile} onClose={close} onOpen={close} onSaved={()=>{changed.current=true;}}/>}
 </>;
}

export default function SecurityLive({api,profile,navigate}){
 const [items,setItems]=useState([]),[total,setTotal]=useState(0),[offline,setOffline]=useState(false),[apiError,setApiError]=useState(null),[selected,setSelected]=useState(null),[policy,setPolicy]=useState(null),[tick,setTick]=useState(0);
 const initialized=useRef(false);
 const seen=useRef(new Map()),busy=useRef(false);
 const canSee=['admin','auditor'].includes(profile.role),isAdmin=profile.role==='admin';
 useEffect(()=>{
  if(!canSee)return;let alive=true,timer;
  async function poll(){
   if(busy.current){timer=setTimeout(poll,3000);return;}
   busy.current=true;let wait=3000;
   try{
    const data=await api('/api/security/live-alerts');if(!alive)return;
    setOffline(false);setPolicy(data.policy);setTotal(data.unread??data.total);
    const fresh=data.items.filter(item=>{
     const unseen=seen.current.get(item.id)!==item.count;
     const recent=Date.now()-Date.parse(item.updatedAt)<30000;
     return unseen&&(initialized.current||recent)&&(!item.readAt||Date.parse(item.readAt)<Date.parse(item.updatedAt));
    }).map(item=>({...item,hideAt:Date.now()+30000}));
    initialized.current=true;
    for(const item of data.items)seen.current.set(item.id,item.count);
    if(seen.current.size>2000){const current=new Set(data.items.map(i=>i.id));for(const id of seen.current.keys())if(!current.has(id))seen.current.delete(id);}
    setItems(previous=>{
     const current=new Map(data.items.map(i=>[i.id,i]));
     return [...fresh,...previous.filter(i=>current.has(i.id)&&current.get(i.id).readAt===i.readAt&&!fresh.some(n=>n.id===i.id)).map(i=>({...current.get(i.id),hideAt:i.hideAt}))].slice(0,3);
    });
   }catch(e){if(alive){setOffline(true);wait=e.status===429?60000:15000;}}
   finally{busy.current=false;if(alive)timer=setTimeout(poll,wait);}
  }
  poll();return()=>{alive=false;clearTimeout(timer);};
 },[api,canSee,profile.id,tick]);
 useEffect(()=>{
  if(!canSee)return;const receive=e=>setApiError(e.detail);
  window.addEventListener('iam:api-error',receive);return()=>window.removeEventListener('iam:api-error',receive);
 },[canSee]);
 useEffect(()=>{
  if(!items.length)return;
  const timer=setTimeout(()=>setItems(prev=>prev.filter(i=>i.hideAt>Date.now())),
    Math.max(0,Math.min(...items.map(i=>i.hideAt))-Date.now()));
  return ()=>clearTimeout(timer);
 },[items]);
 useEffect(()=>{
  if(!apiError)return;
  const timer=setTimeout(()=>setApiError(null),30000);
  return ()=>clearTimeout(timer);
 },[apiError]);
 if(!canSee)return null;
 const open=item=>{
  if(item.notificationId&&!item.readAt){
   api('/api/notifications/'+encodeURIComponent(item.notificationId)+'/read','PATCH',{}).then(()=>{
    setTick(n=>n+1);window.dispatchEvent(new Event('nhip:read'));
   }).catch(()=>setOffline(true));
  }
  setItems(rows=>rows.filter(i=>i.id!==item.id));setSelected(null);navigate('security/'+incidentRoute('sqlite',item.id));};
 return <>
  <aside className="security-live" aria-label="Cảnh báo bảo mật trực tiếp">
   <button className={'security-live-status '+(offline?'offline':'')} onClick={()=>navigate('security/alerts')}>{offline?'Giám sát đang gián đoạn':`Giám sát · ${total} cảnh báo chưa đọc`}</button>
   {offline&&<div className="security-live-card high" role="alert"><strong>Chưa cập nhật được cảnh báo</strong><p>Dữ liệu có thể đã cũ. Không coi mất kết nối là hệ thống an toàn.</p><button onClick={()=>setTick(n=>n+1)}>Kết nối lại</button></div>}
   {apiError&&<div className="security-live-card high" role="alert"><strong>{apiError.status===403?'Thao tác không được phép':apiError.status===401?'Phiên cần được xác thực lại':apiError.status>=500?'Kết nối hoặc dịch vụ gặp lỗi':'Thao tác chưa hoàn tất'}</strong><p>Mã lỗi: {apiError.code}{apiError.requestId&&<> · Mã yêu cầu: <code>{apiError.requestId}</code></>}</p><button onClick={()=>setApiError(null)}>Ẩn thông báo lỗi</button></div>}
   {items.map(item=><section key={item.id} className={'security-live-card '+(['high','critical'].includes(item.severity)?'high':'medium')} role={item.severity==='high'?'alert':'status'}>
    <strong>{item.kind}</strong><p>{item.username} · {item.count} lần · {stamp(item.updatedAt)}</p>
    <div><button onClick={()=>open(item)}>Xem bằng chứng</button>{isAdmin&&policy&&<button onClick={()=>setSelected(item)}>Xử lý thủ công</button>}<button aria-label={'Ẩn thông báo '+item.kind} onClick={()=>setItems(rows=>rows.filter(i=>i.id!==item.id))}>Ẩn</button></div>
   </section>)}
  </aside>
  {selected&&isAdmin&&policy&&<ResponseDialog key={selected.id} api={api} profile={profile} item={selected} policy={policy} onClose={()=>setSelected(null)} onOpen={()=>open(selected)} onSaved={()=>setTick(n=>n+1)}/>}
 </>;
}
