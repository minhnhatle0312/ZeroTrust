"""Install flow executions after the reviewed provider has been mounted in Copy-Dev."""
import argparse
import json
from urllib.parse import quote
import copy_dev as guard
import copy_dev_mfa_assurance as mfa
from copy_dev_import_realm import admin_token
from copy_dev_runtime import parse_env, verify_acl


def ensure(api, alias, provider, requirement):
    path='/authentication/flows/'+quote(alias,safe='')+'/executions'
    rows=api(path)
    found=[r for r in rows if r.get('providerId')==provider]
    guard.require(len(found)<=1,'DUPLICATE_BROWSER_EXECUTION')
    if not found:
        api(path+'/execution','POST',{'provider':provider})
        found=[r for r in api(path) if r.get('providerId')==provider]
    guard.require(len(found)==1,'BROWSER_EXECUTION_MISSING')
    entry=found[0]
    if entry.get('requirement')!=requirement:
        api(path,'PUT',{**entry,'requirement':requirement})
    return next(r for r in api(path) if r.get('id')==entry['id'])


def apply(api):
    mfa.verify_flow(api)
    client=mfa.client_for(api)
    flow=mfa.flow_by_alias(api,mfa.TARGET_FLOW)
    guard.require(mfa.binding_value(client)==flow['id'],'CLIENT_FLOW_MISMATCH')
    rows,conditional,password,otp=mfa.find_primary_executions(api)
    parent=mfa.parent_flow_alias(api,rows,password)
    folder,check=mfa.snapshot_path()
    (folder/'browser-flow-before.json').write_text(json.dumps({'realm':guard.REALM,
        'flow':mfa.TARGET_FLOW,'executions':[{k:r.get(k) for k in ('id','providerId','requirement','level','index')} for r in rows]},indent=2),encoding='utf-8')
    check(folder)
    trust=ensure(api,conditional,'nhip-browser-trust','ALTERNATIVE')
    mfa.add_authenticator_config(api,trust,'nhip-browser-amr',
        {'default.reference.value':'nhip-browser','default.reference.maxAge':'3600'},
        lambda:mfa.execution_rows(api,conditional))
    # Verify browser possession before offering OTP. Conditions remain in place.
    for _ in range(20):
        items=mfa.execution_rows(api,conditional)
        a=next(i for i,r in enumerate(items) if r.get('id')==trust['id'])
        b=next(i for i,r in enumerate(items) if r.get('id')==otp['id'])
        if a<b:break
        api('/authentication/executions/'+trust['id']+'/raise-priority','POST')
    else:raise guard.Stop('BROWSER_PRIORITY_FAILED')
    writer=ensure(api,parent,'nhip-browser-remember','REQUIRED')
    items=mfa.execution_rows(api,parent)
    guard.require(next(i for i,r in enumerate(items) if r.get('id')==writer['id'])>
                  next(i for i,r in enumerate(items) if r.get('id')==otp['id']), 'WRITER_MUST_FOLLOW_OTP')
    mfa.verify_flow(api)
    print('REMEMBERED_BROWSER_ENABLED: consent after OTP; 30 days; password always required on new session')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply',action='store_true')
    args=parser.parse_args()
    try:
        root=guard.checked_path('.local/copy-dev');verify_acl(root)
        api=mfa.api_for(admin_token(parse_env((root/'compose.env').read_text(encoding='utf-8'))))
        if args.apply:apply(api)
        else:mfa.verify_flow(api);print('MFA_FLOW_VERIFIED; no changes')
    except Exception as error:
        print('BLOCKED',str(error) if isinstance(error,guard.Stop) else type(error).__name__)
        raise SystemExit(1)
