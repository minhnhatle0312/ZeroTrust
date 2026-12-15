import profile from '../deploy/qr-lan/profile.cjs';
import {unifiedBuild} from './unified-build.mjs';

export function lanBuild(command, root, env) {
  if (command !== 'build') throw Error('QR_LAN_BUILD_ONLY');
  const lan = profile.webProfile(root, env);
  return unifiedBuild('qr-lan', lan.values, lan);
}

export default ({command}) => lanBuild(command, profile.runtimeRoot, process.env);
