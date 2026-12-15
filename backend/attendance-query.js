function attendanceRange(query,reject){
 const values={};
 for(const key of ['from','to']){
  const value=query[key];if(value===undefined)continue;
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)
   reject(400,'INVALID_DATE_RANGE','Khoảng ngày không hợp lệ.');
  values[key]=value;
 }
 if(values.from&&values.to&&values.from>values.to)reject(400,'INVALID_DATE_RANGE','Ngày bắt đầu phải trước ngày kết thúc.');
 return values;
}
function filterDays(rows,range){return rows.filter(row=>(!range.from||row.day>=range.from)&&(!range.to||row.day<=range.to));}
module.exports={attendanceRange,filterDays};
