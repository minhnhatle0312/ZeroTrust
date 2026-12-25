import React,{useEffect,useState} from 'react';
import './meeting-calendar.css';

const day=value=>new Date(Date.parse(value)+7*3600000).toISOString().slice(0,10);
const hour=value=>new Date(value).toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit'});
const label=value=>value.split('-').reverse().join('/');
const endpoint='/api/community/meetings';
const changed=()=>window.dispatchEvent(new Event('nhip:meetings'));
export function MeetingReminder({api}){
 const [next,setNext]=useState(null);
 useEffect(()=>{
  let live=true,revision=0,hide;
  const notified=new Set();
  async function refresh(){
   const seq=++revision;
   try{
    const {meetings,serverTime}=await api(endpoint);
    if(!live||seq!==revision)return;
    const soon=meetings.filter(m=>m.answer==='yes'&&Date.parse(m.meeting)-Date.parse(serverTime)<=15*60000);
    const fresh=soon.filter(m=>!notified.has(m.id));
    if(fresh.length){
      fresh.forEach(m=>notified.add(m.id));
      setNext(fresh);clearTimeout(hide);hide=setTimeout(()=>setNext(null),30000);
    }else setNext(old=>old?.filter(m=>soon.some(x=>m.id===x.id)));
   }catch{ /* Retry on the next poll. */ }
  }
  refresh();const timer=setInterval(refresh,30000);
  window.addEventListener('nhip:meetings',refresh);
  return ()=>{live=false;clearTimeout(hide);clearInterval(timer);window.removeEventListener('nhip:meetings',refresh);};
 },[api]);
 return next?.length?<aside className="meeting-reminder" role="status">
  <strong>Sắp đến giờ họp</strong>
  {next.map(m=><p key={m.id}>{hour(m.meeting)} · {m.title} · {m.place}</p>)}
  <a href="#/work/meetings" onClick={()=>setNext(null)}>Mở lịch họp</a>
  <button onClick={()=>setNext(null)}>Ẩn</button>
 </aside>:null;
}

export function Calendar({api,initial,query,revision,examples}){
 const [selected,select]=useState(initial),[rows,setRows]=useState([]),[now,setNow]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const month=selected.slice(0,7),[y,m]=month.split('-').map(Number);
 const count=new Date(Date.UTC(y,m,0)).getUTCDate(),offset=(new Date(Date.UTC(y,m-1,1)).getUTCDay()+6)%7;
 const move=delta=>select(new Date(Date.UTC(y,m-1+delta,1)).toISOString().slice(0,10));
 useEffect(()=>{
  let active=true;
  async function load(){
   try{
    const result=await api(endpoint+'?month='+month);
    if(active){setRows(result.meetings);setNow(result.serverTime);setError('');}
   }catch(e){if(active)setError(e.message);}
  }
  setRows([]);load();const timer=setInterval(load,30000);
  return ()=>{active=false;clearInterval(timer);};
 },[api,month,revision]);
 async function reply(item,answer){
  setBusy(true);
  try{
    await api(endpoint+'/'+item.id+'/reply','POST',{answer});
    setRows(old=>old.map(x=>x.id===item.id?{...x,answer}:x));setError('');changed();
  }catch(e){setError(e.message);}finally{setBusy(false);}
 }
 const today=now?day(now):initial;
 const visible=[...rows,...examples.filter(x=>x.meeting&&day(x.meeting).startsWith(month))].filter(x=>
   (x.title+' '+x.body+' '+x.place).toLowerCase().includes(query.trim().toLowerCase())).sort((a,b)=>a.meeting.localeCompare(b.meeting));
 const list=visible.filter(x=>day(x.meeting)===selected);
 const coming=visible.filter(x=>typeof x.id==='number'&&x.meeting>now&&x.answer!=='no');
 return <div className="meeting-layout">
  <div>
   <div className="month-tools">
    <button aria-label="Tháng trước" disabled={month==='2000-01'} onClick={()=>move(-1)}>‹</button>
    <input type="month" min="2000-01" max="2099-12" aria-label="Tháng và năm" value={month} onChange={e=>{if(/^20[0-9]{2}-[0-9]{2}$/.test(e.target.value))select(e.target.value+'-01');}}/>
    <button aria-label="Tháng sau" disabled={month==='2099-12'} onClick={()=>move(1)}>›</button>
    <button onClick={()=>select(today)}>Hôm nay</button>
   </div>
   <div className="month-grid">
    {['T2','T3','T4','T5','T6','T7','CN'].map(d=><strong key={d}>{d}</strong>)}
    {Array.from({length:count},(_,i)=>{
     const date=month+'-'+String(i+1).padStart(2,'0'),events=visible.filter(x=>day(x.meeting)===date);
     return <button key={date} aria-pressed={selected===date} aria-current={today===date?'date':undefined}
       style={i===0?{gridColumnStart:offset+1}:undefined} onClick={()=>select(date)}>
       {i+1}{events.length>0&&<span>{events.length} lịch</span>}</button>;
    })}
   </div>
   <h2>Sắp tới trong tháng</h2>
   {coming.length?coming.map(x=><button className="meeting-short" key={x.id} onClick={()=>select(day(x.meeting))}>
     {label(day(x.meeting))} · {hour(x.meeting)} — {x.title}</button>):<p>Chưa có cuộc họp sắp tới.</p>}
  </div>
  <div>
   <h2>Ghi chú ngày {label(selected)}</h2>
   <p>Lịch theo giờ Việt Nam. Nhắc trước 15 phút khi bạn chọn tham gia và đang mở ứng dụng.</p>
   {error&&<p role="alert">{error}</p>}
   {!list.length&&<p>Không có lịch phù hợp trong ngày này.</p>}
   {list.map(x=><article className="meeting-note" key={x.id}>
    <strong>{hour(x.meeting)} · {x.place}</strong>
    <h2>{x.title}</h2><p>{x.body}</p><small>{x.name}</small>
    {typeof x.id==='number'&&<><strong>{x.answer==='yes'?'Đã xác nhận tham gia':x.answer==='no'?'Không tham gia':'Chưa phản hồi'}</strong>
    {x.meeting>now&&<div className="community-row">{['yes','no'].map(a=><button disabled={busy} aria-pressed={x.answer===a} key={a} onClick={()=>reply(x,a)}>{a==='yes'?'Tham gia':'Không tham gia'}</button>)}</div>}</>}
   </article>)}
  </div>
 </div>;
}
