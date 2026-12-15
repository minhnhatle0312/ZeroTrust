// One adapter per issuer/client in a document. Never persist tokens or share across tabs.
const instances=new Map();
export function identityInstance(Factory,config){
 const key=JSON.stringify([config.url,config.realm,config.clientId]);
 if(!instances.has(key))instances.set(key,new Factory(config));
 return instances.get(key);
}
