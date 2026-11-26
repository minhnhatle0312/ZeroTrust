export const profileFields=[['preferredName','Tên thường dùng',100],['phone','Số điện thoại',32],['address','Địa chỉ',300],['birthDate','Ngày sinh',10],['emergencyContact','Liên hệ khẩn cấp',200]];
export function profileBody(form,admin=false) {
  const keys=profileFields.map(([key])=>key).concat(admin?['jobTitle']:[]);
  return {...Object.fromEntries(keys.map(key=>[key,String(form[key]??'').trim()])),version:form.version};
}
export function profileProblem(form,admin=false,now=new Date()) {
  const body=profileBody(form,admin);
  for(const [key,,limit] of profileFields.concat(admin?[['jobTitle','',100]]:[]))
    if(body[key].length>limit||/[\u0000-\u001f\u007f]/.test(body[key]))return 'Thông tin quá dài hoặc có ký tự điều khiển không hợp lệ.';
  if(body.phone&&!/^\+?[0-9 ()-]{6,32}$/.test(body.phone))return 'Số điện thoại cần 6–32 ký tự, chỉ gồm số, dấu +, khoảng trắng, ngoặc hoặc dấu gạch ngang.';
  if(body.birthDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(body.birthDate)||Number.isNaN(Date.parse(body.birthDate))||new Date(body.birthDate).toISOString().slice(0,10)!==body.birthDate||body.birthDate>now.toISOString().slice(0,10)))return 'Ngày sinh không hợp lệ hoặc ở tương lai.';
  return '';
}
export function profileError(error) {
  const messages={401:'Phiên đã kết thúc. Đăng nhập lại trước khi lưu.',403:'Bạn không có quyền thực hiện thao tác này.',409:'Dữ liệu đã thay đổi hoặc đang bị khóa. Tải bản mới để đối chiếu trước khi lưu.',413:'Ảnh quá lớn. Chọn PNG tối đa 256 KiB.',429:'Bạn đã tải ảnh quá nhiều lần. Vui lòng thử lại sau.',503:'Dịch vụ hoặc kho hồ sơ chưa sẵn sàng. Dữ liệu bạn nhập vẫn được giữ.'};
  return messages[error.status]||error.message||'Không kết nối được máy chủ. Dữ liệu bạn nhập vẫn được giữ.';
}
export async function saveProfile(api,path,form,admin=false) {
  return (await api(path,'PATCH',profileBody(form,admin))).profile;
}
