import React from 'react';
import {createRoot} from 'react-dom/client';
import {EmployeeProfile} from '../../shared/EmployeeProfile.jsx';
import {AvatarEditor} from '../../shared/AvatarEditor.jsx';
import {AccountsPanel} from '../../shared/admin.jsx';
import {EmployeeDialog} from '../../shared/operations.jsx';
const role=new URLSearchParams(location.search).get('role')||'employee';
const users=Array.from({length:23},(_,i)=>({id:'fixture-'+i,name:'Fixture Person '+i,username:'person'+i,email:'person'+i+'@example.test',team:i%2?'Team B':'Team A',role:i%3?'employee':'manager',disabled:i%4===0,version:'v1'}));
window.fixture={status:0,calls:[],profile:{id:'self',name:'Fixture Person',email:'self@example.test',department:'Team A',jobTitle:'Engineer',phone:'12345678',version:'v1'},avatar:{image:null,revision:0}};
async function api(path,method='GET',body){
 const f=window.fixture;f.calls.push({path,method,body});
 if(method!=='GET'&&f.status)throw Object.assign(Error('Fixture failure'),{status:f.status});
 if(path==='/api/me/avatar'){
  if(method==='POST')f.avatar={image:'data:image/png;base64,'+body.image,revision:f.avatar.revision+1};
  if(method==='DELETE')f.avatar={image:null,revision:f.avatar.revision+1};
  return structuredClone(f.avatar);
 }
 if(path.endsWith('/profile')){
  if(method==='PATCH')f.profile={...f.profile,...body,version:'v2'};
  return {profile:structuredClone(f.profile)};
 }
 return {user:users[0],events:[],actions:[]};
}
function Harness(){
 const [selected,setSelected]=React.useState(null);
 return <><EmployeeProfile api={api} userId={role==='admin'?'fixture-0':undefined} canManage={role==='admin'}/><AvatarEditor api={api}/>
 {role==='admin'&&<AccountsPanel users={users} workspace onDetails={setSelected} onManage={()=>{}}/>}
 {selected&&<EmployeeDialog user={selected} api={api} onClose={()=>setSelected(null)} onSaved={()=>{}}/>}</>;
}
createRoot(document.getElementById('root')).render(<Harness/>);
