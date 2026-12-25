// Restricted static PNG profile, per https://www.w3.org/TR/png-3/.
// RGB/RGBA 8-bit, non-interlaced only. No ancillary data survives normalization.
const {inflateSync,deflateSync}=require('node:zlib');
const MAX_BYTES=256*1024,MAX_SIDE=512;
const signature=Buffer.from([137,80,78,71,13,10,26,10]);
function invalid(){throw Object.assign(Error('Chọn PNG RGB/RGBA 8-bit tĩnh, tối đa 512×512 và 256 KiB.'),{status:400,code:'INVALID_AVATAR'});}
function crc32(data){let crc=0xffffffff;for(const byte of data){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
function chunk(type,data){const name=Buffer.from(type),result=Buffer.alloc(data.length+12);result.writeUInt32BE(data.length);name.copy(result,4);data.copy(result,8);result.writeUInt32BE(crc32(Buffer.concat([name,data])),data.length+8);return result;}
function normalizePng(base64,{maxBytes=MAX_BYTES,maxSide=MAX_SIDE}={}){
 if(typeof base64!=='string'||base64.length>Math.ceil(maxBytes/3)*4||!base64.length||base64.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(base64))invalid();
 const input=Buffer.from(base64,'base64');
 if(input.length>maxBytes||!input.subarray(0,8).equals(signature))invalid();
 let offset=8,header=null,ended=false,afterData=false;const data=[];
 while(offset<input.length){
  if(offset+12>input.length)invalid();
  const size=input.readUInt32BE(offset),type=input.toString('ascii',offset+4,offset+8);
  if(size>maxBytes||offset+size+12>input.length||!/^[A-Za-z]{4}$/.test(type)||type[2]!==type[2].toUpperCase())invalid();
  const bytes=input.subarray(offset+8,offset+8+size);
  if(crc32(input.subarray(offset+4,offset+8+size))!==input.readUInt32BE(offset+8+size))invalid();
  if(!header&&type!=='IHDR')invalid();
  if(type==='IHDR'){
   if(header||size!==13)invalid();header=Buffer.from(bytes);
   const w=header.readUInt32BE(0),h=header.readUInt32BE(4);
   if(w<1||h<1||w>maxSide||h>maxSide||header[8]!==8||![2,6].includes(header[9])||header[10]||header[11]||header[12])invalid();
  }else if(type==='IDAT'){if(afterData)invalid();data.push(bytes);}
  else if(type==='IEND'){if(size||!data.length)invalid();ended=true;offset+=12;break;}
  else {
   if(['acTL','fcTL','fdAT'].includes(type)||type[0]===type[0].toUpperCase())invalid();
   if(data.length)afterData=true;
  }
  offset+=size+12;
 }
 if(!ended||offset!==input.length)invalid();
 const stride=header.readUInt32BE(0)*(header[9]===6?4:3)+1,expected=stride*header.readUInt32BE(4);
 let pixels;try{pixels=inflateSync(Buffer.concat(data),{maxOutputLength:expected});}catch{invalid();}
 if(pixels.length!==expected)invalid();
 for(let row=0;row<pixels.length;row+=stride)if(pixels[row]>4)invalid();
 const result=Buffer.concat([signature,chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
 if(result.length>maxBytes)invalid();
 return result;
}
module.exports={normalizePng,MAX_BYTES};
