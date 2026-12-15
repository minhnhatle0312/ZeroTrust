// Explicit private IPv4 origin; no wildcard, public address, credentials or paths.
export function lanOrigin(value){
 if(typeof value!=='string'||!/^https:\/\/(?:\d{1,3}\.){3}\d{1,3}:15443$/.test(value))throw Error('LAN_ORIGIN_INVALID');
 const u=new URL(value),parts=u.hostname.split('.').map(Number);
 if(u.origin!==value||parts.some(n=>n>255)||!(parts[0]===10||parts[0]===172&&parts[1]>=16&&parts[1]<=31||parts[0]===192&&parts[1]===168))throw Error('LAN_ORIGIN_INVALID');
 return value;
}
