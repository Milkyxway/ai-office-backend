export function dateOnly(d) {
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
function offset(d,n) { const x=new Date(d); x.setDate(x.getDate()+n); return x; }
function dateFrom(y,m,d) {
  const x=new Date(Number(y),Number(m)-1,Number(d));
  return x.getFullYear()===Number(y)&&x.getMonth()===Number(m)-1&&x.getDate()===Number(d)?x:null;
}
export function ranges(text,now) {
  const iso=[...text.matchAll(/(\d{4})[-年/](\d{1,2})[-月/](\d{1,2})日?/g)]
    .map(m=>dateFrom(m[1],m[2],m[3]));
  if(iso.some(x=>!x)) return { error:'日期不存在，请提供有效日期。' };
  if(iso.length>2) return { error:'请给出一个开始和结束日期。' };
  if(iso.length) return { start:dateOnly(iso[0]),end:dateOnly(iso[1]||iso[0]) };
  const n=text.match(/(?:最近|近|过去)(\d{1,3}|一|两|二|三|七|十|十四|三十)天/);
  if(n) {
    const cn={一:1,两:2,二:2,三:3,七:7,十:10,十四:14,三十:30};
    const count=cn[n[1]]||Number(n[1]);
    if(count<1||count>366)return {error:'天数需在 1 至 366 之间。'};
    return {start:dateOnly(offset(now,1-count)),end:dateOnly(now)};
  }
  const monday=offset(now,-((now.getDay()+6)%7));
  if(/上周|上星期/.test(text))return {start:dateOnly(offset(monday,-7)),end:dateOnly(offset(monday,-1))};
  if(/本周|这周|本星期/.test(text))return {start:dateOnly(monday),end:dateOnly(now)};
  if(/昨天|昨日/.test(text))return {start:dateOnly(offset(now,-1)),end:dateOnly(offset(now,-1))};
  if(/今天|今日/.test(text))return {start:dateOnly(now),end:dateOnly(now)};
  if(/上个月|上月/.test(text))return {start:dateOnly(new Date(now.getFullYear(),now.getMonth()-1,1)),end:dateOnly(new Date(now.getFullYear(),now.getMonth(),0))};
  if(/本月|这个月|当月/.test(text))return {start:dateOnly(new Date(now.getFullYear(),now.getMonth(),1)),end:dateOnly(now)};
  return null;
}
