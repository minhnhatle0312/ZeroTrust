import React,{useEffect,useState} from 'react';
import './appearance.css';

export default function Appearance({role,app='Workspace'}){
  const [choice,setChoice]=useState(()=>{try{const saved=localStorage.getItem('nhip-appearance');return ['light','dark','system'].includes(saved)?saved:'system';}catch{return 'system';}});
  useEffect(()=>{
    const media=window.matchMedia('(prefers-color-scheme: dark)');
    const apply=()=>{document.documentElement.dataset.theme=choice==='system'?(media.matches?'dark':'light'):choice;};
    apply();media.addEventListener('change',apply);
    try{localStorage.setItem('nhip-appearance',choice);}catch{}
    return()=>media.removeEventListener('change',apply);
  },[choice]);
  useEffect(()=>{document.documentElement.dataset.role=role==='admin'?'admin':'employee';},[role]);
  useEffect(()=>{document.documentElement.dataset.app=app==='Security'?'security':'workspace';},[app]);
  useEffect(()=>{const sync=e=>{if(e.key==='nhip-appearance')setChoice(['light','dark','system'].includes(e.newValue)?e.newValue:'system');};window.addEventListener('storage',sync);return()=>window.removeEventListener('storage',sync);},[]);
  return <label className="shell-appearance"><span className="sr-only">Giao diện sáng tối</span><select aria-label="Giao diện sáng tối" value={choice} onChange={e=>setChoice(e.target.value)}><option value="system">Tự động</option><option value="light">Sáng</option><option value="dark">Tối</option></select></label>;
}
