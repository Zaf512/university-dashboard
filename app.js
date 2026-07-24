const CFG=window.DASHBOARD_CONFIG||{};
const fmt=new Intl.NumberFormat('ar-SY',{maximumFractionDigits:1});
const moneyFmt=new Intl.NumberFormat('ar-SY',{maximumFractionDigits:0});
const charts={};
let refreshTimer=null;

function parseCSV(text){
  text=text.replace(/^\uFEFF/,'');
  const rows=[];let row=[],cell='',q=false;
  for(let i=0;i<text.length;i++){
    const c=text[i],n=text[i+1];
    if(c==='"'&&q&&n==='"'){cell+='"';i++;}
    else if(c==='"'){q=!q;}
    else if(c===','&&!q){row.push(cell);cell='';}
    else if((c==='\n'||c==='\r')&&!q){if(c==='\r'&&n==='\n')i++;row.push(cell);if(row.some(x=>x!==''))rows.push(row);row=[];cell='';}
    else cell+=c;
  }
  if(cell||row.length){row.push(cell);rows.push(row)}
  if(!rows.length)return [];
  const headers=rows.shift().map(x=>x.trim());
  return rows.map(r=>Object.fromEntries(headers.map((h,i)=>[h,(r[i]??'').trim()])));
}
function num(v){
  if(v===null||v===undefined||v===''||String(v).includes('غير معبأة'))return null;
  const s=String(v).trim().replace(/[٬،,]/g,'').replace(/٫/g,'.').replace(/%/g,'');
  const n=Number(s);return Number.isFinite(n)?n:null;
}
function sum(rows,key){return rows.reduce((a,r)=>a+(num(r[key])||0),0)}
function sumValue(rows){return rows.reduce((a,r)=>a+(num(r['قيمة البند'])||0),0)}
function uniq(rows,key){return [...new Set(rows.map(r=>r[key]).filter(Boolean))]}
function getSource(kind){const remote=kind==='ov'?CFG.OV_CSV_URL:CFG.EI_CSV_URL;return remote||`data/${kind}.csv`}
async function load(kind){
  const url=getSource(kind)+(getSource(kind).includes('?')?'&':'?')+'_ts='+Date.now();
  const res=await fetch(url,{cache:'no-store'});
  if(!res.ok)throw new Error('تعذر تحميل البيانات من المصدر');
  return parseCSV(await res.text());
}
function setText(id,val){const el=document.getElementById(id);if(el)el.textContent=val}
function setStatus(kind,message='تم تحميل أحدث البيانات'){
  const src=(kind==='ov'?CFG.OV_CSV_URL:CFG.EI_CSV_URL)?'Google Sheets':'الملف المحلي';
  setText('sourceStatus',`${message} • المصدر: ${src} • ${new Date().toLocaleString('ar-SY')}`);
}
function makeChart(id,type,data,options={}){
  if(charts[id])charts[id].destroy();
  const el=document.getElementById(id);if(!el)return;
  const isCircular=type==='doughnut'||type==='pie';
  charts[id]=new Chart(el,{type,data,options:{responsive:true,maintainAspectRatio:false,animation:{duration:450},plugins:{legend:{position:'bottom',labels:{font:{family:'Cairo',size:10},usePointStyle:true}},tooltip:{titleFont:{family:'Cairo'},bodyFont:{family:'Cairo'},callbacks:{label:(ctx)=>`${ctx.dataset.label?ctx.dataset.label+': ':''}${moneyFmt.format(ctx.raw||0)}`}}},scales:isCircular?{}:{x:{ticks:{font:{family:'Cairo',size:9}},grid:{display:false}},y:{ticks:{font:{family:'Cairo',size:9}},grid:{color:'#eee9df'}}},...options}});
}
function fillSelect(id,values,label){const el=document.getElementById(id);if(!el)return;const old=el.value;el.innerHTML=`<option value="all">${label}</option>`+values.map(v=>`<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');if(values.includes(old))el.value=old}
function escapeHtml(v){return String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
function currencyKind(v){const s=String(v||'').toLowerCase();if(s.includes('دولار')||s.includes('usd')||s==='$')return 'USD';if(s.includes('سوري')||s.includes('ليرة')||s.includes('syp'))return 'SYP';return 'OTHER'}
function isRevenue(r){return String(r['نوع البند']||'').includes('إيراد')}
function isExpense(r){return String(r['نوع البند']||'').includes('مصروف')}
function dataQualityOne(r){const ignore=['مــــــ','مــــ','الجامعة','اسم الجامعة'];const keys=Object.keys(r).filter(k=>!ignore.includes(k));const ok=keys.filter(k=>num(r[k])!==null||(!String(r[k]).includes('غير معبأة')&&r[k]!=='')).length;return keys.length?Math.round(ok/keys.length*100):0}
function wireRefresh(kind,reload){
  const btn=document.getElementById('refreshButton');
  if(btn)btn.addEventListener('click',async()=>{btn.disabled=true;btn.textContent='جارٍ التحديث…';try{await reload();setStatus(kind,'تم التحديث يدويًا')}catch(e){setText('sourceStatus',e.message)}finally{btn.disabled=false;btn.textContent='↻ تحديث البيانات'}});
  clearInterval(refreshTimer);const mins=Number(CFG.REFRESH_MINUTES)||10;
  refreshTimer=setInterval(async()=>{try{await reload();setStatus(kind,'تم التحديث تلقائيًا')}catch(e){setText('sourceStatus',`فشل التحديث التلقائي • ${e.message}`)}},mins*60*1000);
}
function clearFilters(ids){ids.forEach(id=>{const el=document.getElementById(id);if(el)el.value='all'})}

async function initOverview(){
  let all=[];
  const reload=async()=>{document.body.classList.add('loading');try{all=await load('ov');populateOverviewFilters(all);renderOverviewFiltered(all);setStatus('ov')}finally{document.body.classList.remove('loading')}};
  ['universityFilter','cityFilter','qualityFilter'].forEach(id=>document.getElementById(id)?.addEventListener('change',()=>renderOverviewFiltered(all)));
  document.getElementById('clearFilters')?.addEventListener('click',()=>{clearFilters(['universityFilter','cityFilter','qualityFilter']);renderOverviewFiltered(all)});
  wireRefresh('ov',reload);
  try{await reload()}catch(e){document.getElementById('dataNotice').textContent=e.message}
}
function populateOverviewFilters(rows){fillSelect('universityFilter',uniq(rows,'الجامعة'),'جميع الجامعات');fillSelect('cityFilter',uniq(rows,'المدينة / القرية'),'جميع المواقع')}
function overviewFiltered(rows){
  const u=document.getElementById('universityFilter')?.value||'all';const c=document.getElementById('cityFilter')?.value||'all';const q=document.getElementById('qualityFilter')?.value||'all';
  return rows.filter(r=>{const pct=dataQualityOne(r);return (u==='all'||r['الجامعة']===u)&&(c==='all'||r['المدينة / القرية']===c)&&(q==='all'||(q==='high'&&pct>=75)||(q==='medium'&&pct>=50&&pct<75)||(q==='low'&&pct<50))});
}
function renderOverviewFiltered(all){renderOverview(overviewFiltered(all),all)}
function renderOverview(rows,all){
  const totalStudents=sum(rows,'إجمالي');
  const faculty=sum(rows,'الهيئة التدريسية');
  const staffKeys=['إداري تعليمي','الهيئة الفنية','مخبريين','إداريين','الهندسة والصيانة','الحرس','نظافة','موظفي شركة'];
  setText('kUniversities',fmt.format(rows.length));setText('kStudents',fmt.format(totalStudents));setText('kFaculty',fmt.format(faculty));setText('kStaff',fmt.format(staffKeys.reduce((a,k)=>a+sum(rows,k),0)));setText('kColleges',fmt.format(sum(rows,'عدد الكليات')));setText('kDepartments',fmt.format(sum(rows,'عدد الأقسام')));setText('kCampus',fmt.format(sum(rows,'مساحة الحرم الجامعي كاملة'))+' م²');setText('kDebtUsd',moneyFmt.format(sum(rows,'الديون دولار'))+' $');setText('kDebtSyp',moneyFmt.format(sum(rows,'الديون سوري'))+' ل.س');
  const labels=rows.map(r=>r['الجامعة']);
  makeChart('studentsChart','bar',{labels,datasets:[{label:'إجمالي الطلاب',data:rows.map(r=>num(r['إجمالي'])||0),backgroundColor:'#c7a35b',borderRadius:6}]},{indexAxis:'y'});
  makeChart('studentMixChart','doughnut',{labels:['سوري مقيم','سوري غير مقيم','غير سوري مقيم','غير سوري غير مقيم'],datasets:[{label:'الطلاب',data:['طالب سوري مقيم','طالب سوري غير مقيم','طالب غير سوري مقيم','طالب غير سوري غير مقيم'].map(k=>sum(rows,k)),backgroundColor:['#0f2948','#c7a35b','#65748a','#d9c89f']}]});
  makeChart('hrChart','bar',{labels,datasets:[{label:'هيئة تدريسية',data:rows.map(r=>num(r['الهيئة التدريسية'])||0),backgroundColor:'#0f2948'},{label:'هيئة فنية',data:rows.map(r=>num(r['الهيئة الفنية'])||0),backgroundColor:'#c7a35b'},{label:'إداريون',data:rows.map(r=>(num(r['إداريين'])||0)+(num(r['إداري تعليمي'])||0)),backgroundColor:'#8794a7'}]},{scales:{x:{stacked:true},y:{stacked:true}}});
  makeChart('infraChart','bar',{labels,datasets:[{label:'قاعات',data:rows.map(r=>num(r['عدد القاعات النظرية'])||0),backgroundColor:'#0f2948'},{label:'مخابر',data:rows.map(r=>num(r['عدد المخابر العملية'])||0),backgroundColor:'#c7a35b'},{label:'مكاتب',data:rows.map(r=>num(r['عدد المكاتب الإدارية'])||0),backgroundColor:'#8794a7'}]});
  makeChart('debtUsdChart','bar',{labels,datasets:[{label:'ديون بالدولار',data:rows.map(r=>num(r['الديون دولار'])||0),backgroundColor:'#315b82'}]},{indexAxis:'y'});
  makeChart('debtSypChart','bar',{labels,datasets:[{label:'ديون بالليرة السورية',data:rows.map(r=>num(r['الديون سوري'])||0),backgroundColor:'#9f3c43'}]},{indexAxis:'y'});
  makeChart('bankAccountsChart','bar',{labels,datasets:[{label:'دولار',data:rows.map(r=>num(r['حسابات بنكية دولار'])||0),backgroundColor:'#315b82'},{label:'ليرة سورية',data:rows.map(r=>num(r['حسابات بنكية سوري'])||0),backgroundColor:'#9f3c43'},{label:'يورو',data:rows.map(r=>num(r['حسابات بنكية يورو'])||0),backgroundColor:'#c7a35b'},{label:'ريال سعودي',data:rows.map(r=>num(r['حسابات بنكية ريال سعودي'])||0),backgroundColor:'#65748a'},{label:'دينار أردني',data:rows.map(r=>num(r['حسابات بنكية دينار أردني'])||0),backgroundColor:'#d9c89f'}]},{scales:{x:{stacked:true},y:{stacked:true}}});
  document.getElementById('quality').innerHTML=rows.map(r=>{const pct=dataQualityOne(r);return `<div class="quality-item"><b>${escapeHtml(r['الجامعة'])}</b><div class="bar"><i style="width:${pct}%"></i></div><span>${pct}%</span></div>`}).join('')||'<div class="empty">لا توجد نتائج مطابقة</div>';
  document.getElementById('ovTable').innerHTML=rows.map(r=>`<tr><td>${escapeHtml(r['الجامعة'])}</td><td>${escapeHtml(r['المدينة / القرية'])}</td><td>${num(r['إجمالي'])===null?'<span class="missing">غير متاح</span>':fmt.format(num(r['إجمالي']))}</td><td>${fmt.format(num(r['عدد الكليات'])||0)}</td><td>${fmt.format(num(r['الهيئة التدريسية'])||0)}</td><td>${moneyFmt.format(num(r['الديون دولار'])||0)}</td><td>${moneyFmt.format(num(r['الديون سوري'])||0)}</td></tr>`).join('')||'<tr><td colspan="7" class="empty">لا توجد نتائج مطابقة للفلاتر</td></tr>';
}

async function initFinancial(){
  let all=[];
  const reload=async()=>{document.body.classList.add('loading');try{all=await load('ei');populateFinancialFilters(all);renderFinancialFiltered(all);setStatus('ei')}finally{document.body.classList.remove('loading')}};
  ['universityFilter','yearFilter','typeFilter','categoryFilter','currencyFilter','valueStatusFilter'].forEach(id=>document.getElementById(id)?.addEventListener('change',()=>renderFinancialFiltered(all)));
  document.getElementById('clearFilters')?.addEventListener('click',()=>{clearFilters(['universityFilter','yearFilter','typeFilter','categoryFilter','currencyFilter','valueStatusFilter']);renderFinancialFiltered(all)});
  wireRefresh('ei',reload);
  try{await reload()}catch(e){document.getElementById('dataNotice').textContent=e.message}
}
function populateFinancialFilters(rows){
  fillSelect('universityFilter',uniq(rows,'الجامعة'),'جميع الجامعات');fillSelect('yearFilter',uniq(rows,'العام الدراسي'),'جميع الأعوام');fillSelect('typeFilter',uniq(rows,'نوع البند'),'جميع الأنواع');fillSelect('categoryFilter',uniq(rows,'تصنيف البند'),'جميع التصنيفات');fillSelect('currencyFilter',uniq(rows,'العملة'),'جميع العملات');
}
function financialFiltered(rows){
  const fields=[['universityFilter','الجامعة'],['yearFilter','العام الدراسي'],['typeFilter','نوع البند'],['categoryFilter','تصنيف البند'],['currencyFilter','العملة']];
  const status=document.getElementById('valueStatusFilter')?.value||'all';
  return rows.filter(r=>fields.every(([id,key])=>{const v=document.getElementById(id)?.value||'all';return v==='all'||r[key]===v})&&(status==='all'||(status==='filled'&&num(r['قيمة البند'])!==null)||(status==='missing'&&num(r['قيمة البند'])===null)));
}
function renderFinancialFiltered(all){renderFinancial(financialFiltered(all))}
function renderFinancial(rows){
  const usdAll=rows.filter(r=>currencyKind(r['العملة'])==='USD');const sypAll=rows.filter(r=>currencyKind(r['العملة'])==='SYP');
  renderCurrencyKpis('Usd',usdAll,'$');renderCurrencyKpis('Syp',sypAll,'ل.س');
  renderCategoryCurrency('categoryUsdChart',usdAll);renderCategoryCurrency('categorySypChart',sypAll);
  renderTrendCurrency('trendUsdChart',usdAll);renderTrendCurrency('trendSypChart',sypAll);
  renderUniversityCurrency('universityUsdChart',usdAll);renderUniversityCurrency('universitySypChart',sypAll);
  document.getElementById('eiTable').innerHTML=rows.slice(0,1000).map(r=>`<tr><td>${escapeHtml(r['الجامعة'])}</td><td>${escapeHtml(r['نوع البند'])}</td><td>${escapeHtml(r['تصنيف البند'])}</td><td>${escapeHtml(r['العام الدراسي'])}</td><td>${num(r['قيمة البند'])===null?'<span class="missing">غير معبأة</span>':moneyFmt.format(num(r['قيمة البند']))}</td><td><span class="currency-tag ${currencyKind(r['العملة']).toLowerCase()}">${escapeHtml(r['العملة'])}</span></td></tr>`).join('')||'<tr><td colspan="6" class="empty">لا توجد نتائج مطابقة للفلاتر</td></tr>';
}
function renderCurrencyKpis(suffix,rows,symbol){
  const valid=rows.filter(r=>num(r['قيمة البند'])!==null);const rev=sumValue(valid.filter(isRevenue));const exp=sumValue(valid.filter(isExpense));
  setText('kRevenue'+suffix,moneyFmt.format(rev)+' '+symbol);setText('kExpense'+suffix,moneyFmt.format(exp)+' '+symbol);setText('kNet'+suffix,moneyFmt.format(rev-exp)+' '+symbol);setText('kCoverage'+suffix,Math.round(valid.length/Math.max(rows.length,1)*100)+'%');
}
function renderCategoryCurrency(id,rows){
  const valid=rows.filter(r=>num(r['قيمة البند'])!==null);const cats=uniq(valid,'تصنيف البند');
  makeChart(id,'bar',{labels:cats,datasets:[{label:'إيرادات',data:cats.map(c=>sumValue(valid.filter(r=>r['تصنيف البند']===c&&isRevenue(r)))),backgroundColor:'#256b58',borderRadius:4},{label:'مصروفات',data:cats.map(c=>sumValue(valid.filter(r=>r['تصنيف البند']===c&&isExpense(r)))),backgroundColor:'#9f3c43',borderRadius:4}]},{indexAxis:'y'});
}
function renderTrendCurrency(id,rows){
  const valid=rows.filter(r=>num(r['قيمة البند'])!==null);const years=uniq(valid,'العام الدراسي');
  makeChart(id,'line',{labels:years,datasets:[{label:'الإيرادات',data:years.map(y=>sumValue(valid.filter(r=>r['العام الدراسي']===y&&isRevenue(r)))),borderColor:'#256b58',backgroundColor:'#256b58',tension:.3},{label:'المصروفات',data:years.map(y=>sumValue(valid.filter(r=>r['العام الدراسي']===y&&isExpense(r)))),borderColor:'#9f3c43',backgroundColor:'#9f3c43',tension:.3}]});
}
function renderUniversityCurrency(id,rows){
  const valid=rows.filter(r=>num(r['قيمة البند'])!==null);const unis=uniq(valid,'الجامعة');
  makeChart(id,'bar',{labels:unis,datasets:[{label:'إيرادات',data:unis.map(u=>sumValue(valid.filter(r=>r['الجامعة']===u&&isRevenue(r)))),backgroundColor:'#256b58'},{label:'مصروفات',data:unis.map(u=>sumValue(valid.filter(r=>r['الجامعة']===u&&isExpense(r)))),backgroundColor:'#9f3c43'}]});
}
