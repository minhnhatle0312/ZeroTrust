import React, {useEffect,useRef,useState} from 'react'
import {summarize} from './security-summary.mjs'
import './security-charts.css'

function IdentitySummary({remote}){
  if(remote.error)return <p role="alert">Chưa tải được thống kê danh tính. <button onClick={remote.reload}>Thử lại</button></p>
  if(!remote.data||remote.loading)return <p role="status">Đang cập nhật thống kê danh tính…</p>
  const {login,users,sessions,series,observedAt}=remote.data
  const max=Math.max(1,...series.map(d=>d.success+d.failure))
  return <section className="zt-identity" aria-label="Thống kê danh tính">
    <div className="zt-metrics">
      {[
        ['Đăng nhập thành công',login.success,'Sự kiện đã đồng bộ'],
        ['Đăng nhập thất bại',login.failure,'Sự kiện đã đồng bộ'],
        ['Phiên ứng dụng',sessions.available?sessions.count:'—',!sessions.available?'Chưa xác nhận':sessions.complete?'Đã loại phiên trùng':'Dữ liệu một phần'],
        ['Yêu cầu MFA',users.mfaRequired+' / '+users.total,'Theo chính sách cục bộ']
      ].map(([label,count,hint])=><div key={label}><span>{label}</span><strong>{count}</strong><small>{hint}</small></div>)}
    </div>
    <article>
      <h2>Đăng nhập theo ngày</h2>
      <p>Tối đa 14 ngày có sự kiện · UTC+7 · Ghi nhận lúc {new Date(observedAt).toLocaleTimeString('vi-VN')}</p>
      <div className="zt-legend"><span>Thành công</span><span>Thất bại</span></div>
      {!series.length?<p>Chưa có sự kiện danh tính đã đồng bộ.</p>:
        <div className="zt-days">{series.map(({day,success,failure})=>
          <div key={day}>
            <b>{success} / {failure}</b>
            <div className="zt-column"><i style={{height:100*failure/max+'%'}}/><i style={{height:100*success/max+'%'}}/></div>
            <span>{day?day.slice(8,10)+'/'+day.slice(5,7):'—'}</span>
          </div>)}</div>}
    </article>
  </section>
}

export function Presentation({events,alerts,openCount,updated,loading,error,refresh,close,analytics}){
  const dialog=useRef(null)
  const [confirm,setConfirm]=useState(false)
  const [identity,setIdentity]=useState(false)
  useEffect(()=>{
    const node=dialog.current
    node.showModal()
    return ()=>node.close()
  },[])
  return <dialog ref={dialog} className="zt-screen" aria-label="Trình chiếu bảo mật" onCancel={e=>{e.preventDefault();setConfirm(v=>!v)}}>
    <div className="zt-board">
      <header className="zt-banner">
        <div><small>NHỊP SECURITY &nbsp; / &nbsp; TỔNG QUAN</small><h1>Giám sát truy cập</h1>
          <span role="status">{error?'Cập nhật lỗi · Đang giữ số liệu cũ':loading?'Đang cập nhật…':'Cập nhật lúc '+updated.toLocaleTimeString('vi-VN')}</span>
        </div>
        <div className="zt-open"><strong>{openCount}</strong> Cảnh báo đang mở</div>
        <div className="zt-controls">
          <button onClick={refresh} disabled={loading}>Làm mới</button>
          <button onClick={()=>setConfirm(true)}>Thoát trình chiếu</button>
        </div>
      </header>
      {confirm&&<div className="zt-confirm" role="alert">
        <strong>Trang chính có thông tin cá nhân. Hãy dừng quay trước khi thoát.</strong>
        <button onClick={()=>setConfirm(false)}>Tiếp tục</button><button onClick={close}>Về trang chính</button>
      </div>}
      <div className="zt-switch" role="group" aria-label="Chọn bảng số liệu">
        <button aria-pressed={!identity} onClick={()=>setIdentity(false)}>Truy cập</button>
        <button aria-pressed={identity} onClick={()=>setIdentity(true)}>Đăng nhập & MFA</button>
      </div>
      <div hidden={identity}><SecurityCharts events={events} alerts={alerts}/></div>
      {identity&&<IdentitySummary remote={analytics}/>}
    </div>
  </dialog>
}

export default function SecurityCharts({events, alerts, navigate}) {
  const [limit,setLimit] = useState(100)
  const {decisions,levels,total} = summarize(events, alerts, limit)
  const percent = n => total ? 100*n/total : 0
  const allowed = percent(decisions[0])
  const known = allowed + percent(decisions[1])
  const peak = Math.max(1,...levels)
  return <section className="zt-charts" aria-label="Phân tích bảo mật">
    <header><div><h2>Hoạt động gần đây</h2><small>Sự kiện theo thứ tự ghi nhận · Cảnh báo theo lần cập nhật</small></div>
      <select aria-label="Giới hạn bản ghi mỗi nguồn" value={limit} onChange={e=>setLimit(Number(e.target.value))}>
        {[20,50,100].map(n=><option key={n} value={n}>Tối đa {n} mỗi nguồn</option>)}
      </select>
    </header>
    <article className="ui-panel"><h3>Quyết định truy cập</h3>
      {total ? <div className="zt-split">
        <div className="zt-ring" style={{background:`conic-gradient(#108576 ${allowed}%,#d24763 0 ${known}%,#8592a6 0)`}}>
          <strong>{percent(decisions[1]).toLocaleString('vi-VN',{maximumFractionDigits:1})}%<small>Từ chối</small></strong>
        </div>
        <div>{['Cho phép','Từ chối','Khác'].map((label,i)=><div className="zt-key" key={label}>
          <i style={{background:['#108576','#d24763','#8592a6'][i]}}/>{label}<b>{decisions[i]}</b>
        </div>)}</div>
      </div> : <p>Chưa có sự kiện để tính tỷ lệ.</p>}
      {navigate&&<button className="ui-link-button" onClick={()=>navigate('events')}>Xem nhật ký →</button>}
    </article>
    <article className="ui-panel"><h3>Mức độ cảnh báo · {Math.min(limit,alerts.length)}</h3>
      {alerts.length ? <div className="zt-bars">{['Nghiêm trọng','Cao','Trung bình','Thấp','Khác'].map((label,i)=>
        <div key={label}>{label}<span><i style={{width:100*levels[i]/peak+'%',background:['#ac295d','#e07142','#e7ae39','#138c89','#8592a6'][i]}}/></span><b>{levels[i]}</b></div>
      )}</div> : <p>Chưa có cảnh báo trong dữ liệu đã tải.</p>}
      {navigate&&<button className="ui-link-button" onClick={()=>navigate('alerts')}>Điều tra cảnh báo →</button>}
    </article>
    {total>0&&<article className="ui-panel zt-trail">
      <div><h3>Chuỗi quyết định · {total} yêu cầu</h3><small>Cũ hơn → Mới nhất · Mỗi ô là một yêu cầu, theo thứ tự ghi nhận</small></div>
      <div className="zt-sequence">{events.slice(0,limit).reverse().map(({decision},i)=>
        <span key={i} className={decision==='ALLOW'?'allow':decision==='DENY'?'deny':'other'}
          title={`Yêu cầu ${i+1} · ${decision==='ALLOW'?'Cho phép':decision==='DENY'?'Từ chối':'Khác'}`}/>)}</div>
      <small>Đường chéo biểu thị yêu cầu bị từ chối. Màu xám biểu thị kết quả khác.</small>
    </article>}
  </section>
}
