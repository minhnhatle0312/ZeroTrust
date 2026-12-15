"""Register the admin-managed remember preference. Only the own-user API can change it."""
import copy_dev as guard
import copy_dev_mfa_assurance as mfa
from copy_dev_import_realm import admin_token
from copy_dev_runtime import parse_env,verify_acl

def main():
    import sys,json
    guard.require(sys.argv[1:]==['--apply'],'EXPLICIT_APPLY_REQUIRED')
    root=guard.checked_path('.local/copy-dev');verify_acl(root)
    api=mfa.api_for(admin_token(parse_env((root/'compose.env').read_text(encoding='utf-8'))))
    profile=api('/users/profile')
    name='nhip.browser.remember.enabled'
    found=[a for a in profile.get('attributes',[]) if a.get('name')==name]
    expected={'name':name,'displayName':'Allow remembered browser','permissions':{'view':['admin'],'edit':['admin']},'validations':{'options':{'options':['true','false']}}}
    if found:
        guard.require(len(found)==1 and found[0].get('permissions')==expected['permissions'],'BROWSER_PREFERENCE_POLICY_CHANGED')
        print('BROWSER_PREFERENCE_ALREADY_REGISTERED');return
    folder,check=mfa.snapshot_path()
    (folder/'user-profile-before.json').write_text(json.dumps(profile,indent=2),encoding='utf-8');check(folder)
    api('/users/profile','PUT',{**profile,'attributes':[*profile.get('attributes',[]),expected]})
    observed=api('/users/profile')
    guard.require(any(a.get('name')==name and a.get('permissions')==expected['permissions'] for a in observed['attributes']),'BROWSER_PREFERENCE_POSTCHECK')
    print('BROWSER_PREFERENCE_REGISTERED')

if __name__=='__main__':
    try:main()
    except Exception as error:
        print('BLOCKED',str(error) if isinstance(error,guard.Stop) else type(error).__name__)
        raise SystemExit(1)
