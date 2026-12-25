function registerCommunity(app,{store,roles,send,mutate,fields,text,reject,now}){
  const member=roles('employee','manager','admin','auditor');
  const active="disabled=0 AND governance_state='active' AND (identity_source<>'ldap' OR directory_status='active')";
  const exists=table=>store.one("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",table);
  const peer=(req,value)=>{
    if(value===undefined || value===null)return null;
    if(typeof value!=='string'||value===req.staff.id||
      !store.one(`SELECT id FROM staff WHERE id=? AND team=? AND ${active}`,value,req.staff.team))
      reject(403,'INVALID_RECIPIENT','Người nhận phải đang hoạt động trong cùng nhóm.');
    return value;
  };
  const images=()=>exists('workspace_covers');
  app.get('/api/community/news/:id/cover',member,(req,res)=>{
    const row=images()&&store.one('SELECT image FROM workspace_covers WHERE article=?',req.params.id);
    if(!row)reject(404,'COVER_NOT_FOUND','Không tìm thấy ảnh bìa.');
    send(req,res,200,{image:'data:image/png;base64,'+Buffer.from(row.image).toString('base64')});
  });
  app.get('/api/community/news',member,(req,res)=>{
    const items=exists('workspace_news')?store.all(`SELECT n.*,s.name,${images()?'EXISTS(SELECT 1 FROM workspace_covers WHERE article=n.id)':'0'} AS hasImage FROM workspace_news n
      JOIN staff s ON s.id=n.author ORDER BY n.id DESC LIMIT 100`):[];
    const meetings=exists('workspace_news')?store.all(`SELECT n.*,s.name FROM workspace_news n
      JOIN staff s ON s.id=n.author WHERE n.meeting>=? ORDER BY n.meeting LIMIT 100`,now().toISOString()):[];
    send(req,res,200,{items,meetings,serverTime:now().toISOString()});
  });
  app.get('/api/community/meetings',member,(req,res)=>{
    const month=req.query.month;
    if(month!==undefined&&(typeof month!=='string'||!/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(month)))
      reject(400,'INVALID_MONTH','Tháng không hợp lệ.');
    const time=now(),start=month?new Date(month+'-01T00:00:00+07:00'):time;
    const end=month?new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),1,-7)):new Date(+time+86400000);
    const replies=exists('workspace_meeting_replies');
    const meetings=exists('workspace_news')?store.all(`SELECT n.id,n.title,n.meeting,n.place,n.body,s.name,
      ${replies?'r.answer':'NULL'} AS answer FROM workspace_news n JOIN staff s ON s.id=n.author
      ${replies?'LEFT JOIN workspace_meeting_replies r ON r.article=n.id AND r.staff_id=?':''}
      WHERE n.meeting>=? AND n.meeting<? ORDER BY n.meeting,n.id`,
      ...(replies?[req.staff.id]:[]),start.toISOString(),end.toISOString()):[];
    send(req,res,200,{meetings,serverTime:time.toISOString()});
  });
  app.post('/api/community/meetings/:id/reply',member,(req,res)=>{
    fields(req.body,['answer']);
    const answer=req.body.answer;
    if(!['yes','no'].includes(answer))reject(400,'INVALID_REPLY','Chọn tham gia hoặc không tham gia.');
    mutate(req,res,'MEETING_REPLY',()=>{
      if(!exists('workspace_news')||!store.one('SELECT id FROM workspace_news WHERE id=? AND meeting>?',req.params.id,now().toISOString()))
        reject(404,'MEETING_NOT_FOUND','Cuộc họp không tồn tại hoặc đã bắt đầu.');
      store.db.exec(`CREATE TABLE IF NOT EXISTS workspace_meeting_replies(
        article INTEGER REFERENCES workspace_news(id),staff_id TEXT REFERENCES staff(id),
        answer TEXT NOT NULL CHECK(answer IN ('yes','no')),PRIMARY KEY(article,staff_id)) STRICT`);
      store.run('INSERT INTO workspace_meeting_replies VALUES(?,?,?) ON CONFLICT(article,staff_id) DO UPDATE SET answer=excluded.answer',
        req.params.id,req.staff.id,answer);
      return {answer};
    });
  });
  app.post('/api/community/news',member,(req,res)=>{
    fields(req.body,['title','body','meeting','place','cover','image']);
    const {title,body,meeting,place,cover}=req.body;
    if(!text(title,3,120)||!text(body,10,3000)||!Number.isInteger(cover)||cover<0||cover>7)
      reject(400,'INVALID_ARTICLE','Kiểm tra tiêu đề, nội dung và ảnh bìa.');
    if(meeting!=null&&(!text(meeting,20,30)||!Number.isFinite(Date.parse(meeting))||
      Date.parse(meeting)<=now().getTime()||!text(place,2,100)))
      reject(400,'INVALID_MEETING','Chọn giờ họp trong tương lai và nhập địa điểm.');
    let image;
    if(req.body.image!=null){
      try{image=require('./avatar-png').normalizePng(req.body.image,{maxBytes:1024*1024,maxSide:1280});}
      catch{reject(400,'INVALID_COVER','Ảnh bìa không hợp lệ. Chọn ảnh khác hoặc giảm kích thước.');}
    }
    mutate(req,res,'WORKSPACE_NEWS_CREATED',()=>{
      store.db.exec(`CREATE TABLE IF NOT EXISTS workspace_news(
        id INTEGER PRIMARY KEY,author TEXT NOT NULL REFERENCES staff(id),title TEXT NOT NULL,
        body TEXT NOT NULL,cover INTEGER NOT NULL,created TEXT NOT NULL,meeting TEXT,place TEXT) STRICT`);
      const article=store.run('INSERT INTO workspace_news(author,title,body,cover,created,meeting,place) VALUES(?,?,?,?,?,?,?)',
        req.staff.id,title.trim(),body.trim(),cover,now().toISOString(),meeting?new Date(meeting).toISOString():null,meeting?place.trim():null);
      if(image){
        store.db.exec('CREATE TABLE IF NOT EXISTS workspace_covers(article INTEGER PRIMARY KEY REFERENCES workspace_news(id),image BLOB NOT NULL) STRICT');
        store.run('INSERT INTO workspace_covers(article,image) VALUES(?,?)',article.lastInsertRowid,image);
      }
      return {id:article.lastInsertRowid};
    },201);
  });
  const rooms=req=>exists('workspace_rooms')?store.all(`SELECT r.id,r.title FROM workspace_rooms r
    JOIN workspace_members m ON m.room=r.id WHERE m.person=? AND r.team=? ORDER BY r.id DESC`,req.staff.id,req.staff.team):[];
  function checkRoom(req,input){
    if(input.room==null)return null;
    if(input.peer!=null||typeof input.room!=='string'||!rooms(req).some(r=>String(r.id)===input.room))
      reject(403,'ROOM_DENIED','Bạn không có quyền vào phòng này.');
    return input.room;
  }
  app.post('/api/community/rooms',member,(req,res)=>{
    fields(req.body,['title','members']);
    const {title,members}=req.body;
    if(!text(title,2,70)||!Array.isArray(members)||!members.length||members.length>30||
       members.some(id=>typeof id!=='string')||new Set(members).size!==members.length)
      reject(400,'INVALID_ROOM','Nhập tên phòng và chọn từ 1 đến 30 đồng nghiệp.');
    mutate(req,res,'WORKSPACE_ROOM_CREATED',()=>{
      for(const id of members)peer(req,id);
      store.db.exec(`CREATE TABLE IF NOT EXISTS workspace_rooms(id INTEGER PRIMARY KEY,title TEXT NOT NULL,team TEXT NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS workspace_members(room INTEGER REFERENCES workspace_rooms(id),person TEXT REFERENCES staff(id),PRIMARY KEY(room,person)) STRICT;
        CREATE TABLE IF NOT EXISTS workspace_room_messages(id INTEGER PRIMARY KEY,room INTEGER NOT NULL REFERENCES workspace_rooms(id),
          author TEXT NOT NULL REFERENCES staff(id),body TEXT NOT NULL,created TEXT NOT NULL) STRICT;
        CREATE INDEX IF NOT EXISTS room_history ON workspace_room_messages(room,id)`);
      const room=store.run('INSERT INTO workspace_rooms(title,team) VALUES(?,?)',title.trim(),req.staff.team).lastInsertRowid;
      for(const id of [req.staff.id,...members])store.run('INSERT INTO workspace_members(room,person) VALUES(?,?)',room,id);
      return {room:String(room)};
    },201);
  });
  app.get('/api/community/chat',member,(req,res)=>{
    const recipient=peer(req,req.query.peer);
    const people=store.all(`SELECT id,name,username FROM staff WHERE team=? AND id<>? AND ${active} ORDER BY name`,req.staff.team,req.staff.id);
    const room=checkRoom(req,req.query);
    if(room){
      const items=store.all(`SELECT m.*,s.name FROM workspace_room_messages m JOIN staff s ON s.id=m.author
        WHERE m.room=? ORDER BY m.id DESC LIMIT 80`,room).reverse();
      const members=store.all('SELECT s.name,s.username FROM workspace_members m JOIN staff s ON s.id=m.person WHERE room=? ORDER BY s.name',room);
      return send(req,res,200,{people,items,rooms:rooms(req),members});
    }
    const items=exists('workspace_chat')?store.all(`SELECT m.*,s.name FROM workspace_chat m JOIN staff s ON s.id=m.author
      WHERE ${recipient===null?'m.recipient IS NULL':'(m.author=? AND m.recipient=?) OR (m.author=? AND m.recipient=?)'}
      ORDER BY m.id DESC LIMIT 80`,...(recipient===null?[]:[req.staff.id,recipient,recipient,req.staff.id])).reverse():[];
    send(req,res,200,{people,items,rooms:rooms(req)});
  });
  app.post('/api/community/chat',member,(req,res)=>{
    fields(req.body,['body','peer','room']);
    if(!text(req.body.body,1,800))reject(400,'INVALID_MESSAGE','Nhập từ 1 đến 800 ký tự.');
    mutate(req,res,'WORKSPACE_MESSAGE_SENT',()=>{
      const room=checkRoom(req,req.body);
      if(room){
        store.run('INSERT INTO workspace_room_messages(room,author,body,created) VALUES(?,?,?,?)',room,req.staff.id,req.body.body.trim(),now().toISOString());
        return {};
      }
      const recipient=peer(req,req.body.peer);
      store.db.exec(`CREATE TABLE IF NOT EXISTS workspace_chat(
        id INTEGER PRIMARY KEY,author TEXT NOT NULL REFERENCES staff(id),recipient TEXT REFERENCES staff(id),
        body TEXT NOT NULL,created TEXT NOT NULL) STRICT;
        CREATE INDEX IF NOT EXISTS workspace_chat_room ON workspace_chat(recipient,author,id)`);
      store.run('INSERT INTO workspace_chat(author,recipient,body,created) VALUES(?,?,?,?)',
        req.staff.id,recipient,req.body.body.trim(),now().toISOString());
      return {};
    },201);
  });
}
module.exports={registerCommunity};
