import React,{createContext,useContext,useEffect,useRef,useState} from 'react';
export const OwnAvatarContext=createContext(null);
export function OwnAvatarProvider({api,children}){
 const [value,setValue]=useState(null),generation=useRef(0);
 function update(next){generation.current++;setValue(next);}
 useEffect(()=>{let active=true;const started=generation.current;
  api('/api/me/avatar').then(next=>{if(active&&started===generation.current)setValue(next);}).catch(()=>{});
  return()=>{active=false;};
 },[api]);
 return <OwnAvatarContext.Provider value={{value,update}}>{children}</OwnAvatarContext.Provider>;
}
export function OwnAvatar({name,small=false}){
 const own=useContext(OwnAvatarContext);
 return <span className={'shell-avatar'+(small?' small':'')} title={name}>{own?.value?.image?<img src={own.value.image} alt="Ảnh đại diện" style={{width:'100%',height:'100%',borderRadius:'50%',objectFit:'cover'}}/>:(name||'N').slice(0,1)}</span>;
}
