const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let schools = [], visits = [], currentUser = null, db = null, entryMode = 'visit', userRole='salesperson', profiles=[], targets=[], dashboardPeriod='week', managerRefresh=null;
const authView = $('#authView'), shell = $('.shell'), authForm = $('#authForm'), authMsg = $('#authMsg');

function authNotice(message, error = false) { authMsg.textContent = message; authMsg.style.color = error ? '#a64132' : ''; }
function showAuth() { shell.hidden = true; $('#managerView').hidden=true; authView.hidden = false; }
function showApp() { authView.hidden = true; shell.hidden = false; $('#userEmail').textContent = currentUser?.email || ''; }
function prettyError(error) { return error?.message || 'Something went wrong. Please try again.'; }

async function loadData() {
  const {data:profile,error:profileError}=await db.from('profiles').select('role').eq('id',currentUser.id).maybeSingle();
  if(profileError) throw profileError;
  userRole=profile?.role||'salesperson';
  const [schoolResult, visitResult] = await Promise.all([
    db.from('schools').select('*').order('created_at', {ascending:false}),
    db.from('visits').select('*').order('visit_date', {ascending:false}).order('created_at', {ascending:false})
  ]);
  if (schoolResult.error) throw schoolResult.error;
  if (visitResult.error) throw visitResult.error;
  schools = schoolResult.data.map(s => ({...s, follow:s.follow || '—'}));
  visits = visitResult.data.map(v => ({...v, visitDate:v.visit_date, followup:v.followup || '', date:v.visit_date || ''}));
  if(userRole==='manager') {
    const [people,targetResult]=await Promise.all([db.from('profiles').select('id,email,role').order('email'),db.from('visit_targets').select('*').order('period_start',{ascending:false})]);
    if(people.error)throw people.error;if(targetResult.error)throw targetResult.error;profiles=people.data;targets=targetResult.data;
  } else {profiles=[{id:currentUser.id,email:currentUser.email,role:'salesperson'}];targets=[];}
  if(userRole==='manager'){shell.hidden=true;$('#managerView').hidden=false;renderManagerDashboard();if(managerRefresh)clearInterval(managerRefresh);managerRefresh=setInterval(()=>loadData().catch(error=>console.warn('Dashboard refresh failed',error)),30000);return;}
  if(managerRefresh){clearInterval(managerRefresh);managerRefresh=null;}
  $('#managerView').hidden=true;setupPages();render();
}

const weekStart=d=>{const x=new Date(d);x.setHours(0,0,0,0);x.setDate(x.getDate()-((x.getDay()+6)%7));return x};
const dateKey=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const isInPeriod=(date,period)=>{const d=new Date(`${date}T00:00:00`),now=new Date();return period==='week'?d>=weekStart(now):d.getMonth()===now.getMonth()&&d.getFullYear()===now.getFullYear()};
function renderManagerDashboard(){
  const root=$('#managerView');root.hidden=false;
  const touched=new Set(visits.map(v=>v.school_id).filter(Boolean));
  const reached=schools.filter(s=>touched.has(s.id)||visits.some(v=>!v.school_id&&v.school===s.name)).length;
  const hot=schools.filter(s=>['Interested','Quote requested','Decision pending'].includes(s.status)).length;
  const periodVisits=visits.filter(v=>isInPeriod(v.visit_date||v.visitDate,dashboardPeriod));
  const label=dashboardPeriod==='week'?'This week':'This month';
  const periodAccounts=new Set(periodVisits.map(v=>v.school_id).filter(Boolean));
  const periodNewAccounts=schools.filter(s=>s.created_at&&isInPeriod(s.created_at.slice(0,10),dashboardPeriod)).length;
  const types=['School','Corporate','Retailer','Dealer','Distributor','Other'];
  const maxMix=Math.max(1,...types.map(t=>schools.filter(s=>(s.client_type||'School')===t).length));
  const periodStart=dashboardPeriod==='week'?dateKey(weekStart(new Date())):dateKey(new Date(new Date().getFullYear(),new Date().getMonth(),1));
  const sales=profiles.filter(p=>p.role==='salesperson').map(p=>({p,count:periodVisits.filter(v=>v.user_id===p.id).length,goal:targets.find(t=>t.salesperson_id===p.id&&t.period_type===(dashboardPeriod==='week'?'weekly':'monthly')&&t.period_start===periodStart)?.visit_target||0})).sort((a,b)=>b.count-a.count);
  const maxSales=Math.max(1,...sales.map(x=>x.count));
  const recent=visits.slice(0,6);
  root.innerHTML=`<div class="mgr"><header class="mgr-top"><div class="mgr-brand"><div class="logo">F</div><div>Fieldnotes <small style="display:block">Management dashboard</small></div></div><div class="mgr-top-right"><small>${esc(currentUser.email||'Manager')}</small><button class="mgr-action" id="mgrRefresh">↻ Refresh</button><button class="mgr-action" id="mgrSignOut">Sign out</button></div></header><main class="mgr-wrap"><div class="mgr-heading"><div><h1>Team pulse</h1><p>Account coverage, opportunity and field activity at a glance</p></div><div class="period-toggle"><button data-period="week" class="${dashboardPeriod==='week'?'active':''}">Weekly</button><button data-period="month" class="${dashboardPeriod==='month'?'active':''}">Monthly</button></div></div><section class="mgr-kpis"><article class="mgr-kpi"><div class="label">Customer accounts <span>◉</span></div><div class="big">${schools.length}</div><small>All categories · lifetime database</small></article><article class="mgr-kpi"><div class="label">Reached at least once <span>↗</span></div><div class="big">${reached}</div><small>${schools.length?Math.round(reached/schools.length*100):0}% database coverage</small></article><article class="mgr-kpi"><div class="label">Hot opportunities <span>✦</span></div><div class="big">${hot}</div><small>Interested, quote or decision pending</small></article><article class="mgr-kpi"><div class="label">Reached · ${label.toLowerCase()} <span>◷</span></div><div class="big">${periodAccounts.size||periodVisits.length}</div><small>${periodVisits.length} visits · ${periodNewAccounts} new accounts</small></article></section><section class="mgr-grid"><article class="mgr-card"><h2>Coverage funnel</h2><p class="sub">How the customer database is moving through outreach</p><div class="funnel">${[['In database',schools.length,''],['Reached',reached,'reached'],['Hot opportunity',hot,'hot']].map(([name,n,cls])=>`<div class="funnel-row"><span>${name}</span><div class="funnel-track"><div class="funnel-fill ${cls}" style="width:${schools.length?Math.max(3,n/schools.length*100):0}%"></div></div><b>${n}</b></div>`).join('')}</div></article><article class="mgr-card"><h2>Customer mix</h2><p class="sub">Accounts by customer type</p><div class="mix">${types.map(t=>{const n=schools.filter(s=>(s.client_type||'School')===t).length;return `<div class="mix-row"><span>${t}</span><div class="mix-track"><div class="mix-fill" style="width:${n/maxMix*100}%"></div></div><b>${n}</b></div>`}).join('')}</div></article></section><section class="mgr-lower"><article class="mgr-card"><h2>Sales activity · ${label}</h2><p class="sub">Visits against each salesperson’s target</p>${sales.length?sales.slice(0,7).map(({p,count,goal})=>`<div class="team-line"><span>${esc(p.email||'Salesperson')}</span><div class="team-bar"><i style="width:${goal?Math.min(100,count/goal*100):count/maxSales*100}%"></i></div><b>${count}${goal?` / ${goal}`:''}</b></div>`).join(''):'<p class="mgr-empty">Salespeople appear here after accounts are created.</p>'}</article><article class="mgr-card"><h2>Latest field updates</h2><p class="sub">Most recent visits from across the team</p>${recent.length?recent.map(v=>`<div class="recent-row"><span><b>${esc(v.school)}</b><br><small>${esc(v.opportunity||'Visit logged')}</small></span><span>${esc(v.visit_date||v.visitDate||'')}<br><small>${esc(profiles.find(p=>p.id===v.user_id)?.email||'')}</small></span></div>`).join(''):'<p class="mgr-empty">No visits have been logged yet.</p>'}</article></section><div class="mgr-section-title"><h2>Team setup</h2><button class="mgr-refresh" id="mgrExport">↓ Export all visits</button></div><section class="mgr-card"><h2>Assign customer accounts</h2><p class="sub">Each salesperson only sees accounts assigned to them.</p><div class="mgr-table-wrap"><table class="mgr-table"><thead><tr><th>ACCOUNT</th><th>TYPE</th><th>AREA</th><th>OWNER</th></tr></thead><tbody>${schools.length?schools.map(s=>`<tr><td>${esc(s.name)}</td><td>${esc(s.client_type||'School')}</td><td>${esc(s.district||'—')}</td><td><select class="mgr-assign" data-id="${esc(s.id)}"><option value="">Unassigned</option>${profiles.filter(p=>p.role==='salesperson').map(p=>`<option value="${esc(p.id)}" ${s.user_id===p.id?'selected':''}>${esc(p.email||p.id)}</option>`).join('')}</select></td></tr>`).join(''):'<tr><td colspan="4">No accounts in the database yet.</td></tr>'}</tbody></table></div></section><section class="mgr-card" style="margin-top:14px"><h2>Visit targets</h2><p class="sub">Set a weekly or monthly visit goal for each salesperson.</p><form id="mgrTargetForm" class="mgr-form"><select id="mgrTargetPerson" required>${profiles.filter(p=>p.role==='salesperson').map(p=>`<option value="${esc(p.id)}">${esc(p.email||p.id)}</option>`).join('')}</select><select id="mgrTargetType"><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select><input id="mgrTargetStart" type="date" required><input id="mgrTargetValue" type="number" min="0" placeholder="Visit goal" required><button class="btn primary">Save target</button></form><div class="mgr-list">${targets.map(t=>`<div class="mgr-item"><span>${esc(profiles.find(p=>p.id===t.salesperson_id)?.email||'Salesperson')} · ${esc(t.period_type)} · from ${esc(t.period_start)}</span><b>${esc(t.visit_target)} visits</b></div>`).join('')||'<p class="mgr-empty">No targets set yet.</p>'}</div></section><p class="foot">Dashboard refreshes every 30 seconds while open. Data access is enforced by Supabase.</p></main></div>`;
  $('#mgrTargetStart').value=dateKey(new Date());
  root.querySelectorAll('[data-period]').forEach(b=>b.onclick=()=>{dashboardPeriod=b.dataset.period;renderManagerDashboard()});
  $('#mgrRefresh').onclick=()=>loadData().catch(e=>alert(prettyError(e)));
  $('#mgrSignOut').onclick=()=>db.auth.signOut();
  $('#mgrExport').onclick=()=>exportVisits(visits,'Team_Visit_Export');
  root.querySelectorAll('.mgr-assign').forEach(s=>s.onchange=async()=>{if(!s.value){alert('Choose a salesperson to take ownership of this account.');return}const {error}=await db.from('schools').update({user_id:s.value}).eq('id',s.dataset.id);if(error)alert(prettyError(error));else await loadData()});
  $('#mgrTargetForm').onsubmit=async e=>{e.preventDefault();const periodType=$('#mgrTargetType').value, picked=new Date(`${$('#mgrTargetStart').value}T00:00:00`),periodStart=periodType==='weekly'?weekStart(picked):new Date(picked.getFullYear(),picked.getMonth(),1),payload={salesperson_id:$('#mgrTargetPerson').value,period_type:periodType,period_start:dateKey(periodStart),visit_target:Number($('#mgrTargetValue').value)};const {error}=await db.from('visit_targets').upsert(payload,{onConflict:'salesperson_id,period_type,period_start'});if(error)alert(prettyError(error));else await loadData()};
}

function setupPages(){
  const nav=[...document.querySelectorAll('.nav')];
  nav.forEach(a=>a.onclick=e=>{e.preventDefault();setPage(a.dataset.page||a.textContent.trim().toLowerCase().replaceAll(' ','-'))});
  if(userRole==='manager'&&!$('#managerNav')){
    const a=document.createElement('a');a.className='nav';a.id='managerNav';a.dataset.page='team';a.href='#team';a.innerHTML='<span class="ico">◎</span><span>Team management</span>';document.querySelector('.sidebar .nav-label').after(a);a.onclick=e=>{e.preventDefault();setPage('team')};
    const section=document.createElement('section');section.className='panel manager-panel';section.id='teamPage';section.hidden=true;section.innerHTML='<div class="panel-head"><div><h2>Team management</h2><p>Assign schools and set visit goals. Only manager accounts can see this page.</p></div><button class="btn" id="exportTeam">↓ Export team data</button></div><div class="panel-head"><div><b>School ownership</b><p>Choose the salesperson responsible for each school.</p></div></div><div class="table-wrap"><table><thead><tr><th>SCHOOL</th><th>DISTRICT</th><th>ASSIGNED SALESPERSON</th></tr></thead><tbody id="teamSchools"></tbody></table></div><div class="panel-head"><div><b>Visit targets</b><p>Set weekly or monthly targets for each salesperson.</p></div></div><form id="targetForm" class="manager-form"><select id="targetPerson" required></select><select id="targetType"><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select><input id="targetStart" type="date" required><input id="targetCount" type="number" min="0" placeholder="Visits target" required><button class="btn primary">Save target</button></form><div id="targetRows" class="manager-list"></div></section>';
    document.querySelector('.main').append(section);
    $('#targetStart').value=new Date().toISOString().slice(0,10);
    $('#targetPerson').innerHTML=profiles.filter(p=>p.role==='salesperson').map(p=>`<option value="${esc(p.id)}">${esc(p.email||p.id)}</option>`).join('');
    $('#targetForm').onsubmit=async e=>{e.preventDefault();const payload={salesperson_id:$('#targetPerson').value,period_type:$('#targetType').value,period_start:$('#targetStart').value,visit_target:Number($('#targetCount').value)};const {error}=await db.from('visit_targets').upsert(payload,{onConflict:'salesperson_id,period_type,period_start'});if(error)alert(prettyError(error));else await loadData()};
    $('#teamSchools').onchange=async e=>{if(e.target.matches('.assign-select')){const {error}=await db.from('schools').update({user_id:e.target.value||currentUser.id}).eq('id',e.target.dataset.id);if(error){alert(prettyError(error));await loadData()}else await loadData()}};
    $('#exportTeam').onclick=()=>exportVisits(visits,'Team_Visit_Export');
  }
  const ids=['overview','schools','beats','visits'];
  if($('#teamSchools')){
    $('#teamSchools').innerHTML=schools.map(s=>`<tr><td>${esc(s.name)}</td><td>${esc(s.district)}</td><td><select class="assign-select" data-id="${esc(s.id)}"><option value="">Unassigned</option>${profiles.map(p=>`<option value="${esc(p.id)}" ${s.user_id===p.id?'selected':''}>${esc(p.email||p.id)}</option>`).join('')}</select></td></tr>`).join('');
    $('#targetRows').innerHTML=targets.map(t=>`<div class="manager-row"><span>${esc(profiles.find(p=>p.id===t.salesperson_id)?.email||'Salesperson')} · ${esc(t.period_type)} from ${esc(t.period_start)}</span><b>${esc(t.visit_target)} visits</b></div>`).join('');
  }
}
function setPage(page){
  document.querySelectorAll('.nav').forEach(a=>a.classList.toggle('active',(a.dataset.page||'overview')===page));
  const school=$('#schools'), beats=$('#beats'), visitsPanel=$('#visits'), stats=$('.stats'), manager=$('#teamPage'), content=$('.content');
  if(manager)manager.hidden=page!=='team'; content.hidden=page==='team';
  stats.hidden=!['overview'].includes(page);
  school.hidden=!['overview','schools'].includes(page);beats.hidden=!['overview','beats'].includes(page);visitsPanel.hidden=!['overview','visits'].includes(page);
  if(page==='overview'){school.hidden=false;beats.hidden=false;visitsPanel.hidden=false}
  const headings={overview:'School sales',schools:'Schools',beats:'Beats',visits:'Visit activity',team:'Team management'};$('.top h1').textContent=headings[page]||'School sales';
}

function render() {
  const q = $('#search').value.toLowerCase(), d = $('#district').value;
  const shown = schools.filter(s => (!q || `${s.name} ${s.district} ${s.beat}`.toLowerCase().includes(q)) && (!d || s.district === d));
  $('#schoolRows').innerHTML = shown.length ? shown.map(s => `<tr><td><div class="school"><div class="school-mark">${esc(s.name.split(/\s+/).slice(0,2).map(x=>x[0]).join(''))}</div><div><b>${esc(s.name)}</b><small>${esc(s.client_type||'School')}${s.students?' · '+esc(s.students)+' students (est.)':''}</small></div></div></td><td>${esc(s.district)} · ${esc(s.beat||'Unassigned')}</td><td>${esc(s.contact||'—')}</td><td><span class="tag ${s.status==='Interested'?'active':s.status==='Quote requested'?'hot':s.status==='New lead'?'new':''}">${esc(s.status||'New lead')}</span></td><td>${esc(s.follow||'—')}</td><td><button class="row-action log-row" data-school="${esc(s.id)}" title="Log visit">＋</button></td></tr>`).join('') : '<tr><td colspan="6" class="empty">No customers match. Add a customer account to start your list.</td></tr>';
  $('#schoolCount').textContent = schools.length;
  $('#oppCount').textContent = schools.filter(s => ['Interested','Quote requested','Decision pending'].includes(s.status)).length;
  const now=new Date(),start=new Date(now);start.setDate(now.getDate()-((now.getDay()+6)%7));start.setHours(0,0,0,0);
  $('#visitCount').textContent = visits.filter(v=>new Date(`${v.visitDate}T00:00:00`)>=start).length;
  const reachedIds=new Set(visits.map(v=>v.school_id).filter(Boolean));
  const reachedCount=schools.filter(s=>reachedIds.has(s.id)||visits.some(v=>!v.school_id&&v.school===s.name)).length;
  if($('#reachedCount'))$('#reachedCount').textContent=reachedCount;
  if($('#reachedNote'))$('#reachedNote').textContent=`${schools.length?Math.round(reachedCount/schools.length*100):0}% of your accounts`;
  $('#visitSchool').innerHTML = schools.map(s => `<option value="${esc(s.id)}">${esc(s.client_type||'School')} · ${esc(s.name)}</option>`).join('');
  $('#activity').innerHTML = visits.slice(0,4).map(v => `<div class="visit"><div class="visit-head"><b>${esc(v.school)}</b><time>${esc(v.visitDate||'')}</time></div><p>${esc(v.notes||v.opportunity||'Visit logged')}${v.contact?' · '+esc(v.contact):''}</p></div>`).join('') || '<p class="empty">No visits logged yet.</p>';
}

const wrap = $('#modalWrap');
function openVisit(schoolId) {
  entryMode='visit'; $('#entryForm').reset(); $('#visitFields').hidden=false; $('#schoolFields').hidden=true;
  $('#visitSchool').required=true; $('#visitDate').required=true; $('#schoolName').required=false; $('#schoolDistrict').required=false;
  $('#modalTitle').textContent='Log outreach activity'; $('#modalHelp').textContent='Record a visit, call, WhatsApp or email while it’s fresh.';
  $('#formNotice').textContent='Keep notes practical: what was agreed, who owns the next step, and when it is due.';
  $('#saveEntry').textContent='Save activity'; $('#visitDate').value=dateKey(new Date());
  render(); if(schoolId) $('#visitSchool').value=schoolId; wrap.classList.add('open');
}
function openSchool() {
  entryMode='school'; $('#entryForm').reset(); $('#visitFields').hidden=true; $('#schoolFields').hidden=false;
  $('#visitSchool').required=false; $('#visitDate').required=false; $('#schoolName').required=true; $('#schoolDistrict').required=true;
  $('#modalTitle').textContent='Add a customer account'; $('#modalHelp').textContent='Add a school, corporate client, retailer or channel partner.';
  $('#formNotice').textContent='This account will appear in your private customer list.';
  $('#saveEntry').textContent='Save account'; wrap.classList.add('open');
}

$('#logVisit').onclick=()=>openVisit(); $('#addSchool').onclick=openSchool;
$('#closeModal').onclick=$('#cancel').onclick=()=>wrap.classList.remove('open');
wrap.onclick=e=>{if(e.target===wrap)wrap.classList.remove('open')};
$('#schoolRows').onclick=e=>{const b=e.target.closest('.log-row'); if(b)openVisit(b.dataset.school)};
$('#search').oninput=render; $('#district').onchange=render;

$('#entryForm').onsubmit = async e => {
  e.preventDefault(); const button=$('#saveEntry'); button.disabled=true;
  try {
    if(entryMode==='school') {
      const name=$('#schoolName').value.trim();
      if(schools.some(s=>s.name.toLowerCase()===name.toLowerCase())) { alert('This school is already on your list.'); return; }
      const payload={name,client_type:$('#schoolClientType').value,district:$('#schoolDistrict').value.trim(),beat:$('#schoolBeat').value.trim()||'Unassigned',students:Number($('#schoolStudents').value)||null,type:$('#schoolType').value.trim(),contact:$('#schoolContact').value.trim(),phone:$('#schoolPhone').value.trim(),email:$('#schoolEmail').value.trim(),supplier:$('#schoolSupplier').value.trim(),renewal:$('#schoolRenewal').value.trim(),notes:$('#schoolNotes').value.trim(),status:'New lead',follow:'—'};
      const {data,error}=await db.from('schools').insert(payload).select().single(); if(error)throw error; schools.unshift(data);
    } else {
      const school=schools.find(s=>s.id===$('#visitSchool').value); if(!school)throw new Error('Choose a school first.');
      const contact=$('#contact').value.trim(), phone=$('#phone').value.trim(), opportunity=$('#opportunity').value, followup=$('#followup').value;
      const status=opportunity.includes('Quote')?'Quote requested':opportunity.includes('Interested')?'Interested':opportunity.includes('Decision')?'Decision pending':school.status;
      const follow=followup?new Date(followup+'T00:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'}):school.follow;
      const {error:schoolError}=await db.from('schools').update({contact:contact||school.contact,phone:phone||school.phone,status,follow}).eq('id',school.id); if(schoolError)throw schoolError;
      Object.assign(school,{contact:contact||school.contact,phone:phone||school.phone,status,follow});
      const payload={school_id:school.id,school:school.name,client_type:school.client_type||'School',district:school.district,beat:school.beat,visit_date:$('#visitDate').value,contact_mode:$('#contactMode').value,contact,phone,opportunity,students:Number($('#students').value)||null,supplier:$('#supplier').value.trim(),followup:followup||null,notes:$('#notes').value.trim()};
      const {data,error}=await db.from('visits').insert(payload).select().single(); if(error)throw error; visits.unshift({...data,visitDate:data.visit_date});
    }
    render(); wrap.classList.remove('open');
  } catch(error) { alert(prettyError(error)); }
  finally { button.disabled=false; }
};

function exportVisits(data=visits, prefix='School_Visit_Log') {
  const columns=[['Activity date','visitDate'],['Customer type','client_type'],['Account','school'],['District / area','district'],['Beat / locality','beat'],['Contact mode','contact_mode'],['Person met','contact'],['Phone / WhatsApp','phone'],['Salesperson','user_id'],['Sales opportunity','opportunity'],['Estimated students','students'],['Current supplier / renewal','supplier'],['Follow-up date','followup'],['Activity notes','notes']];
  const rows=[columns.map(([title])=>title),...data.map(v=>columns.map(([_,key])=>key==='user_id'?(profiles.find(p=>p.id===v.user_id)?.email||''):v[key]??''))];
  const x=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const rowXml=rows.map((row,ri)=>`<Row>${row.map((cell,ci)=>`<Cell><Data ss:Type="${ri>0&&columns[ci][1]==='students'&&cell!==''&&Number.isFinite(Number(cell))?'Number':'String'}">${x(cell)}</Data></Cell>`).join('')}</Row>`).join('');
  const workbook=`<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Customer Activity"><Table>${rowXml}</Table></Worksheet></Workbook>`;
  const url=URL.createObjectURL(new Blob([workbook],{type:'application/vnd.ms-excel;charset=utf-8'})),a=document.createElement('a'); a.href=url; a.download=`${prefix}_${new Date().toISOString().slice(0,10)}.xls`; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('#exportVisits').onclick=exportVisits;

$('#authMode').onclick=()=>{const signup=$('#authSubmit').dataset.mode!=='signup'; $('#authSubmit').dataset.mode=signup?'signup':'login'; $('#authSubmit').textContent=signup?'Create account':'Sign in'; $('#authMode').textContent=signup?'Already have an account? Sign in':'New salesperson? Create an account'; authNotice('');};
authForm.onsubmit=async e=>{
  e.preventDefault(); if(!db){authNotice('Add your Supabase project URL and public key in supabase-config.js first.',true);return;}
  const email=$('#authEmail').value.trim(),password=$('#authPassword').value,signup=$('#authSubmit').dataset.mode==='signup';
  $('#authSubmit').disabled=true; authNotice(signup?'Creating account…':'Signing in…');
  try {
    if(signup){const {data,error}=await db.auth.signUp({email,password,options:{emailRedirectTo:window.location.origin+window.location.pathname}}); if(error)throw error; if(!data.session){authNotice('Account created. Check your email to confirm, then sign in.');return;}}
    else {const {error}=await db.auth.signInWithPassword({email,password}); if(error)throw error;}
  } catch(error){authNotice(prettyError(error),true)} finally{$('#authSubmit').disabled=false;}
};
$('#signOut').onclick=async()=>{await db.auth.signOut();};

async function start() {
  showAuth();
  const url=window.FIELDNOTES_SUPABASE_URL,key=window.FIELDNOTES_SUPABASE_ANON_KEY;
  if(!url||!key||url.includes('PASTE_')||key.includes('PASTE_')) { authNotice('Connect a Supabase project to enable sign-in.'); return; }
  try {
    db=window.supabase.createClient(url,key);
    const {data:{session}}=await db.auth.getSession();
    if(session){currentUser=session.user;showApp();await loadData();}
    db.auth.onAuthStateChange(async(_event,session)=>{
      currentUser=session?.user||null;
      if(currentUser){showApp();try{await loadData()}catch(error){showAuth();authNotice(prettyError(error),true)}} else {schools=[];visits=[];showAuth();}
    });
  } catch(error){authNotice(prettyError(error),true)}
}
start();
