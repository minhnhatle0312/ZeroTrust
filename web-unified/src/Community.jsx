import {Calendar} from './MeetingCalendar.jsx';
import React,{useEffect,useRef,useState} from 'react';
import './community.css';
import {simulateScan} from './rehearsal.mjs';

const samples=[
 ['Khai mạc tuần lễ sáng kiến','Mỗi nhóm mang đến một vấn đề trong công việc và bản thử nghiệm giải pháp. Ban tổ chức dành 5 phút cho mỗi phần trình bày và 10 phút để đồng nghiệp góp ý.',1,'Hội trường A'],
 ['Thư viện mở thêm góc đọc yên tĩnh','Tầng 3 có thêm 20 chỗ ngồi gần cửa sổ và tủ sách trao đổi. Hãy mang một cuốn sách đã đọc để đổi lấy một tựa mới. Thư viện mở từ 8 giờ đến 17 giờ.'],
 ['Họp kế hoạch sản phẩm tháng tới','Nhóm sản phẩm sẽ giới thiệu các thay đổi trên cổng nhân viên. Đại diện từng bộ phận chuẩn bị ba phản hồi từ người dùng để thống nhất thứ tự ưu tiên.',2,'Phòng Sen'],
 ['Chạy bộ gây quỹ học bổng','Câu lạc bộ thể thao mở hai cự ly 3 km và 5 km. Thành viên có thể đăng ký theo nhóm tại quầy lễ tân và nhận áo vào chiều thứ Sáu.'],
 ['Workshop bảo vệ tài khoản cá nhân','Đội vận hành hướng dẫn cách kiểm tra phiên đăng nhập, nhận biết yêu cầu xác thực bất thường và báo mất thiết bị. Mang theo điện thoại để thực hành trên dữ liệu mẫu.',3,'Phòng Lab 2'],
 ['Một ngày không dùng cốc nhựa','Bếp chung đã bổ sung cốc thủy tinh và trạm nước ở mỗi tầng. Nhóm môi trường sẽ tổng hợp lượng rác giảm được sau tuần đầu tiên.'],
 ['Gặp gỡ nhân viên mới','Các bạn mới sẽ gặp người hướng dẫn, làm quen với quy trình đề nghị quyền và tham quan văn phòng. Buổi gặp kết thúc bằng phần hỏi đáp với phòng nhân sự.',5,'Sảnh B'],
 ['Triển lãm ảnh góc làm việc','Tám bộ ảnh do đồng nghiệp thực hiện đang được trưng bày ở hành lang tầng 2. Khách tham quan có thể bình chọn tác phẩm yêu thích tại bảng tin cạnh thang máy.']
];
const stamp=value=>new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'});
function demo(time){
 const today=new Date(Date.parse(time)+7*3600000).toISOString().slice(0,10);
 return samples.map(([title,body,days,place],cover)=>({id:'demo'+cover,title,body,cover,place,name:'Tin minh họa',
   meeting:days?new Date(Date.parse(today+'T09:00:00+07:00')+days*86400000).toISOString():null}));
}
import {NewsCover,CoverEditor} from './NewsCover.jsx';
function Publish({api,onDone,meeting}){
 const [image,setImage]=useState(null),[processing,setProcessing]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[cover,setCover]=useState(meeting?2:0);
 async function submit(e){
  e.preventDefault();if(busy||processing)return;
  const {title,body,start,place}=Object.fromEntries(new FormData(e.currentTarget));
  setBusy(true);setError('');
  try{
   await api('/api/community/news','POST',{title,body,cover,image,meeting:start?new Date(start+':00+07:00').toISOString():null,place});
   onDone(start?.slice(0,10));
  }catch(err){setError(err.message);setBusy(false);}
 }
 return <form className="community-form" onSubmit={submit}>
  <h2>{meeting?'Thông báo cuộc họp':'Soạn bài mới'}</h2>
  {!meeting&&<CoverEditor {...{cover,setCover,image,setImage,setError,processing,setProcessing}}/>}
  <label>Tiêu đề<input required name="title" minLength={3} maxLength={120}/></label>
  <label>Nội dung<textarea required rows={5} name="body" minLength={10} maxLength={3000}/></label>
  <div className="community-row"><label>Giờ họp (UTC+7){!meeting&&' · tùy chọn'}<input type="datetime-local" name="start" required={meeting}/></label>
  <label>Địa điểm nếu có họp<input name="place" required={meeting} maxLength={100}/></label></div>
  {error&&<p role="alert">{error}</p>}<button className="ui-button" disabled={busy||processing}>{busy?'Đang đăng…':'Đăng cho toàn đơn vị'}</button>
 </form>;
}
function Board({api,tab,nav}){
 const schedule=tab==='meetings';
 const [target,setTarget]=useState(''),[article,setArticle]=useState(null);
 const [data,setData]=useState(null),[error,setError]=useState(''),[revision,refresh]=useState(0),[show,setShow]=useState(false),[query,search]=useState('');
 useEffect(()=>{
  let active=true;
  api('/api/community/news').then(r=>{if(active){setData(r);setError('');}}).catch(e=>{if(active)setError(e.message);});
  return ()=>{active=false;};
 },[api,revision]);
 const fake=data?demo(data.serverTime):[];
 const rows=data?[...data.items,...fake]:[];
 const visible=rows.filter(x=>(x.title+' '+x.body+' '+(x.place||'')).toLowerCase().includes(query.trim().toLowerCase()));
 return <>
  <header className="edition-head"><b>{schedule?'Lịch họp':'Nhịp'}<em>{schedule?'':' nội bộ'}</em></b><span>{data&&new Date(data.serverTime).toLocaleDateString('vi-VN',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Ho_Chi_Minh'})}</span></header>
  <div className="community-row edition-tools"><input type="search" placeholder="Tìm tiêu đề, nội dung, địa điểm" aria-label="Tìm tin và lịch họp" value={query} onChange={e=>{setArticle(null);search(e.target.value);}}/>
  <button className="ui-button secondary" onClick={()=>refresh(r=>r+1)}>Làm mới</button>
  <button className="ui-button secondary" onClick={()=>nav(schedule?'news':'meetings')}>{schedule?'Bản tin':'Xem lịch họp'}</button>
  <button className="ui-button" onClick={()=>setShow(!show)}>{show?'Đóng biểu mẫu':schedule?'Tạo lịch họp':'Đăng tin'}</button></div>
  {show&&<Publish api={api} meeting={schedule} onDone={date=>{setTarget(date||'');setShow(false);search('');refresh(r=>r+1);}}/>}
  {error?<p role="alert">{error} <button onClick={()=>refresh(r=>r+1)}>Tải lại</button></p>:!data?<p>Đang tải…</p>:schedule?
    <Calendar key={target} api={api} initial={target||new Date(Date.parse(data.serverTime)+25200000).toISOString().slice(0,10)} examples={fake} query={query} revision={revision}/>:
    article?<article className="story-reader">
      <button className="ui-link-button" onClick={()=>setArticle(null)}>← Trở lại bản tin</button>
      <h2>{article.title}</h2><small>{article.name}{article.created&&' · '+stamp(article.created)}</small>
      <NewsCover key={article.id} api={api} item={article}/><p>{article.body}</p>
      {article.meeting&&<strong>{stamp(article.meeting)} · {article.place}</strong>}
    </article>:!visible.length?<p>Không có kết quả phù hợp.</p>:
    <div className="edition">{visible.map((x,i)=><article key={x.id}>
     <NewsCover api={api} item={x}/>
     <div><small>{i===0&&<b>TIN NỔI BẬT · </b>}{x.name}{x.created&&' · '+stamp(x.created)}</small>
      <h2><button onClick={()=>setArticle(x)}>{x.title}</button></h2>
      <p>{x.body.slice(0,170)}{x.body.length>170?'…':''}</p>
      <button className="edition-date" onClick={()=>setArticle(x)}>Đọc bài →</button>
      {x.meeting&&<button className="edition-date" onClick={()=>nav('meetings')}>{stamp(x.meeting)} · {x.place} ↗</button>}
     </div>
    </article>)}</div>}

 </>;
}

function CreateRoom({api,people,choose,cancel}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(e){
  e.preventDefault();if(busy)return;
  const form=new FormData(e.currentTarget);
  setBusy(true);
  try{
   const result=await api('/api/community/rooms','POST',{title:form.get('title'),members:form.getAll('members')});
   choose('room:'+result.room);
  }catch(e){setError(e.message);setBusy(false);}
 }
 return <form className="community-form" onSubmit={submit}>
  <h2>Phòng riêng mới</h2>
  <label>Tên phòng<input name="title" placeholder="Ví dụ, Nhóm dự án tháng 12" required minLength={2} maxLength={70}/></label>
  <fieldset><legend>Chọn từ 1 đến 30 đồng nghiệp trong nhóm</legend>
  {people.map(p=><label key={p.id}><input type="checkbox" name="members" value={p.id}/>{p.name} · {p.username}</label>)}
  {!people.length&&<p>Chưa có đồng nghiệp đang hoạt động trong nhóm.</p>}</fieldset>
  {error&&<p role="alert">{error}</p>}
  <div className="community-row"><button className="ui-button" disabled={busy||!people.length}>Tạo phòng</button>
  <button type="button" className="ui-button secondary" disabled={busy} onClick={cancel}>Hủy</button></div>
 </form>;
}
function Room({api,profile,peer,choose}){
 const [data,setData]=useState(null),[body,setBody]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[offline,setOffline]=useState(false),[revision,refresh]=useState(0);
 const messages=useRef(null);
 const [creating,create]=useState(false);
 const target=peer.startsWith('room:')?{room:peer.slice(5)}:peer?{peer:peer.slice(3)}:{};
 const query=new URLSearchParams(target).toString();
 useEffect(()=>{
  let active=true,timer;
  async function read(){
   try{
    const result=await api('/api/community/chat'+(query?'?'+query:''));
    if(active){setData(result);setOffline(false);}
   }catch{if(active){setOffline(true);setData(null);}}
   if(active)timer=setTimeout(read,8000);
  }
  read();return ()=>{active=false;clearTimeout(timer);};
 },[api,query,revision]);
 useEffect(()=>{if(messages.current)messages.current.scrollTop=messages.current.scrollHeight;},[data?.items.at(-1)?.id]);
 async function submit(e){
  e.preventDefault();setBusy(true);setError('');
  try{await api('/api/community/chat','POST',{body,...target});setBody('');refresh(r=>r+1);}
  catch(e){setError(e.message);}finally{setBusy(false);}
 }
 if(creating&&data)return <CreateRoom api={api} people={data.people} choose={choose} cancel={()=>create(false)}/>;
 const label=target.room?data?.rooms.find(r=>String(r.id)===target.room)?.title:target.peer?data?.people.find(p=>p.id===target.peer)?.name:'Phòng chung';
 return <section className="chat-layout">
  <aside>
   <button className="ui-button" disabled={busy||!data} onClick={()=>create(true)}>＋ Tạo phòng riêng</button>
   <nav aria-label="Cuộc trò chuyện">
    <button disabled={busy} aria-pressed={!peer} onClick={()=>choose('')}># Phòng chung</button>
    <small>PHÒNG RIÊNG</small>
    {data?.rooms.map(r=><button key={r.id} disabled={busy} aria-pressed={target.room===String(r.id)} onClick={()=>choose('room:'+r.id)}># {r.title}</button>)}
    <small>TIN NHẮN TRỰC TIẾP</small>
    {data?.people.map(p=><button key={p.id} disabled={busy} aria-pressed={target.peer===p.id} onClick={()=>choose('dm:'+p.id)}>{p.name} · {p.username}</button>)}
   </nav>
  </aside>
  <div className="chat-thread">
   <h2>{label||'Đang mở cuộc trò chuyện…'}</h2>
   {data?.members?<details><summary>{data.members.length} thành viên · Chỉ người được mời</summary>{data.members.map(m=><small key={m.username}>{m.name} · {m.username}</small>)}</details>:<small>{peer?'Tin nhắn trực tiếp':'Toàn đơn vị có thể đọc'}</small>}
  <div className="community-log" role="log" ref={messages}>
   {!data?<p>{offline?'Không tải được phòng. Đang thử lại…':'Đang kết nối…'}</p>:!data.items.length?<p>Chưa có tin nhắn.</p>:data.items.map(x=><div className={profile.id===x.author?'mine':''} key={x.id}><small>{x.name} · {stamp(x.created)}</small><p>{x.body}</p></div>)}
  </div>
  <form className="community-row" onSubmit={submit}><input aria-label="Tin nhắn" placeholder={peer?'Gửi riêng…':'Nhắn cho toàn đơn vị…'} maxLength={800} value={body} disabled={busy} onChange={e=>setBody(e.target.value)}/><button className="ui-button" disabled={!data||busy||!body.trim()}>Gửi</button></form>
  {error&&<p role="alert">{error}</p>}
  </div>
 </section>;
}
const cases=[
 ['Dùng lại QR','Mã còn 20 giây nhưng đã được dùng một lần.',false,'Mỗi mã chỉ ghi nhận một lượt. Kiểm tra trạng thái đã dùng và số dòng bảng công.'],
 ['Đổi mạng','Điện thoại chính ký đúng mã mới, phiên hợp lệ, IP thay đổi.',true,'Ghi giờ và cảnh báo thay đổi IP nếu có lượt trước để đối chiếu.'],
 ['Thiết bị phụ','Máy đã liên kết nhưng không còn là thiết bị chính.',false,'Kiểm tra thiết bị chính trước khi ghi giờ.'],
 ['Phiên cũ','Tài khoản đã bị thu hồi phiên sau khi đăng nhập.',false,'Kiểm tra thời điểm thu hồi và yêu cầu đăng nhập lại.'],
 ['Tin nhắn riêng','Đồng nghiệp cùng nhóm muốn đọc cuộc trò chuyện giữa hai người khác.',false,'Chỉ hai thành viên cuộc trò chuyện được đọc.'],
 ['Mạo danh tác giả','Bài đăng kèm trường tác giả do người gửi tự chọn.',false,'API chỉ lấy tác giả từ danh tính của phiên.'],
 ['Phòng chung','Nhân viên đang hoạt động gửi nội dung hợp lệ vào phòng chung.',true,'Lưu nội dung và ghi sự kiện gửi tin.']
];
const initial={session:true,primary:true,network:false,code:'open'};
function Simulator(){
 const [sample,change]=useState(initial),[log,record]=useState([]);
 function run(){
  const result=simulateScan(sample);
  record(previous=>[{...sample,...result},...previous].slice(0,10));
  if(result.allowed)change({...sample,code:'used'});
 }
 return <section className="panel">
  <h2>Mô phỏng quét QR</h2>
  <p>Giả sử chữ ký hợp lệ và đã có lượt chấm công trước. Thử quét hai lần liên tiếp hoặc đổi từng điều kiện. Kết quả chỉ xuất hiện tại đây.</p>
  <div className="community-row">
   {Object.entries({session:'Phiên còn hiệu lực',primary:'Thiết bị chính',network:'Đổi IP'}).map(([key,label])=>
    <label key={key} style={{display:'flex'}}><input type="checkbox" checked={sample[key]} onChange={e=>change({...sample,[key]:e.target.checked})}/>{label}</label>)}
  </div>
  <div className="community-row">
   <select aria-label="Trạng thái mã giả lập" value={sample.code} onChange={e=>change({...sample,code:e.target.value})}>
    <option value="open">Mã mới</option><option value="used">Đã sử dụng</option><option value="expired">Hết hạn</option>
   </select>
   <button className="ui-button" onClick={run}>Quét thử</button>
   <button className="ui-button secondary" onClick={()=>{change(initial);record([]);}}>Đặt lại mô phỏng</button>
  </div>
  <div aria-live="polite">{log.map((x,i)=><p key={i}><b>{x.allowed?'Cho phép':'Từ chối'} · {x.reason}</b>
   <small>{x.session?'Phiên hợp lệ':'Phiên thu hồi'} · {x.primary?'Máy chính':'Máy phụ'} · {x.network?'Đổi IP':'Giữ IP'} · {{open:'Mã mới',used:'Mã đã dùng',expired:'Mã hết hạn'}[x.code]}</small></p>)}</div>
 </section>;
}
function Lab(){
 const [answers,set]=useState({});
 return <><Simulator/><div className="community-row"><strong role="status">Đúng {cases.filter((x,i)=>answers[i]===x[2]).length} / {cases.length}</strong>
 <button className="ui-button secondary" onClick={()=>set({})}>Làm lại</button></div>
 <div className="news-grid">{cases.map(([title,detail,allow,reason],i)=><article className="panel" key={title}><small>Tình huống 0{i+1}</small><h2>{title}</h2><p>{detail}</p>
 {i in answers?<p role="status"><b>{answers[i]===allow?'Đúng':'Chưa đúng'} · {allow?'Cho phép':'Từ chối'}</b> — {reason}</p>:<div className="community-row">{[true,false].map(v=><button key={String(v)} className="ui-button secondary small" onClick={()=>set({...answers,[i]:v})}>{v?'Cho phép':'Từ chối'}</button>)}</div>}</article>)}</div></>;
}
export default function Community(props){
 const [peer,choose]=useState('');
 return <div className="community">{props.tab==='lab'?<Lab/>:props.tab==='chat'?<Room {...props} key={peer} peer={peer} choose={choose}/>:<Board {...props}/>}</div>;
}
