const {parentPort,workerData} = require('node:worker_threads');
const {openStore} = require('../../backend/store');
const {createEnrollments} = require('../../backend/device-enrollments');
const store = openStore(workerData.file,{initialize:false});
const service = createEnrollments(store);
parentPort.once('message',() => {
  try {
    const result = store.tx(() => {
      const linked = service.complete(...workerData.args);
      store.event({requestId:workerData.requestId,method:'POST',path:'/api/me/device-enrollments/complete',
        staff:{id:'fixture',username:'fixture',role:'employee'}},200,'DEVICE_ENROLLMENT_COMPLETED',linked.deviceId);
      return linked;
    });
    parentPort.postMessage(result.deviceStatus);
  } catch (e) { parentPort.postMessage(e.code || 'FAILED'); }
  finally { store.db.close(); }
});
parentPort.postMessage('ready');
