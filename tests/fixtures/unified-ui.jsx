import React from 'react';
import {createRoot} from 'react-dom/client';
import App from '../../web-unified/src/App.jsx';
import keycloak from '../../web-unified/src/keycloak.js';
import '../../web-unified/src/App.css';
import '../../web-unified/src/unified.css';
// Browser fixture only. Production entrypoint always renders AuthGate.
keycloak.authenticated=true;keycloak.token='synthetic-browser-token';keycloak.updateToken=async()=>false;
createRoot(document.getElementById('root')).render(<App onSignOut={()=>{document.body.textContent='Fixture signed out';}}/>);
