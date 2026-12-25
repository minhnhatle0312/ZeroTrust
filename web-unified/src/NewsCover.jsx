import React,{useEffect,useRef,useState} from 'react';

export const themes=['Sáng kiến','Thư viện','Kế hoạch','Thể thao','Công nghệ','Môi trường','Cộng đồng','Nhiếp ảnh'];
import photo0 from './news-images/0.jpg';
import photo1 from './news-images/1.jpg';
import photo2 from './news-images/2.jpg';
import photo3 from './news-images/3.jpg';
import photo4 from './news-images/4.jpg';
import photo5 from './news-images/5.jpg';
import photo6 from './news-images/6.jpg';
import photo7 from './news-images/7.jpg';
const photos=[photo0,photo1,photo2,photo3,photo4,photo5,photo6,photo7];
export function NewsCover({api,item}){
 const ref=useRef(null),[src,set]=useState('');
 useEffect(()=>{
  if(!item.hasImage)return;
  let active=true;
  const observer=new IntersectionObserver(([entry])=>{
   if(!entry.isIntersecting)return;
   observer.disconnect();
   api('/api/community/news/'+item.id+'/cover').then(r=>{if(active)set(r.image);}).catch(()=>{if(active)set('failed');});
  },{rootMargin:'180px'});
  observer.observe(ref.current);
  return ()=>{active=false;observer.disconnect();};
 },[item.id,item.hasImage,api]);
 if(!item.hasImage)return <img className="edition-cover" loading="lazy" src={photos[item.cover]} alt={themes[item.cover]}/>;
 return <div ref={ref} className="edition-cover">{src==='failed'?'Không tải được ảnh':src?<img src={src} alt={item.title}/>:null}</div>;
}

async function resize(file){
 if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>10*1024*1024)
  throw Error('Chọn ảnh JPEG, PNG hoặc WebP tối đa 10 MB.');
 const image=await createImageBitmap(file);
 try{
  const canvas=document.createElement('canvas');
  for(const width of [1280,960,760,600,460]){
   const scale=Math.min(1,width/Math.max(image.width,image.height));
   canvas.width=Math.max(1,Math.round(image.width*scale));
   canvas.height=Math.max(1,Math.round(image.height*scale));
   canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
   const result=canvas.toDataURL('image/png').split(',')[1];
   if(result&&result.length<1320000)return result;
  }
  throw Error('Không thể thu nhỏ ảnh.');
 }finally{image.close();}
}
export function CoverEditor({cover,setCover,image,setImage,setError,processing,setProcessing}){
 return <div className="cover-editor">
  {image?<img className="edition-cover" src={'data:image/png;base64,'+image} alt="Ảnh bìa xem trước"/>:<img className="edition-cover" src={photos[cover]} alt={themes[cover]}/>}
  <div><label>Ảnh bìa từ thiết bị<input type="file" accept="image/png,image/jpeg,image/webp" disabled={processing} onChange={async e=>{
   const file=e.target.files?.[0];e.target.value='';if(!file)return;
   setError('');setProcessing(true);
   try{setImage(await resize(file));}catch(err){setError(err.message);}finally{setProcessing(false);}
  }}/></label>
  <small>{processing?'Đang xử lý ảnh…':'JPEG, PNG hoặc WebP · tối đa 10 MB'}</small>
  {image?<button type="button" onClick={()=>setImage(null)}>Gỡ ảnh và chọn mẫu</button>:<label>Hoặc chọn minh họa<select value={cover} onChange={e=>setCover(Number(e.target.value))}>{themes.map((label,i)=><option key={label} value={i}>{label}</option>)}</select></label>}</div>
 </div>;
}
