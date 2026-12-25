import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import QRCode from '../web-unified/vendor/qr-matrix.mjs';
import {attendanceCameraToken,stopCamera} from '../web-unified/src/camera-qr.mjs';
const require=createRequire(new URL('../web-unified/package.json',import.meta.url));
const decode=require('jsqr');
const origin='https://attendance.example.test:15443',token='A'.repeat(43);
test('real decoder reads generated attendance QR pixels without native BarcodeDetector',()=>{
  const text=origin+'/attendance-scan#q='+token,qr=new QRCode(0,0);qr.addData(text);qr.make();
  const scale=5,size=(qr.modules.length+8)*scale,data=new Uint8ClampedArray(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const dark=qr.modules[Math.floor(y/scale)-4]?.[Math.floor(x/scale)-4];
    const index=(y*size+x)*4;data[index]=data[index+1]=data[index+2]=dark?0:255;data[index+3]=255;
  }
  const result=decode(data,size,size,{inversionAttempts:'dontInvert'});
  assert.equal(result.data,text);assert.equal(attendanceCameraToken(result.data,origin),token);
});
test('camera rejects foreign origin, unsafe URL, extra parameters and enrollment QR',()=>{
  for(const value of ['https://evil.example/attendance-scan#q='+token,origin+'/enroll#r='+token,
    origin+'/attendance-scan?x=1#q='+token,origin+'/attendance-scan#q='+token+'&x=1',
    origin.replace('https','http')+'/attendance-scan#q='+token,'javascript:alert(1)',
    '/attendance-scan#q='+token,origin+'/attendance-scan#q=short',origin.replace('https://','https://user@')+'/attendance-scan#q='+token]){
    assert.equal(attendanceCameraToken(value,origin),null);
  }
});
test('closing camera stops every stream track',()=>{
  let count=0;stopCamera({getTracks:()=>[{stop(){count++;}},{stop(){count++;}}]});
  assert.equal(count,2);assert.doesNotThrow(()=>stopCamera(null));
});
