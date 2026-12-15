import {copyDevConfig} from '../deploy/copy-dev/vite-config.mjs';
export default context => copyDevConfig('web-b', context);
