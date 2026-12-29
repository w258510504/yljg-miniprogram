// 原子接口：查看老人基础档案（个人中心档案）
// 场景：用户在个人中心查看老人基础档案（姓名、性别、年龄、地址、所属门店等）。
// 数据源：GET /api/user/profile（私有，需登录）
const { apiGetPrivate, err } = require('./_request.js');

function maskPhone(p) {
  const s = String(p || '');
  return s.length >= 7 ? s.slice(0, 3) + '****' + s.slice(-4) : '';
}

function calcAge(birthday) {
  if (!birthday) return null;
  const d = new Date(birthday);
  if (isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age >= 0 && age < 130 ? age : null;
}

async function getElderProfile() {
  try {
    const u = (await apiGetPrivate('/api/user/profile')) || {};
    const profile = {
      name: String(u.name || ''),
      gender: u.gender === 1 || u.gender === '1' || u.gender === '男' ? '男' : (u.gender === 2 || u.gender === '2' || u.gender === '女' ? '女' : String(u.gender || '')),
      birthday: u.birthday ? String(u.birthday).slice(0, 10) : '',
      address: String(u.address || ''),
      phoneMasked: maskPhone(u.phone),
      points: Number(u.points || 0),
      storeId: Number(u.storeId || u.store_id || 0) || undefined
    };
    const age = calcAge(u.birthday);
    if (age != null) profile.age = age;
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `老人档案：${profile.name || '未填写姓名'}${profile.gender ? '，' + profile.gender : ''}${age != null ? '，' + age + ' 岁' : ''}${profile.address ? '，住址：' + profile.address : ''}。请直接用 1～2 句话把用户问到的档案信息说清楚（不要在正文里念出完整手机号）；点击下方卡片进入个人中心查看完整档案。`
      }],
      structuredContent: profile,
      handoff: () => ({ query: 'focus=archive', payload: profile }) // 2026-12-29：个人中心顶部展示我的档案字段
    };
  } catch (e) {
    if (e && e.authText) return err(e.authText);
    if (e && e.code === 401) return err('查看老人档案需要先登录。请引导用户点击下方卡片进入个人中心登录后查看。禁止编造姓名、年龄或住址。');
    return err('查询老人档案失败：' + (e && e.message || '未知错误') + '。请引导用户点击下方卡片进入个人中心查看。');
  }
}

module.exports = getElderProfile;
