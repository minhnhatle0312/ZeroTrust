import React,{useEffect,useMemo,useState} from 'react';
import {dateLabel,shiftDay,roster,exportRoster} from './attendance-report.mjs';
import AttendanceQr from './AttendanceQr.jsx';
import './attendance-management.css';

export default function AttendanceManagement({api,profile,nav}){
 const today=new Date(Date.parse(profile.serverTime)+25200000).toISOString().slice(0,10);
 const [from,start]=useState(today),[to,end]=useState(today),[data,setData]=useState(null);
 const [role,setRole]=useState('');
 const [query,search]=useState(''),[team,setTeam]=useState(''),[filter,select]=useState('all'),[page,go]=useState(0);
 const [error,setError]=useState(''),[revision,refresh]=useState(0),[printing,print]=useState(false),[show,setShow]=useState(false);
 const valid=from&&to&&to<=today&&from<=to&&to<=shiftDay(from,30);
 const single=day=>{start(day);end(day);setShow(false);};
 useEffect(()=>{
  let active=true,timer;
  setData(null);setError('');
  async function load(){
   try{
    const result=await api('/api/team/attendance?from='+from+'&to='+to);
    if(active){setData(result);setError('');}
   }catch(e){if(active){setError(e.message);setData(null);}}
   if(active&&(to===today||show))timer=setTimeout(load,15000);
  }
  if(valid)load();
  return ()=>{active=false;clearTimeout(timer);};
 },[api,from,to,today,valid,revision,show]);
 useEffect(()=>go(0),[from,to,query,team,role,filter]);
 const rows=useMemo(()=>data?roster(data):[],[data]);
 const base=rows.filter(r=>(!role||r.role===role)&&(!team||r.team===team)&&[r.name,r.username].join(' ').toLowerCase().includes(query.toLowerCase().trim()));
 const filters={
  all:['Tất cả',()=>true],qr:['Đã quét QR trong ngày',r=>r.scanned],present:['Đã có công',r=>r.hasRecord],
  inside:['Đang có mặt',r=>r.status==='Đang có mặt'],absent:['Chưa có công',r=>!r.hasRecord],
  missing:['Thiếu giờ ra',r=>r.status==='Thiếu giờ ra'],late:['Đi trễ',r=>r.late>0],extra:['Quét bổ sung',r=>r.extra],
  pending:['Chờ duyệt',r=>r.correction==='Chờ duyệt']
 };
 const list=base.filter(filters[filter][1]),pages=Math.max(1,Math.ceil(list.length/25)),index=Math.min(page,pages-1);
 async function download(){
  print(true);
  try{await exportRoster(list,data);}catch{setError('Không tạo được PDF. Kiểm tra trình duyệt và thử lại.');}finally{print(false);}
 }
 return <section className="panel attendance-management">
  <div className="roster-controls">
   <label>Từ ngày<input type="date" value={from} max={today} onChange={e=>single(e.target.value)}/></label>
   <label>Đến ngày<input type="date" value={to} min={from} max={today} onChange={e=>{end(e.target.value);setShow(false);}}/></label>
   <button className="btn secondary" onClick={()=>single(today)}>Hôm nay</button>
   <button className="btn secondary" onClick={()=>single(shiftDay(today,-1))}>Hôm qua</button>
   <button className="btn secondary" onClick={()=>refresh(r=>r+1)}>Làm mới</button>
   <button className="btn primary" disabled={!valid||!list.length||printing} onClick={download}>{printing?'Đang tạo…':'Xuất PDF · '+list.length}</button>
  </div>
  {!valid&&<p role="alert">Chọn từ 1 đến 31 ngày, không vượt quá hôm nay.</p>}
  {error&&<p role="alert">{error}</p>}
  <div className="roster-controls">
   <input type="search" placeholder="Tìm tên hoặc tài khoản" aria-label="Tên hoặc tài khoản" value={query} onChange={e=>search(e.target.value)}/>
   <select aria-label="Nhóm" value={team} onChange={e=>setTeam(e.target.value)}><option value="">Tất cả nhóm</option>
    {[...new Set(data?.members.map(m=>m.team))].map(t=><option key={t}>{t}</option>)}</select>
   <select aria-label="Vai trò" value={role} onChange={e=>setRole(e.target.value)}>
    <option value="">Tất cả vai trò</option><option value="employee">Nhân viên</option>
    <option value="manager">Quản lý</option><option value="admin">Admin</option><option value="auditor">Kiểm toán</option>
   </select>
   <select aria-label="Lọc chấm công"  value={filter} onChange={e=>select(e.target.value)}>{Object.entries(filters).map(([id,[label]])=><option key={id} value={id}>{label}</option>)}</select>
   <button className="ui-link-button" onClick={()=>nav('team')}>Duyệt đơn điều chỉnh →</button>
  </div>
  {valid&&profile.role==='admin'&&from===to&&from<today&&from>=shiftDay(today,-31)&&
    <button className="btn secondary" onClick={()=>setShow(v=>!v)}>{show?'Ẩn bảng QR':'Bổ sung công bằng QR · '+dateLabel(from)}</button>}
  {show&&valid&&profile.role==='admin'&&<AttendanceQr api={api} supplementDay={from} key={from}/>}
  {!data&&valid&&!error&&<p>Đang tải danh sách…</p>}
  {data&&<>
   <div className="roster-counts">{['all','qr','present','inside','absent'].map(id=><button key={id} aria-pressed={filter===id} onClick={()=>select(id)}>
    <strong>{base.filter(filters[id][1]).length}</strong>{filters[id][0]}</button>)}</div>
   <p>{from!==to?'Số liệu tính theo lượt người/ngày. ':''}Có mặt dựa trên lượt vào chưa có giờ ra hôm nay. Ngày chưa có công cần đối chiếu lịch nghỉ. Danh sách dựa trên thành viên hiện tại và các bản ghi trong kỳ.</p>
   <div className="roster-scroll"><table><thead><tr>{['Ngày','Nhân viên','Trạng thái','Giờ vào – ra','Lượt quét thực tế','Điều chỉnh'].map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{list.slice(index*25,index*25+25).map(r=><tr key={r.day+r.id}>
     <td>{dateLabel(r.day)}</td><td><strong>{r.name}</strong><small>{r.username} · {r.team}</small></td>
     <td><span className={r.hasRecord?'roster-in':'roster-out'}>{r.status}</span>{r.late>0&&<small>Trễ {r.late} phút</small>}</td>
     <td>{r.hours}</td><td>{r.evidence}</td><td>{r.correction||'—'}</td>
    </tr>)}</tbody>
   </table></div>
   {!list.length&&<p>Không có kết quả theo bộ lọc.</p>}
   <div className="roster-controls"><span>{list.length} dòng · Trang {index+1}/{pages}</span>
    <button className="btn secondary" disabled={!index} onClick={()=>go(index-1)}>Trước</button>
    <button className="btn secondary" disabled={index+1>=pages} onClick={()=>go(index+1)}>Sau</button>
    <small>Cập nhật {new Date(data.serverTime).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</small>
   </div>
  </>}
 </section>;
}
