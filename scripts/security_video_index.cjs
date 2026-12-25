const fs=require('node:fs'),path=require('node:path');
const folder=process.argv[2];
const report=JSON.parse(fs.readFileSync(path.join(folder,'ket-qua.json'),'utf8'));
const {chapters,cases}=report;
if(!cases.every(c=>c.pass)||chapters.length!==cases.length)throw Error('Incomplete');
const file=fs.existsSync(path.join(folder,'thao-tac.mp4'))?'thao-tac.mp4':'kiem-thu-loi-va-canh-bao.webm';
function stamp(t){return Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')}
const rows=chapters.map(({seconds,title},i)=>`<li><button data-time="${seconds}"><time>${stamp(seconds)}</time> ${i+1}. ${title}</button>
<div><code>HTTP ${cases[i].http} · ${cases[i].code}</code>
${fs.existsSync(path.join(folder,'click-'+(i+1)+'.png'))?'<a target="_blank" href="click-'+(i+1)+'.png">Nhấp chuột</a>　':''}<a target="_blank" href="go-${i+1}.png">Ảnh nhập</a>　<a target="_blank" href="case-${i+1}.png">Kết quả</a></div></li>`).join('');
fs.writeFileSync(path.join(folder,'XEM_VIDEO.html'),`<!doctype html>
<html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Nhịp • 19 ca kiểm thử lỗi</title>
<style>
body{font:16px/1.5 Segoe UI,Arial;color:#16334b;background:#edf3f6;max-width:1640px;margin:2% auto;padding:0 2%}
h1{font-size:clamp(23px,2.2vw,34px);margin:.25em 0}
b,time{color:#00705f}main{display:grid;grid-template-columns:minmax(0,1fr) 420px;gap:20px}
video{width:100%;border-radius:12px;background:#102a42}ol{margin:0;background:white;list-style:none;overflow:auto;height:min(78vh,calc(60vw - 242px));min-height:360px;border-radius:12px;padding:0}
li{padding:12px 16px;border-bottom:1px solid #d2dce7}li.active{background:#cff3ed}li:hover{background:#e5f2ff}
button{font:600 16px Segoe UI;border:none;background:none;color:inherit;cursor:pointer;text-align:left;padding:0;width:100%}
time{margin-right:10px;font-variant-numeric:tabular-nums}code{display:block;font-size:13px;margin:4px 0}a{color:#1556a4}li a{font-size:14px}
@media(max-width:950px){main{display:block}ol{height:auto}section{position:sticky;top:0;background:#edf3f6}}
</style>
<b>NHỊP　 /　 ZERO TRUST　　 •　　 18.12.2026</b>
<h1>19 kịch bản lỗi bảo mật và dữ liệu</h1>
<p>Chọn tên một ca để phát từ bước nhập liệu. Vòng vàng đánh dấu con trỏ, vòng cam báo nhấp chuột. Thanh dưới hiển thị phím vừa gõ. Video không có âm thanh.</p>
<main><section><video controls playsinline preload="metadata" poster="case-11.png" src="${file}"></video>
<a href="${file}" download>Tải video</a>　·　<a href="tong-ket.png" target="_blank">Ảnh tổng kết</a>　·　<a href="ket-qua.json" target="_blank">Báo cáo JSON</a></section>
<ol>${rows}</ol></main>
<p><b>${cases.length}/${chapters.length} phản hồi đúng dự kiến.</b> Quyền nhân viên vẫn là employee. Bảng SecurityLive chỉ hiển thị tối đa ba cảnh báo gần đây và có thể gộp nhiều lần phát sinh.</p>
<p>Chrome nhận sự kiện chuột và bàn phím tự động trên trang kiểm thử riêng. Backend dự án xử lý dữ liệu trong SQLite tạm với khóa ký thử. Danh tính và kiểm tra phiên được mô phỏng. Không kết nối Keycloak, LDAP hay máy thứ hai.</p>
<script>
const video=document.querySelector('video'), buttons=[...document.querySelectorAll('button')];
for(const button of buttons)button.onclick=()=>{video.currentTime=+button.dataset.time;video.play()};
video.ontimeupdate=()=>{let current=buttons.filter(b=>+b.dataset.time<=video.currentTime).pop();for(const b of buttons)b.parentNode.classList.toggle('active',b===current)};
</script></html>`);

