const tz='Asia/Ho_Chi_Minh';
export const dateLabel=d=>d.split('-').reverse().join('/');
export const shiftDay=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
const clock=new Intl.DateTimeFormat('vi-VN',{timeZone:tz,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const time=value=>value?clock.format(new Date(value)):'—';
export const replyLabels={pending:'Chờ duyệt',approved:'Đã duyệt',rejected:'Từ chối',cancelled:'Đã hủy'};
export function roster(data){
 const byDay=new Map();
 for(const key of ['records','sessions','scans','supplements','corrections']){
  for(const row of data[key]){
   const id=row.day+'|'+row.user_id;
   if(!byDay.has(id))byDay.set(id,{});
   const group=byDay.get(id);
   (group[key]??=[]).push(row);
  }
 }
 const result=[];
 for(let day=data.to;day>=data.from;day=shiftDay(day,-1)){
  for(const person of data.members){
   const group=byDay.get(day+'|'+person.id);
   if(!person.active&&!group)continue;
   const {records=[],sessions=[],scans=[],supplements=[],corrections=[]}=group||{};
   const record=records[0],supplement=supplements[0],today=day===data.today;
   const status=!record?(today?'Chưa chấm công':'Không có công'):record.check_out?'Đã ra':today?'Đang có mặt':'Thiếu giờ ra';
   const correction=corrections.slice().sort((a,b)=>b.created_at.localeCompare(a.created_at))[0];
   const hours=(sessions.length?sessions:records).map(r=>time(r.check_in)+' – '+time(r.check_out));
   const evidence=scans.map(s=>(s.reason==='CHECK_IN'?'Vào ':'Ra ')+time(s.time));
   if(supplement){
    const actual=new Date(supplement.scanned+25200000).toISOString().slice(0,10);
    evidence.push('Quét bổ sung '+dateLabel(actual)+' '+time(supplement.scanned));
   }
   result.push({...person,day,status,hasRecord:!!record,scanned:scans.length>0,extra:!!supplement,late:record?.late_minutes||0,
     hours:hours.join('\n')||'—',evidence:evidence.join('\n')||'Chưa ghi nhận QR',correction:replyLabels[correction?.status]||''});
  }
 }
 return result;
}

export async function exportRoster(rows,range){
 const [{default:pdf},{default:fonts}]=await Promise.all([import('pdfmake/build/pdfmake.js'),import('pdfmake/build/vfs_fonts.js')]);
 const title='DANH SÁCH CHẤM CÔNG';
 const headers=['Ngày','Nhân viên / Tài khoản','Nhóm','Trạng thái','Giờ vào – ra','Nhật ký QR','Điều chỉnh'];
 const data=rows.map(r=>[dateLabel(r.day),r.name+'\n'+r.username,r.team,r.status+(r.late?'\nTrễ '+r.late+' phút':''),r.hours,r.evidence,r.correction||'—']);
 const summary=['Quét trong ngày · '+rows.filter(r=>r.scanned).length,'Có công · '+rows.filter(r=>r.hasRecord).length,
  'Chưa có công · '+rows.filter(r=>!r.hasRecord).length,'Quét bổ sung · '+rows.filter(r=>r.extra).length].join('      ');
 const doc={pageSize:'A4',pageOrientation:'landscape',pageMargins:[30,36,30,42],defaultStyle:{font:'Roboto',fontSize:9,lineHeight:1.25,color:'#173342'},
  footer:(page,total)=>({text:'Nhịp Workspace   •   '+page+' / '+total,alignment:'right',margin:[0,10,30,0],fontSize:9}),
  content:[{text:title,bold:true,fontSize:18,color:'#14574f'},
   {text:dateLabel(range.from)+' – '+dateLabel(range.to)+'    •    '+rows.length+' lượt người/ngày    •    Giờ Việt Nam    •    Cập nhật '+new Date(range.serverTime).toLocaleString('vi-VN',{timeZone:tz}),margin:[0,5,0,12]},
   {text:summary,bold:true,margin:[0,0,0,10]},
   {table:{headerRows:1,widths:[57,'*',83,82,95,130,65],body:[headers.map(text=>({text,bold:true,color:'white'})),...data]},
    layout:{fillColor:i=>!i?'#15574f':i%2?'#eff6f4':null,hLineWidth:()=>0,vLineWidth:()=>0,paddingTop:()=>6,paddingBottom:()=>6}},
   {text:'Không có công nghĩa là chưa có bản ghi. Lượt quét bổ sung cần đơn được duyệt mới cập nhật giờ công.',margin:[0,12,0,0]}]};
 return new Promise((resolve,reject)=>{
   try{pdf.createPdf(doc,undefined,undefined,fonts).download('Cham-cong-'+range.from+'_'+range.to+'.pdf',resolve);}
   catch(error){reject(error);}
 });
}
