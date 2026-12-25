import json,subprocess as sp,sys,re,shutil
from pathlib import Path
p=Path(sys.argv[1]).resolve()
web=Path('video/thao-tac-2026-12-18T09-35-23-528Z').resolve()
ff='C:/Program Files/BlueStacks_nxt/ffmpeg.exe'
files=[p/'A.mp4',web/'thao-tac.mp4',p/'B.mp4']
def duration(f):
 info=sp.run([ff,'-hide_banner','-i',str(f)],capture_output=True).stderr.decode(errors='replace')
 h,m,s=re.search(r'Duration: (\d+):(\d+):([\d.]+)',info).groups()
 return 3600*int(h)+60*int(m)+float(s)
a,b,c=map(duration,files)
data=json.loads((p/'stats.json').read_text(encoding='utf8'))
cases=json.loads((web/'ket-qua.json').read_text(encoding='utf8'))
chapters=[(round((t+(0 if part=='A' else a+b))*1000),title) for part,t,title in data['chapters']]
chapters+= [(round((a+x['seconds'])*1000),'Chrome  /  '+x['title']) for x in cases['chapters']]
chapters.sort()
meta=';FFMETADATA1\ntitle=Nhịp Zero Trust • Kiểm thử và phòng thủ\n'
for i,(t,title) in enumerate(chapters):
 end=chapters[i+1][0] if i+1<len(chapters) else round(1000*(a+b+c))
 meta+=f'[CHAPTER]\nTIMEBASE=1/1000\nSTART={t}\nEND={end}\ntitle={title}\n'
(p/'meta.txt').write_text(meta,encoding='utf8')
(p/'list.txt').write_text(''.join("file '"+f.as_posix()+"'\n" for f in files),encoding='utf8')
out=Path('video/Nhip-ZeroTrust-Demo.mp4')
sp.run([ff,'-v','error','-f','concat','-safe','0','-i',str(p/'list.txt'),'-f','ffmetadata','-i',str(p/'meta.txt'),'-map','0:v','-map_metadata','1','-map_chapters','1','-c:v','copy','-movflags','+faststart',str(out)],check=True)
print(a,b,c,duration(out),len(chapters),sum(n for _,n in data['stats']),out.stat().st_size)
out.with_suffix('.json').write_text(json.dumps(dict(scope='Isolated PowerShell tests, historical UI screenshots and isolated Chrome demo',powershell=data['stats'],chapters_ms=chapters),indent=2,ensure_ascii=False),encoding='utf8')

