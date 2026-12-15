export function sourceDimensions(bytes){
 if(bytes[0]===137&&bytes.length>=24){const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);return [view.getUint32(16),view.getUint32(20)];}
 let offset=2;
 while(offset+4<=bytes.length){
  if(bytes[offset++]!==255)break;
  while(bytes[offset]===255)offset++;
  const marker=bytes[offset++];if(marker===0xda||marker===0xd9)break;
  const size=(bytes[offset]<<8)|bytes[offset+1];if(size<2||offset+size>bytes.length)break;
  if([0xc0,0xc1,0xc2].includes(marker)&&size>=8)return [(bytes[offset+5]<<8)|bytes[offset+6],(bytes[offset+3]<<8)|bytes[offset+4]];
  offset+=size;
 }
 throw Error('Không đọc được kích thước ảnh JPG.');
}
export async function prepareAvatar(file) {
 if(!file||file.size>8*1024*1024||file.size<33)throw Error('Chọn ảnh JPG hoặc PNG tối đa 8 MiB.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 const png=[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
 const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 if(!png&&!jpeg)throw Error('Chỉ hỗ trợ nội dung ảnh JPG hoặc PNG.');
 const [width,height]=sourceDimensions(bytes);
 if(!width||!height||width>8192||height>8192||width*height>24000000)throw Error('Chọn ảnh tối đa 24 triệu điểm ảnh và 8192 px mỗi chiều.');
 // Decode pixels only; never send source metadata or the original file to the API.
 let bitmap;
 try{
  bitmap=await createImageBitmap(new Blob([bytes],{type:png?'image/png':'image/jpeg'}),{resizeQuality:'high',imageOrientation:'from-image'});
  const ratio=Math.min(1,384/bitmap.width,384/bitmap.height);
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Không mở được bộ xử lý ảnh.');
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  let result=canvas.toDataURL('image/png');
  // A noisy photo can exceed the server limit even at 384 px.
  while(result.length>349550&&canvas.width>64&&canvas.height>64){
   const smaller=document.createElement('canvas');smaller.width=Math.max(1,Math.floor(canvas.width*.8));smaller.height=Math.max(1,Math.floor(canvas.height*.8));
   smaller.getContext('2d').drawImage(canvas,0,0,smaller.width,smaller.height);
   canvas.width=smaller.width;canvas.height=smaller.height;ctx.drawImage(smaller,0,0);result=canvas.toDataURL('image/png');
  }
  if(!result.startsWith('data:image/png;base64,')||result.length>349550)throw Error('Ảnh sau xử lý vẫn quá lớn.');
  return result;
 }catch{throw Error('Không đọc được ảnh. Hãy chọn JPG hoặc PNG hợp lệ khác.');}
 finally{bitmap?.close();}
}

export async function avatarPreview(file) {
 if(!file||file.size>262144||file.size<33)throw Error('Chọn ảnh PNG tối đa 256 KiB.');
 const bytes=new Uint8Array(await file.arrayBuffer()),view=new DataView(bytes.buffer);
 const signature=[137,80,78,71,13,10,26,10];
 if(bytes.length!==file.size||!signature.every((v,i)=>bytes[i]===v)||view.getUint32(8)!==13||view.getUint32(12)!==0x49484452||
  !view.getUint32(16)||!view.getUint32(20)||view.getUint32(16)>512||view.getUint32(20)>512||bytes[24]!==8||![2,6].includes(bytes[25])||bytes[26]||bytes[27]||bytes[28])
  throw Error('Cần PNG RGB/RGBA 8-bit tĩnh, không xen kẽ, tối đa 512×512.');
 // Filename/MIME are deliberately ignored. Server validates all chunks and pixels.
 let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);
 return 'data:image/png;base64,'+btoa(binary);
}
