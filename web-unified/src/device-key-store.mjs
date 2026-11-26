function unavailable(){return Object.assign(new Error('DEVICE_KEY_STORAGE'),{code:'DEVICE_KEY_STORAGE'});}

// Resolve on transaction commit. A successful request can still be followed by an abort.
export function deviceKeyStore(factory){
  async function operation(mode,run){
    if(!factory)throw unavailable();
    return new Promise((resolve,reject)=>{
      let open,abandoned=false;
      try{open=factory.open('nhip-device-keys',1);}catch{reject(unavailable());return;}
      open.onupgradeneeded=()=>open.result.createObjectStore('keys',{keyPath:'id'});
      open.onerror=open.onblocked=()=>{abandoned=true;reject(unavailable());};
      open.onsuccess=()=>{
        const db=open.result;
        if(abandoned){db.close();return;}
        db.onversionchange=()=>db.close();
        try{
          const tx=db.transaction('keys',mode),request=run(tx.objectStore('keys'));
          tx.oncomplete=()=>{db.close();resolve(request.result);};
          tx.onabort=tx.onerror=()=>{db.close();reject(unavailable());};
        }catch{db.close();reject(unavailable());}
      };
    });
  }
  return {
    add:record=>operation('readwrite',s=>s.add(record)),
    get:id=>operation('readonly',s=>s.get(id)),
    list:()=>operation('readonly',s=>s.getAll()),
    put:record=>operation('readwrite',s=>s.put(record)),
    remove:id=>operation('readwrite',s=>s.delete(id)),
  };
}
