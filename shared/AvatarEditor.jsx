import React,{useContext,useEffect,useState} from 'react';
import {OwnAvatarContext} from './OwnAvatar.jsx';
import {profileError} from './employee-profile.mjs';
import {prepareAvatar} from './avatar.mjs';

export function AvatarEditor({api}) {
 const own=useContext(OwnAvatarContext);
 const [avatar,setAvatar]=useState(null),[preview,setPreview]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[reload,setReload]=useState(0);
 useEffect(()=>{let active=true;api('/api/me/avatar').then(r=>{if(active){setAvatar(r);setError('');}}).catch(e=>{if(active)setError(profileError(e));});return()=>{active=false;};},[api,reload]);
 async function choose(event){const input=event.target,file=input.files?.[0];if(!file)return;setBusy(true);setPreview('');setError('');setMessage('');try{setPreview(await prepareAvatar(file));}catch(e){setError(e.message);}finally{setBusy(false);input.value='';}}
 async function save(remove=false){if(busy||!avatar)return;setBusy(true);setError('');setMessage('');try{
  const result=await api('/api/me/avatar',remove?'DELETE':'POST',{revision:avatar.revision,...(!remove?{image:preview.split(',')[1]}:{})});
  setAvatar(result);own?.update(result);setPreview('');setMessage(remove?'Đã xóa ảnh đại diện.':'Đã cập nhật ảnh đại diện.');
 }catch(e){setError(profileError(e));}finally{setBusy(false);}}
 return <section className="ui-panel profile-avatar" aria-label="Ảnh đại diện">
  {(preview||avatar?.image)?<img src={preview||avatar.image} alt={preview?'Ảnh xem trước':'Ảnh đại diện của bạn'}/>:<span className="shell-avatar" aria-label="Chưa có ảnh đại diện">?</span>}
  <div><h3>Ảnh đại diện của tôi</h3><p>Chọn JPG hoặc PNG tối đa 8 MiB. Ảnh được tự thu nhỏ và loại bỏ thông tin đính kèm trước khi lưu. Tối đa 5 lần tải lên mỗi giờ.</p>
   <label>Chọn ảnh đại diện<input type="file" accept="image/png,image/jpeg" onChange={choose} disabled={busy||!avatar}/></label>
   <button type="button" className="ui-button" disabled={busy||!preview||!avatar} onClick={()=>save(false)}>Cập nhật ảnh</button>
   <button type="button" className="ui-button secondary" disabled={busy||!avatar?.image} onClick={()=>save(true)}>Xóa ảnh</button>
   {preview&&<button type="button" disabled={busy} onClick={()=>setPreview('')}>Hủy chọn ảnh</button>}
   {error&&<><p role="alert">{error}</p><button type="button" disabled={busy} onClick={()=>setReload(v=>v+1)}>Tải lại ảnh hiện tại</button></>}
   {message&&<p role="status">{message}</p>}{!avatar&&!error&&<p role="status">Đang tải ảnh…</p>}
  </div>
 </section>;
}
