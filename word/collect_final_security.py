"""Run explicitly selected isolated suites and publish only sanitized TAP evidence."""
from pathlib import Path
import subprocess,json,re,hashlib,datetime
root=Path(__file__).resolve().parent.parent
out=root/'word/minh_chung/tong_ket/an_ninh_20261215';out.mkdir(parents=True,exist_ok=True)
private=root/'.runtime/report-security-20261215';private.mkdir(parents=True,exist_ok=True)
files=['backend/security.test.js','backend/sso.test.js','backend/api-policy.test.js','backend/unified-access.test.js','backend/identity-bindings.test.js','backend/directory-errors.test.js','backend/security-response.test.js','backend/governance-control.test.js','backend/attendance-qr.test.js','backend/device-enrollments.test.js','backend/attendance-sessions.test.js','backend/copy-dev-migrate.test.js','backend/week5-10.test.js','backend/retention.test.js','shared/api-session.test.mjs','web-unified/src/attendance-scan.test.mjs']
results=[]
for file in files:
 r=subprocess.run(['node','--test','--test-reporter=tap',file],cwd=root,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
 text=r.stdout.decode('utf-8',errors='replace');(private/(Path(file).name+'.log')).write_text(text,encoding='utf-8')
 counts={k:int(v) for k,v in re.findall(r'^# (tests|pass|fail|skipped) (\d+)',text,re.M)}
 cases=[{'status':m[1],'name':m[2]} for m in re.finditer(r'^\s*(ok|not ok) \d+ - (.+)$',text,re.M)]
 row={'file':file,'command':'node --test --test-reporter=tap '+file,'exit':r.returncode,'counts':counts,'cases':cases,'sourceSha256':hashlib.sha256((root/file).read_bytes()).hexdigest()}
 results.append(row);print(file,json.dumps(counts),'exit',r.returncode,flush=True)
doc={'date':'2026-12-15','scope':'Isolated fixtures; synthetic identities; no live LDAP/Keycloak or physical camera. Counts are Node test counts, not vulnerability coverage.','suites':results}
(out/'results.json').write_text(json.dumps(doc,ensure_ascii=False,indent=2),encoding='utf-8')
safe=[]
for row in results:
 safe += [row['command'],'SOURCE_SHA256 '+row['sourceSha256'],json.dumps(row['counts'])]+[c['status']+' '+c['name'] for c in row['cases']]+['']
(out/'test-evidence.txt').write_text('\n'.join(safe),encoding='utf-8')
raise SystemExit(any(x['exit'] for x in results))
