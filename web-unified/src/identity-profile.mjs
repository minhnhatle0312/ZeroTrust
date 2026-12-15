import {lanOrigin} from '../../shared/lan-origin.mjs';
export function verifyBrowserIdentity(config, {callback, origin, apiBase}) {
  if (callback === null) {
    let lan=false;try{lan=lanOrigin(config.url)===origin&&apiBase==='';}catch{}
    const localGateway=lan||config.url==='http://localhost:15175'&&origin==='http://localhost:15175'&&apiBase==='';
    if ((!localGateway && config.url !== 'http://localhost:18080') || config.realm !== 'company-iam-copy-dev' ||
        config.clientId !== 'employee-portal') throw Error('Unified copy-dev identity configuration required');
    return;
  }
  const web = new URL(callback);
  const iam = new URL(config.url);
  if (web.protocol !== 'https:' || web.origin !== origin || callback !== web.origin + '/' ||
      iam.protocol !== 'https:' || iam.origin !== config.url || iam.origin === web.origin ||
      config.realm !== 'company-iam-qr-lan' || config.clientId !== 'employee-portal' || apiBase !== '') {
    throw Error('QR_LAN_BROWSER_PROFILE_REQUIRED');
  }
}
