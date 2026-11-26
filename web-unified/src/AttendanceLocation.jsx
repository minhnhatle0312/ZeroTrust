import React from 'react';

export default function AttendanceLocation({checked,disabled,onChange,review}) {
  return <section className="panel">
    <label><input type="checkbox" checked={checked} disabled={disabled} onChange={e=>onChange(e.target.checked)}/>
      Chia sẻ vị trí một lần khi chấm công</label>
    <p>Nếu thiếu vị trí hoặc sai số vượt phạm vi 10 m, lượt đã ký sẽ được lưu để xác minh thủ công.</p>
    {review&&<p role="status">Lượt cần đối soát gần nhất hôm nay · {review.action==='check-in'?'Giờ vào':'Giờ ra'} · Mã {review.receipt}</p>}
  </section>;
}
