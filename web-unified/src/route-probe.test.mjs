import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deniedRouteProbe} from './routes.mjs';
test('known forbidden pages use read-only server permission guards',()=>{
 assert.equal(deniedRouteProbe('#/security/overview','employee'),'/api/security');
 assert.equal(deniedRouteProbe('#/work/users','manager'),'/api/admin');
 assert.equal(deniedRouteProbe('#/security/accounts','auditor'),'/api/admin');
 assert.equal(deniedRouteProbe('#/work/team','employee'),'/api/manager');
});
test('authorized pages and unknown routes do not create artificial denials',()=>{
 for(const [url,role] of [['#/work/team','manager'],['#/security/overview','auditor'],['#/work/users','admin'],['#/not-a-route','employee'],['#/security/not-a-route','employee']])assert.equal(deniedRouteProbe(url,role),null);
});
