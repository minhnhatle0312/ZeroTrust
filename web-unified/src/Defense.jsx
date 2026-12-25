import React,{useEffect,useState} from 'react'
import './defense.css'

const descriptions={
  MULTI_ACCOUNT:['Nhiều tài khoản đăng nhập lỗi','Một IP có lỗi đăng nhập với ít nhất 5 tên tài khoản khác nhau.','Kiểm tra mạng dùng chung và đối chiếu thời điểm trong nhật ký đăng nhập.'],
  LOGIN_RECOVERY:['Thành công sau nhiều lần thất bại','Cùng người dùng và ứng dụng có ít nhất 3 lần lỗi rồi đăng nhập thành công.','Đối chiếu thời điểm với chủ tài khoản trước khi cân nhắc thu hồi phiên.'],
  SESSION_NETWORK:['Phiên đổi địa chỉ mạng','Một phiên có yêu cầu được chấp nhận từ ít nhất 3 địa chỉ IP.','Kiểm tra VPN, proxy và việc chuyển mạng. Thay đổi IP chưa đủ để kết luận chiếm phiên.'],
  ACCESS_BURST:['Vi phạm quyền liên tiếp','Ít nhất 5 lần từ chối thuộc nhóm quyền được theo dõi trong cùng phiên.','Đối chiếu vai trò với tài nguyên và phạm vi nhóm. Kiểm tra trạng thái ghi quản trị.'],
  REVOKED_REUSE:['Tiếp tục dùng phiên đã kết thúc','Từ 2 yêu cầu bị từ chối vì phiên đã thu hồi hoặc SSO kết thúc.','Kiểm tra tab cũ đang mở và thời điểm kết thúc phiên.'],
  WRITE_PAUSED:['Đã chặn ghi quản trị','Có yêu cầu ghi bị tạm dừng theo chính sách giới hạn phiên.','Mở cảnh báo để đối chiếu bằng chứng, thời điểm và chủ thể chịu tác động.'],
}
const integrityLabels={
  consistent:'Các liên kết đã kiểm tra khớp nhau',
  unavailable:'Chưa cài đặt kiểm tra toàn vẹn',
  uncovered:'Chưa có liên kết để đối chiếu',
  mismatch:'Nội dung hoặc liên kết không khớp',
  gap:'Thiếu bản ghi hoặc liên kết',
}
const clock=value=>new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour12:false})
function Integrity({api}){
  const [state,setState]=useState({})
  async function check(){
    setState({loading:true})
    try{setState({result:await api('/api/security/defense/integrity')})}
    catch{setState({failed:true})}
  }
  const r=state.result
  return <section className="ui-panel def-integrity">
    <div><h2>Toàn vẹn nhật ký cục bộ</h2>
      <p>Đối chiếu nội dung và chuỗi SHA-256 của tối đa 500 sự kiện gần nhất trong phạm vi liên kết. Mốc đối chiếu nằm cùng kho dữ liệu.</p></div>
    <button className="ui-button secondary" disabled={state.loading} onClick={check}>{state.loading?'Đang đối chiếu…':'Kiểm tra toàn vẹn'}</button>
    {state.failed&&<p role="alert">Không thể xác minh nhật ký. Hãy kiểm tra kết nối rồi thử lại.</p>}
    {r&&<div role="status" className="def-result" data-ok={r.state==='consistent'}>
      <strong>{integrityLabels[r.state]||'Chưa xác định kết quả'}</strong>
      <p>{clock(r.at)} · {r.checked} bản ghi khớp{r.firstId!=null&&` · Phạm vi #${r.firstId} – #${r.lastId}`}{r.atId!=null&&` · Dừng tại #${r.atId}`}</p>
      {r.earlier&&<p>Còn dữ liệu cũ ngoài phạm vi kiểm tra.</p>}
      {['gap','mismatch'].includes(r.state)&&<p>Giữ nguyên dữ liệu và đối chiếu bản sao độc lập trước khi xử lý.</p>}
    </div>}
  </section>
}
export default function Defense({api,navigate,revision}){
  const [data,setData]=useState(null)
  const [failed,setFailed]=useState(false)
  const [onlyHits,setOnlyHits]=useState(false)
  const [tick,setTick]=useState(0)
  const [loading,setLoading]=useState(true)
  useEffect(()=>{
    let active=true
    setLoading(true)
    api('/api/security/defense').then(result=>{if(active){setData(result);setFailed(false)}})
      .catch(()=>{if(active)setFailed(true)}).finally(()=>{if(active)setLoading(false)})
    return ()=>{active=false}
  },[api,revision,tick])
  const hits=data?.rules.filter(rule=>rule.groups>0)||[]
  return <div className="def-center">
    <section className="def-banner">
      <div><small>PHÂN TÍCH THEO PHIÊN · 5 PHÚT</small>
        <h2>{data?`${hits.length} / ${data.rules.length} quy tắc có tín hiệu`:'Giám sát hành vi'}</h2>
        <p>{data?'Cửa sổ kết thúc lúc '+clock(data.until)+' (UTC+7)':'Chưa có kết quả phân tích'}</p>
      </div>
      <button className="ui-button" disabled={loading} onClick={()=>setTick(t=>t+1)}>{loading?'Đang phân tích…':'Phân tích lại'}</button>
    </section>
    {failed&&<p role="alert">Không tải được kết quả mới. {data?'Đang hiển thị lần quan sát trước.':''}</p>}
    {data&&<>
      <div className="def-stats">
        <div><strong>{data.api.sample}{data.api.limited?' +':''}</strong>Yêu cầu API trong mẫu</div>
        <div><strong>{data.identity.sample}{data.identity.limited?' +':''}</strong>Sự kiện đăng nhập trong mẫu</div>
        <div><strong>{hits.filter(r=>r.severity==='high').length}</strong>Quy tắc mức cao có tín hiệu</div>
      </div>
      <div className="def-note">Sau {data.threshold} lần từ chối quyền thuộc nhóm theo dõi trong 5 phút, máy chủ tạm dừng ghi quản trị của chính phiên đó cho đến khi số lần trong cửa sổ giảm dưới ngưỡng. Các tín hiệu khác chỉ hỗ trợ điều tra.</div>
      {(data.api.limited||data.identity.limited)&&<p role="status">Mẫu đã chạm giới hạn 3.000 dòng mỗi nguồn. Một số tín hiệu có thể chưa được tính.</p>}
      {!data.identity.sample&&<p>Chưa thấy sự kiện đăng nhập trong cửa sổ này. Kiểm tra việc đồng bộ Keycloak trước khi kết luận.</p>}
      <div className="def-heading"><h2>Quy tắc phát hiện</h2>
        <label><input type="checkbox" checked={onlyHits} onChange={e=>setOnlyHits(e.target.checked)}/> Chỉ hiện quy tắc có tín hiệu</label>
      </div>
      {onlyHits&&!hits.length&&<p>Chưa thấy quy tắc nào khớp với mẫu hiện tại.</p>}
      <div className="def-grid">{(onlyHits?hits:data.rules).map(rule=>{
        const [name,description,advice]=descriptions[rule.code]||[rule.code,'','']
        const login=rule.source==='identity'
        return <article key={rule.code} className="ui-panel" data-level={rule.groups?rule.severity:'idle'}>
          <div className="def-heading"><small>{login?'KEYCLOAK':'API'} · {rule.severity==='high'?'MỨC CAO':'TRUNG BÌNH'}</small>
            <b>{rule.groups?rule.groups+' nhóm':'Chưa ghi nhận'}</b></div>
          <h3>{name}</h3><p>{description}</p>
          <details><summary>Đối chiếu và xử lý</summary>
            {rule.groups>0&&<p>Tối đa 10 nhóm gần nhất, đã ẩn thông tin nhận diện.</p>}
            {rule.evidence.map((e,i)=><p key={i}>{clock(e.first)} → {clock(e.last)} · {e.count} {rule.code==='LOGIN_RECOVERY'?'lượt lỗi':'lượt'}{e.distinct>0?' · '+e.distinct+(login?' tên tài khoản':' IP'):''}</p>)}
            <p>{advice}</p>
            <button className="ui-link-button" onClick={()=>navigate(login?'logins':rule.code==='WRITE_PAUSED'?'alerts':'events')}>{login?'Mở đăng nhập':rule.code==='WRITE_PAUSED'?'Mở cảnh báo':'Mở nhật ký truy cập'} →</button>
          </details>
        </article>
      })}</div>
    </>}
    <Integrity api={api}/>
  </div>
}
