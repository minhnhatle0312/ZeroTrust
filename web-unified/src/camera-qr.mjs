// Never navigate to a scanned URL or pass arbitrary QR contents to the API.
export function attendanceCameraToken(value,origin){
  try{
    if(typeof value!=='string'||value.length>2048)return null;
    const url=new URL(value);
    if(url.protocol!=='https:'||url.origin!==origin||url.username||url.password||url.pathname!=='/attendance-scan'||url.search)return null;
    const match=/^#q=([A-Za-z0-9_-]{43})$/.exec(url.hash);
    return match?.[1]||null;
  }catch{return null;}
}
export function stopCamera(stream){stream?.getTracks().forEach(track=>track.stop());}
