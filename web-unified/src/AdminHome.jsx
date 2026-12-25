import React from 'react';
import Icon from '../../shared/icons.jsx';
import {Badge,Empty,FeatureGrid,StatCard} from '../../shared/ui.jsx';
import {IdentityCard} from '../../shared/admin.jsx';

export default function AdminHome({profile,users,team,security,identity,onNavigate,onReview,securityUrl}){
  const pending=team.requests.filter(r=>r.user_id!==profile?.id);
  return <div className="admin-home">
    <section className="workspace-welcome"><div>
      <Badge tone="green"><i className="status-dot"/>Không gian quản trị</Badge>
      <h2>{pending.length?pending.length+' đơn đang chờ bạn duyệt':'Bạn đã xem hết đơn chờ duyệt'}</h2>
      <p>{security.openCount?security.openCount+' cảnh báo đang mở trong Nhịp Security.':'Hiện không có cảnh báo mở trong Nhịp Security.'}</p>
      <div><button className="ui-button" onClick={()=>onNavigate(pending.length?'team':'users')}><Icon name="users" size={18}/>{pending.length?'Xem đơn chờ duyệt':'Quản lý nhân viên'}</button>
      <a className="ui-button secondary" href={securityUrl}>Mở Nhịp Security<Icon name="arrow" size={17}/></a></div>
    </div><div className="workspace-welcome-art" aria-hidden="true"><span><Icon name="grid" size={55}/></span><i><Icon name="search" size={13}/>Ctrl K · Tìm chức năng</i><div className="welcome-art-circle"/></div></section>
    <div className="ui-stats"><StatCard label="Nhân viên trong hệ thống" value={users.length} detail="Theo hồ sơ đã được cấp" icon="users" tone="blue" onClick={()=>onNavigate('users')}/><StatCard label="Đơn chờ bạn duyệt" value={pending.length} detail="Đã loại trừ đơn của chính bạn" icon="file" tone="amber" onClick={()=>onNavigate('team')}/><StatCard label="Cảnh báo đang mở" value={security.openCount} detail="Cần đối chiếu và điều tra" icon="shield" tone="rose" onClick={()=>onNavigate('security')}/><StatCard label="Tài khoản đang khóa" value={users.filter(u=>u.disabled).length} detail="Kiểm tra trước khi mở lại" icon="key" tone="purple" onClick={()=>onNavigate('users')}/></div>
    <div className="ui-section-title"><div><h2>Bạn muốn xử lý việc gì?</h2><p>Các thao tác thường dùng trong ngày.</p></div><button className="ui-link-button" onClick={()=>onNavigate('functions')}>Tất cả chức năng<Icon name="arrow" size={16}/></button></div>
    <FeatureGrid onNavigate={onNavigate} items={[{id:'team',label:'Duyệt đơn & xem bảng công',description:'Đối chiếu đề nghị của nhân viên và cập nhật bảng công.',icon:'calendar',tone:'mint'},{id:'users',label:'Quản lý quyền truy cập',description:'Tìm người dùng, thu hồi phiên hoặc khóa/mở tài khoản.',icon:'users',tone:'blue'},{id:'security',label:'Kiểm tra cảnh báo',description:'Xác minh hoạt động và ghi lại kết luận điều tra.',icon:'shield',tone:'amber'}]}/>
    <div className="workspace-admin-columns"><section className="ui-panel"><div className="ui-panel-heading"><div><h2>Đơn cần duyệt</h2><p>Những đề nghị đang chờ trong phạm vi quản lý.</p></div><Badge tone="amber">{pending.length} đơn</Badge></div>{pending.length?<div className="admin-pending-list">{pending.slice(0,5).map(r=><article key={r.id}><span className="shell-avatar">{r.name?.slice(0,1)}</span><div><strong>{r.name}</strong><small>{r.team} · {new Date(r.day+'T00:00:00+07:00').toLocaleDateString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</small><p>{r.reason}</p></div><button className="ui-button secondary small" onClick={()=>onReview(r)}>Xem & duyệt</button></article>)}<button className="ui-link-button" onClick={()=>onNavigate('team')}>Xem toàn bộ đề nghị<Icon name="arrow" size={15}/></button></div>:<Empty title="Không có đơn cần duyệt">Các đề nghị mới của nhân viên sẽ hiển thị tại đây.</Empty>}</section><IdentityCard identity={identity}/></div>
  </div>;
}
