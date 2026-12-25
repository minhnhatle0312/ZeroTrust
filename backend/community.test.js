const {test}=require('node:test');
const assert=require('node:assert/strict');
const {fixture}=require('../tests/fixtures/profile-http.cjs');
const chat='/api/community/chat',news='/api/community/news';
async function setup(t){
 const f=await fixture();
 t.after(()=>f.close());
 return f;
}
test('news is shared and upcoming meetings are sorted',async t=>{
 const {request}=await setup(t);
 const post={title:'Ngày hội',body:'Chương trình mẫu cho toàn đơn vị',place:'Sảnh B',cover:2};
 for(const day of ['20','19']){
  const r=await request('employee',news,'POST',{...post,meeting:'2099-01-'+day+'T03:00:00Z'});
  assert.equal(r.status,201);
 }
 assert.equal((await request('employee',news,'POST',post)).status,201);
 const {body}=await request('manager',news);
 assert.equal(body.items.length,3);
 assert.equal(body.meetings.length,2);
 assert.equal(body.meetings[0].meeting,'2099-01-19T03:00:00.000Z');
 assert.equal(body.items[0].author,'employee');
});
test('reject spoofed authors, past meetings and invalid covers',async t=>{
 const {request}=await setup(t);
 const post={title:'Ngày hội',body:'Chương trình mẫu',cover:1};
 for(const data of [{author:'manager'},{meeting:'2001-01-01T00:00:00Z',place:'AB'},{cover:8}])
  assert.equal((await request('employee',news,'POST',{...post,...data})).status,400);
 assert.equal((await request('admin',news,'GET',undefined,'security-dashboard')).status,403);
});
test('private conversation is bidirectional and isolated from third parties and public room',async t=>{
 const {request}=await setup(t);
 for(const [actor,peer] of [['employee','manager'],['manager','employee'],['admin',null]])
  assert.equal((await request(actor,chat,'POST',{body:'Xin chào',peer})).status,201);
 for(const [actor,peer,count] of [['employee','manager',2],['manager','employee',2],['admin','employee',0],['employee','',1]]){
  const r=await request(actor,chat+(peer?'?peer='+peer:''));
  assert.equal(r.body.items.length,count);
 }
});
test('reject cross-team chat and empty messages',async t=>{
 const {store,request}=await setup(t);
 store.run("UPDATE staff SET team='B' WHERE id='manager'");
 assert.equal((await request('employee',chat+'?peer=manager')).status,403);
 assert.equal((await request('employee',chat,'POST',{body:'Hello',peer:'manager'})).status,403);
 assert.equal((await request('employee',chat,'POST',{body:' '})).status,400);
});

test('room access requires both invitation and current team, including for admin',async t=>{
 const {request,store}=await setup(t);
 const path='/api/community/rooms';
 const created=await request('employee',path,'POST',{title:'Dự án',members:['manager','auditor']});
 assert.equal(created.status,201);
 const room=created.body.room;
 assert.equal((await request('manager',chat,'POST',{room,body:'Tin riêng'})).status,201);
 const thread=await request('auditor',chat+'?room='+room);
 assert.equal(thread.body.items.length,1);
 assert.equal(thread.body.members.length,3);
 assert.equal((await request('employee',chat+'?room='+room)).body.items.length,1);
 const publicChat=await request('admin',chat);
 assert.equal(publicChat.body.items.length,0);
 assert.equal(publicChat.body.rooms.length,0);
 assert.equal((await request('admin',chat+'?room='+room)).status,403);
 assert.equal((await request('admin',chat,'POST',{room,body:'Kiểm tra'})).status,403);
 assert.equal((await request('manager',chat,'POST',{room,peer:'employee',body:'Trùng đích'})).status,403);
 store.run("UPDATE staff SET team='B' WHERE id='manager'");
 assert.equal((await request('manager',chat+'?room='+room)).status,403);
 assert.equal((await request('employee',path,'POST',{title:'Dự án',members:['manager']})).status,403);
});
test('news cover is normalized, served separately and limited to raster PNG',async t=>{
 const {request}=await setup(t);
 const {png}=require('../tests/fixtures/avatar-png.cjs');
 const post={title:'Ảnh mới',body:'Chia sẻ bức ảnh',cover:0};
 const image=png({extra:'tEXt'}).toString('base64');
 const result=await request('employee',news,'POST',{...post,image});
 assert.equal(result.status,201);
 const first=(await request('manager',news)).body.items[0];
 assert.equal(first.hasImage,1);
 assert.equal(first.image,undefined);
 const read=await request('manager',news+'/'+result.body.id+'/cover');
 assert.equal(read.status,200);
 assert.equal(read.body.image,'data:image/png;base64,'+png().toString('base64'));
 assert.equal((await request('employee',news,'POST',{...post,image:'invalid'})).status,400);
 assert.equal((await request('employee',news,'POST',{...post,image:png({width:1281}).toString('base64')})).status,400);
 assert.equal((await request('employee',news)).body.items.length,1);
});

test('photo payload above the default JSON limit can be posted and read back',async t=>{
 const {request}=await setup(t);
 const {png}=require('../tests/fixtures/avatar-png.cjs');
 const width=720,height=240,stride=width*4+1;
 const pixels=require('node:crypto').randomBytes(stride*height);
 for(let i=0;i<height;i++)pixels[i*stride]=0;
 const image=png({width,height,pixels}).toString('base64');
 const r=await request('employee',news,'POST',{title:'Ảnh rộng',body:'Ảnh minh họa bài viết',cover:0,image});
 assert.equal(r.status,201);
 const cover=await request('manager',news+'/'+r.body.id+'/cover');
 assert.ok(cover.status===200&&cover.body.image.length>256*1024);
});

test('calendar follows Vietnam month boundaries and replies belong to the signed-in user',async t=>{
 const {request}=await setup(t);
 const path='/api/community/meetings';
 await request('employee',news,'POST',{title:'Lịch họp',body:'Kế hoạch tháng mới',meeting:'2098-12-31T17:00:00Z',place:'Lab',cover:2});
 const month=()=>request('manager',path+'?month=2099-01');
 const item=(await month()).body.meetings[0];
 assert.equal((await request('admin',path+'?month=2098-12')).body.meetings.length,0);
 const reply=path+'/'+item.id+'/reply';
 assert.equal((await request('manager',reply,'POST',{answer:'later'})).status,400);
 for(const answer of ['yes','no']){
  assert.equal((await request('manager',reply,'POST',{answer})).status,200);
  assert.equal((await month()).body.meetings[0].answer,answer);
 }
 assert.equal((await request('employee',path+'?month=2099-01')).body.meetings[0].answer,null);
});
