import React,{useEffect,useState} from 'react';
import {profileFields,profileError,profileProblem,saveProfile} from './employee-profile.mjs';
import './employee-profile.css';

export function EmployeeProfile({api,userId,canManage=false}) {
  const admin=canManage&&!!userId;
  const path=admin?'/api/admin/users/'+encodeURIComponent(userId)+'/profile':'/api/me/profile';
  const [form,setForm]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[reload,setReload]=useState(0);
  useEffect(()=>{let alive=true;setForm(null);setError('');api(path).then(r=>{if(alive)setForm(r.profile);}).catch(e=>{if(alive)setError(profileError(e));});return()=>{alive=false;};},[api,path,reload]);
  async function save(event){event.preventDefault();if(busy)return;const problem=profileProblem(form,admin);if(problem){setError(problem);return;}setBusy(true);setError('');setMessage('');try{setForm(await saveProfile(api,path,form,admin));setMessage('Đã lưu hồ sơ.');}catch(e){setError(profileError(e));}finally{setBusy(false);}}
  return <section className="ui-panel profile-editor" aria-label="Thông tin cá nhân">
    <div className="ui-panel-heading"><div><h2>Thông tin cá nhân</h2><p>Thông tin liên hệ có thể chỉnh sửa. Danh tính và phòng ban do quản trị viên quản lý.</p></div></div>
    {error&&<div role="alert" className="ui-notice error">{error}</div>}{message&&<p role="status">{message}</p>}
    {!form&&!error&&<p role="status">Đang tải hồ sơ…</p>}
    {error&&<button type="button" className="ui-button secondary" disabled={busy} onClick={()=>{if(!form||window.confirm('Tải lại sẽ thay bản nháp bằng hồ sơ trên máy chủ. Tiếp tục?'))setReload(v=>v+1);}}>Tải lại hồ sơ</button>}
    {form&&<form onSubmit={save}><fieldset disabled={busy}><legend>Hồ sơ nhân viên</legend><div className="profile-grid">
      {[['name','Họ tên'],['email','Email đăng nhập'],['department','Phòng ban']].map(([key,label])=><label key={key}>{label} · Chỉ đọc<input readOnly value={form[key]||''}/></label>)}
      {profileFields.concat([['jobTitle','Chức vụ',100]]).map(([key,label,max])=><label key={key}>{label}{key==='jobTitle'&&!admin?' · Chỉ đọc':''}<input type={key==='birthDate'?'date':key==='phone'?'tel':'text'} maxLength={max} readOnly={key==='jobTitle'&&!admin} value={form[key]||''} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>)}
    </div><button className="ui-button" disabled={busy}>{busy?'Đang lưu…':'Lưu thông tin cá nhân'}</button></fieldset></form>}
  </section>;
}
