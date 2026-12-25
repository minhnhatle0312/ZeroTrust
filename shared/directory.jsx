import React,{useEffect,useState} from 'react';
import {Badge,DataTable,Dialog,Empty,Search,StatCard} from './ui.jsx';
import {dateTime,roleLabels} from './data.mjs';
import './directory.css';

const stateLabels={active:'Nguồn đang active',disabled:'Nguồn đã vô hiệu hóa',missing:'Không còn thấy ở nguồn',pending:'Chờ xác nhận thu hồi',maintenance:'Đang bảo trì danh tính',conflict:'Xung đột ánh xạ',pending_job:'Đã xếp lịch',running:'Đang đồng bộ',synced:'Đã đối chiếu',partial:'Cần kiểm tra thêm',failed:'Đồng bộ thất bại'};
const jobLabel=s=>s==='pending'?stateLabels.pending_job:stateLabels[s] || 'Chưa có lượt đồng bộ';
function DirectoryUsers({items,columns}){
  if(!items.length)return <Empty title="Chưa có hồ sơ LDAP phù hợp"/>;
  return <div className="ui-table-scroll"><table className="ui-table" aria-label="Danh bạ LDAP"><thead><tr>{columns.map(c=><th key={c.key} scope="col">{c.label}</th>)}</tr></thead><tbody>{items.map(u=><tr key={u.id}>{columns.map(c=><td key={c.key}>{c.render?c.render(u):u[c.key]}</td>)}</tr>)}</tbody></table></div>;
}

export function DirectoryPanel({api,canManage=false,view='users',revision=0}) {
  const [status,setStatus]=useState(null),[users,setUsers]=useState({items:[],total:0}),[jobs,setJobs]=useState([]),[query,setQuery]=useState(''),[state,setState]=useState(''),[page,setPage]=useState(1),[version,setVersion]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState(null),[sync,setSync]=useState(false),[mode,setMode]=useState('full'),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const limit=20;
  useEffect(()=>{
    let active=true;setLoading(true);
    const timer=setTimeout(async()=>{
      try{
        const p=new URLSearchParams({page:String(page),limit:String(limit),q:query.trim(),...(state?{state}:{})});
        const [current,list,history]=await Promise.all([api('/api/security/directory'),api('/api/security/directory/users?'+p),api('/api/security/directory/jobs')]);
        if(active){setStatus(current);setUsers(list);setJobs(history.items);setError(null);if(page>1&&list.total<=(page-1)*limit)setPage(Math.max(1,Math.ceil(list.total/limit)));}
      }catch(e){if(active)setError(e);}finally{if(active)setLoading(false);}
    },250);
    return()=>{active=false;clearTimeout(timer);};
  },[api,view,query,state,page,version,revision]);
  useEffect(()=>{
    if(!['pending','running'].includes(status?.lastJob?.state))return;
    const timer=setInterval(()=>{if(document.visibilityState==='visible')setVersion(v=>v+1);},5000);
    return()=>clearInterval(timer);
  },[status?.lastJob?.state]);
  async function submit(e){e.preventDefault();if(busy)return;setBusy(true);setError(null);try{const result=await api('/api/security/directory/sync','POST',{mode,note:note.trim()});setMessage(result.message);setStatus(current=>({...current,lastJob:result.job}));setSync(false);setNote('');setVersion(v=>v+1);}catch(e){setError(e);}finally{setBusy(false);}}
  const userColumns=[
    {key:'name',label:'Danh tính',render:u=><><strong>{u.name}</strong><small>{u.username}</small><small>{u.email}</small></>},
    {key:'team',label:'Nhóm / nguồn',render:u=><><strong>{u.team}</strong><Badge>OpenLDAP · READ_ONLY</Badge></>},
    {key:'role',label:'Vai trò',render:u=><><Badge>{roleLabels[u.role]}</Badge><small>{u.groups.join(', ') || 'Chưa có nhóm hợp lệ'}</small></>},
    {key:'directory_status',label:'Trạng thái',render:u=><><Badge tone={u.directory_status==='active'?'green':u.directory_status==='disabled'?'rose':'amber'}>{stateLabels[u.directory_status] || u.directory_status}</Badge>{u.disabled&&<small>Ứng dụng đang khóa riêng</small>}</>},
    {key:'directory_synced_at',label:'Đối chiếu gần nhất',render:u=>dateTime(u.directory_synced_at)}
  ];
  return <div className="directory-page">
    {!!status?.unlinked&&<div className="ui-notice warning" role="status">Có {status.unlinked} hồ sơ LDAP chưa liên kết với nguồn hiện tại. Cần đối chiếu danh tính; đồng bộ không tự ghép theo tên hoặc cấp quyền cho các hồ sơ này.</div>}
    {error&&users.items.length>0&&<p role="status">Danh sách đang hiển thị là lần tải thành công trước đó, chưa xác nhận được dữ liệu mới.</p>}
    {['pending','running'].includes(status?.lastJob?.state)&&<p role="status">Lượt đồng bộ đang xử lý. Kết quả được kiểm tra lại mỗi 5 giây khi cửa sổ đang mở.</p>}
    <section className="directory-intro"><div><Badge tone={status?.configured?'blue':'amber'}>{status?.configured?'Đã khai báo nguồn':'Chưa cấu hình LDAP'}</Badge><h2>Một nguồn danh tính. Quyền truy cập được đối chiếu.</h2><p>Thuộc tính, nhóm và mật khẩu do LDAP quản lý. Keycloak xác thực; ứng dụng kiểm tra nguồn và quyền trước khi nhận yêu cầu.</p></div><div className="directory-buttons"><button className="ui-button secondary" disabled={loading||busy} onClick={()=>setVersion(v=>v+1)}>Làm mới dữ liệu LDAP</button>{canManage&&<button className="ui-button" disabled={!status?.configured||loading||busy||['pending','running'].includes(status?.lastJob?.state)} onClick={()=>{setSync(true);setError(null);}}>Đồng bộ LDAP</button>}</div></section>
    {message&&<div className="ui-notice" role="status">{message}<button onClick={()=>setMessage('')}>Đóng</button></div>}
    {error&&<div className="ui-notice error" role="alert"><span>{error.message}{error.requestId&&<small> · Mã đối chiếu: {error.requestId}</small>}</span><button onClick={()=>setVersion(v=>v+1)}>Thử lại</button></div>}
    {status?.connection?.status==='unavailable'&&<div className="ui-notice warning" role="status">Chưa đọc được cấu hình nguồn hiện tại. Danh sách bên dưới là dữ liệu đã lưu; xem mốc đối chiếu trước khi sử dụng.</div>}
    {['failed','partial'].includes(status?.lastJob?.state)&&<div className="ui-notice warning" role="status">{status.lastJob.message} · Lượt gần nhất: {dateTime(status.lastJob.finished_at)}</div>}
    {loading&&<p className="directory-loading" role="status">Đang lấy dữ liệu cấu hình và lịch sử đã lưu…</p>}
    {status&&<div className="directory-stats"><StatCard label="Hồ sơ từ LDAP" value={status.users.total} detail="Đã được cấp vào ứng dụng" icon="users"/><StatCard label="Nguồn active" value={status.users.active ?? 0} detail="Trạng thái nguồn; còn kiểm tra khóa/MFA/phiên" icon="shield"/><StatCard label="Cần đối chiếu" value={status.users.issues ?? 0} detail="Thiếu, xung đột hoặc đang bảo trì" icon="alert" tone="amber"/></div>}
    {!status?.configured&&!loading&&<section className="ui-panel"><Empty title="LDAP chưa được cấu hình">Môi trường này chưa khai báo nguồn LDAP. Chưa có hồ sơ không chứng minh LDAP đã kết nối; trạng thái chỉ chuyển khi máy chủ xác nhận được cấu hình.</Empty></section>}
    {view==='users'&&<section className="ui-panel"><div className="ui-panel-heading"><div><h2>Danh bạ LDAP</h2><p>Danh sách hồ sơ LDAP đã được đối chiếu. Chỉ hiển thị trạng thái đã quan sát, không suy ra thiết bị hoặc quyền chưa cấp.</p></div><Badge>{users.total} hồ sơ</Badge></div><div className="ui-toolbar"><Search label="Tìm người dùng LDAP" value={query} onChange={v=>{setQuery(v);setPage(1);}} placeholder="Tìm tên, tài khoản hoặc nhóm…"/><select aria-label="Trạng thái người dùng LDAP" value={state} onChange={e=>{setState(e.target.value);setPage(1);}}><option value="">Tất cả trạng thái nguồn</option>{['active','disabled','conflict','missing','pending','maintenance'].map(s=><option key={s} value={s}>{stateLabels[s]}</option>)}</select><button className="ui-button secondary small" disabled={!query&&!state} onClick={()=>{setQuery('');setState('');setPage(1);}}>Xóa bộ lọc</button></div><DirectoryUsers items={users.items} columns={userColumns}/><div className="directory-pagination"><button className="ui-button secondary small" disabled={loading||page<=1} onClick={()=>setPage(page-1)}>Trang LDAP trước</button><span>Trang {page} / {Math.max(1,Math.ceil(users.total/limit))} · {users.total} hồ sơ tại máy chủ</span><button className="ui-button secondary small" disabled={loading||page*limit>=users.total} onClick={()=>setPage(page+1)}>Trang LDAP sau</button></div></section>}
    {view==='mappings'&&<section className="ui-panel"><div className="ui-panel-heading"><div><h2>LDAP Group → Keycloak Role → Web Resource</h2><p>Mỗi người thuộc đúng một nhóm quyền hợp lệ. Nhóm nhiều quyền, thiếu nhóm hoặc có role trực tiếp sẽ bị chặn để kiểm tra.</p></div><Badge>Không cấp admin từ LDAP</Badge></div><DataTable name="Ánh xạ nhóm LDAP" rows={status?.mappings || []} columns={[{key:'ldapGroup',label:'Nhóm LDAP'},{key:'keycloakPath',label:'Nhóm Keycloak'},{key:'role',label:'Role',render:m=><Badge>{roleLabels[m.role]}</Badge>},{key:'resources',label:'Tài nguyên',render:m=>m.resources.join(' · ')}]}/><p className="directory-note">Thuộc tính ou xác định nhóm nghiệp vụ; employeeType xác định active/disabled; businessCategory=true yêu cầu MFA. Đổi thuộc tính tại nguồn rồi đồng bộ, không sửa cấu hình từ trình duyệt.</p></section>}
    {view==='sync'&&<><section className="ui-panel"><div className="ui-panel-heading"><h2>Trạng thái đồng bộ LDAP</h2><Badge tone={status?.lastJob?.state==='synced'?'green':'amber'}>{jobLabel(status?.lastJob?.state)}</Badge></div><dl className="admin-detail directory-observations"><div><dt>Nguồn danh tính</dt><dd>{status?.provider?.name || status?.name || 'Chưa cấu hình'}</dd></div><div><dt>Chế độ</dt><dd>{status?.editMode || 'Chưa xác nhận'}</dd></div><div><dt>Kết nối Keycloak</dt><dd>{status?.connection?.status==='keycloak_reachable'?'Đọc được cấu hình':status?.connection?.status==='unavailable'?'Chưa đọc được':'Chưa cấu hình'}</dd></div><div><dt>LDAPS</dt><dd>{status?.provider?.connectionUrl || 'Chưa quan sát'}</dd></div><div><dt>Lượt đối chiếu gần nhất</dt><dd>{dateTime(status?.lastJob?.finished_at)}</dd></div><div><dt>Chu kỳ cấu hình</dt><dd>{status?.scheduleSeconds || '—'} giây · cache nguồn {status?.authCacheSeconds || '—'} giây</dd></div></dl><p className="directory-note">Đọc được cấu hình Keycloak chưa chứng minh LDAP bind thành công. Xem kết quả lượt đồng bộ; đang chờ hoặc đang chạy hoặc lỗi không được coi là đã đồng bộ. LDAP ngừng hoạt động có thể bị từ chối tại API sau thời gian cache đã cấu hình.</p></section><section className="ui-panel"><div className="ui-panel-heading"><div><h2>Lịch sử đồng bộ thư mục</h2><p>50 lượt gần nhất. Thất bại giữ hồ sơ đã có; không coi danh sách nguồn là rỗng.</p></div></div><SyncHistory jobs={jobs}/></section></>}
    {sync&&<Dialog title="Đồng bộ nguồn LDAP" description="Đọc từ LDAP qua Keycloak; không ghi ngược hồ sơ hoặc mật khẩu vào LDAP." onClose={()=>setSync(false)} busy={busy}><form onSubmit={submit}><label>Chế độ đồng bộ<select aria-label="Chế độ đồng bộ LDAP" value={mode} onChange={e=>setMode(e.target.value)} disabled={busy}><option value="full">Toàn bộ người dùng nguồn</option><option value="changed">Người dùng có thay đổi tại Keycloak LDAP</option></select></label><p className="ui-form-help">Cả hai chế độ đều đối chiếu nhóm của toàn bộ user đã nhập trong giới hạn quét; thay đổi quyền sẽ thu hồi phiên cũ. Khóa riêng tại ứng dụng được giữ.</p><label>Lý do đồng bộ<textarea aria-label="Lý do đồng bộ LDAP" required minLength={10} maxLength={300} value={note} onChange={e=>setNote(e.target.value)} disabled={busy}/></label>{error&&<p role="alert" className="ui-notice error">{error.message}</p>}<div className="ui-dialog-actions"><button type="button" className="ui-button secondary" disabled={busy} onClick={()=>setSync(false)}>Hủy</button><button className="ui-button" disabled={busy||note.trim().length<10}>{busy?'Đang gửi yêu cầu…':'Xác nhận đồng bộ LDAP'}</button></div></form></Dialog>}
  </div>;
}

function SyncHistory({jobs}){
 const [query,search]=useState(''),[state,filter]=useState(''),[mode,select]=useState(''),[page,go]=useState(1);
 const fold=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('đ','d');
 const issue=j=>['failed','partial'].includes(j.state)||j.error_count>0||j.blocked>0;
 const filtered=jobs.filter(j=>(!state||(state==='issues'?issue(j):j.state===state))&&(!mode||mode===j.mode)&&
   fold([j.note,j.message,jobLabel(j.state),dateTime(j.started_at)].join(' ')).includes(fold(query.trim())));
 const pages=Math.max(1,Math.ceil(filtered.length/10)),current=Math.min(page,pages);
 return <>
 <div className="sync-filters">
  <Search label="Tìm lượt đồng bộ" value={query} onChange={v=>{search(v);go(1);}} placeholder="Tìm ngày, lý do hoặc lỗi…"/>
  <select aria-label="Kết quả đồng bộ" value={state} onChange={e=>{filter(e.target.value);go(1);}}>
   <option value="">Mọi kết quả</option><option value="issues">Cần xử lý ({jobs.filter(issue).length})</option>
   {['pending','running','synced','partial','failed'].map(k=><option key={k} value={k}>{jobLabel(k)}</option>)}
  </select>
  <select aria-label="Lọc chế độ đồng bộ" value={mode} onChange={e=>{select(e.target.value);go(1);}}>
   <option value="">Mọi chế độ</option><option value="full">Toàn bộ</option><option value="changed">Thay đổi</option>
  </select>
  <button className="ui-button secondary small" onClick={()=>{search('');filter('');select('');go(1);}}>Xóa bộ lọc</button>
 </div>
 <DataTable name="Lịch sử đồng bộ LDAP" rows={filtered.slice((current-1)*10,current*10)} columns={[{key:'started_at',label:'Bắt đầu',render:j=>dateTime(j.started_at)},{key:'mode',label:'Chế độ',render:j=>j.mode==='full'?'Toàn bộ':'Thay đổi'},{key:'state',label:'Kết quả',render:j=><Badge tone={j.state==='synced'?'green':j.state==='failed'?'rose':'amber'}>{jobLabel(j.state)}</Badge>},{key:'counts',label:'Hồ sơ',render:j=><>{j.imported} mới · {j.updated} đổi · {j.blocked} chặn · {j.error_count} lỗi</>},{key:'message',label:'Chi tiết',render:j=><><p>{j.message || 'Đang chờ xử lý…'}</p><small>{j.note}</small></>}]} empty="Không có lượt đồng bộ phù hợp"/>
 <div className="directory-pagination"><button className="ui-button small secondary" disabled={current===1} onClick={()=>go(current-1)}>Trang trước</button>
 <span role="status">{filtered.length} / {jobs.length} lượt · Trang {current} / {pages}</span>
 <button className="ui-button small secondary" disabled={current===pages} onClick={()=>go(current+1)}>Trang sau</button></div>
 </>;
}
