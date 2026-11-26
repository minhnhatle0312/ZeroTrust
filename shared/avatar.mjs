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
