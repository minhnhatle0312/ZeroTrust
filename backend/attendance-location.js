const radius = 10;
const freshness = 30000;
const radians = degrees => degrees*Math.PI/180;
const between = (value,min,max) => Number.isFinite(value) && value >= min && value <= max;
const coords = p => p && between(p.latitude,-90,90) && between(p.longitude,-180,180);

function validateSite(site) {
  if (!coords(site) || !between(site.uncertainty,0,radius) ||
      Object.keys(site).length !== 3) throw Error('QR_LAN_INVALID_ATTENDANCE_SITE');
  return {latitude:site.latitude,longitude:site.longitude,uncertainty:site.uncertainty};
}

function distanceMeters(a,b) {
  const lat = radians(b.latitude-a.latitude), lon = radians(b.longitude-a.longitude);
  const h = Math.sin(lat/2)**2 + Math.cos(radians(a.latitude))*Math.cos(radians(b.latitude))*Math.sin(lon/2)**2;
  return 2*6371008.8*Math.asin(Math.sqrt(Math.min(1,h)));
}

function sampleStatus(sample,time,reject) {
  if (sample == null) return {decision:'unavailable',validUntil:Infinity};
  if (!coords(sample) || !Number.isFinite(sample.accuracy) || sample.accuracy < 0 ||
      !Number.isSafeInteger(sample.timestamp) || sample.timestamp < 0 || Object.keys(sample).length !== 4) {
    reject(400,'INVALID_LOCATION','Mẫu vị trí không hợp lệ.');
  }
  // A browser estimate is an indication, even when its reported circle fits the site.
  if (sample.timestamp > time || time-sample.timestamp >= freshness) return {decision:'stale',validUntil:Infinity};
  if (sample.accuracy === 0) return {decision:'uncertain',validUntil:Infinity};
  return null;
}

function assessLocation(site,sample,time,reject) {
  const invalid=sampleStatus(sample,time,reject);
  if(invalid)return invalid;
  const distance=distanceMeters(site,sample), error=sample.accuracy+site.uncertainty;
  if (distance-error > radius) return {decision:'outside',validUntil:Infinity};
  if (distance+error > radius) return {decision:'uncertain',validUntil:Infinity};
  return {decision:'within',validUntil:sample.timestamp+freshness};
}
module.exports = {sampleStatus,validateSite,distanceMeters,assessLocation};
