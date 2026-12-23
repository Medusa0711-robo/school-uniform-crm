const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let schools = [], visits = [], currentUser = null, db = null, entryMode = 'visit', userRole='salesperson', profiles=[], targets=[];
const authView = $('#authView'), shell = $('.shell'), authForm = $('#authForm'), authMsg = $('#authMsg');

function authNotice(message, error = false) { authMsg.textContent = message; authMsg.style.color = error ? '#a64132' : ''; }
function showAuth() { shell.hidden = true; authView.hidden = false; }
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
  }
  setupPages();
  render();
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
  $('#schoolRows').innerHTML = shown.length ? shown.map(s => `<tr><td><div class="school"><div class="school-mark">${esc(s.name.split(/\s+/).slice(0,2).map(x=>x[0]).join(''))}</div><div><b>${esc(s.name)}</b><small>${esc(s.students||'—')} students (est.)</small></div></div></td><td>${esc(s.district)} · ${esc(s.beat||'Unassigned')}</td><td>${esc(s.contact||'—')}</td><td><span class="tag ${s.status==='Interested'?'active':s.status==='Quote requested'?'hot':s.status==='New lead'?'new':''}">${esc(s.status||'New lead')}</span></td><td>${esc(s.follow||'—')}</td><td><button class="row-action log-row" data-school="${esc(s.id)}" title="Log visit">＋</button></td></tr>`).join('') : '<tr><td colspan="6" class="empty">No schools match. Add a school to start your list.</td></tr>';
  $('#schoolCount').textContent = schools.length;
  $('#oppCount').textContent = schools.filter(s => ['Interested','Quote requested','Decision pending'].includes(s.status)).length;
  const now=new Date(),start=new Date(now);start.setDate(now.getDate()-((now.getDay()+6)%7));start.setHours(0,0,0,0);
  $('#visitCount').textContent = visits.filter(v=>new Date(`${v.visitDate}T00:00:00`)>=start).length;
  $('#visitSchool').innerHTML = schools.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
  $('#activity').innerHTML = visits.slice(0,4).map(v => `<div class="visit"><div class="visit-head"><b>${esc(v.school)}</b><time>${esc(v.visitDate||'')}</time></div><p>${esc(v.notes||v.opportunity||'Visit logged')}${v.contact?' · '+esc(v.contact):''}</p></div>`).join('') || '<p class="empty">No visits logged yet.</p>';
}

const wrap = $('#modalWrap');
function openVisit(schoolId) {
  entryMode='visit'; $('#entryForm').reset(); $('#visitFields').hidden=false; $('#schoolFields').hidden=true;
  $('#visitSchool').required=true; $('#visitDate').required=true; $('#schoolName').required=false; $('#schoolDistrict').required=false;
  $('#modalTitle').textContent='Log a school visit'; $('#modalHelp').textContent='Capture the conversation while it’s fresh.';
  $('#formNotice').textContent='Keep notes practical: what was agreed, who owns the next step, and when it is due.';
  $('#saveEntry').textContent='Save visit'; $('#visitDate').value=new Date().toISOString().slice(0,10);
  render(); if(schoolId) $('#visitSchool').value=schoolId; wrap.classList.add('open');
}
function openSchool() {
  entryMode='school'; $('#entryForm').reset(); $('#visitFields').hidden=true; $('#schoolFields').hidden=false;
  $('#visitSchool').required=false; $('#visitDate').required=false; $('#schoolName').required=true; $('#schoolDistrict').required=true;
  $('#modalTitle').textContent='Add a school'; $('#modalHelp').textContent='Add it to your district list and sales beat.';
  $('#formNotice').textContent='Only you can see and edit the schools you add.';
  $('#saveEntry').textContent='Save school'; wrap.classList.add('open');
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
      const payload={name,district:$('#schoolDistrict').value.trim(),beat:$('#schoolBeat').value.trim()||'Unassigned',students:Number($('#schoolStudents').value)||null,type:$('#schoolType').value.trim(),contact:$('#schoolContact').value.trim(),phone:$('#schoolPhone').value.trim(),email:$('#schoolEmail').value.trim(),supplier:$('#schoolSupplier').value.trim(),renewal:$('#schoolRenewal').value.trim(),notes:$('#schoolNotes').value.trim(),status:'New lead',follow:'—'};
      const {data,error}=await db.from('schools').insert(payload).select().single(); if(error)throw error; schools.unshift(data);
    } else {
      const school=schools.find(s=>s.id===$('#visitSchool').value); if(!school)throw new Error('Choose a school first.');
      const contact=$('#contact').value.trim(), phone=$('#phone').value.trim(), opportunity=$('#opportunity').value, followup=$('#followup').value;
      const status=opportunity.includes('Quote')?'Quote requested':opportunity.includes('Interested')?'Interested':opportunity.includes('Decision')?'Decision pending':school.status;
      const follow=followup?new Date(followup+'T00:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'}):school.follow;
      const {error:schoolError}=await db.from('schools').update({contact:contact||school.contact,phone:phone||school.phone,status,follow}).eq('id',school.id); if(schoolError)throw schoolError;
      Object.assign(school,{contact:contact||school.contact,phone:phone||school.phone,status,follow});
      const payload={school_id:school.id,school:school.name,district:school.district,beat:school.beat,visit_date:$('#visitDate').value,contact,phone,opportunity,students:Number($('#students').value)||null,supplier:$('#supplier').value.trim(),followup:followup||null,notes:$('#notes').value.trim()};
      const {data,error}=await db.from('visits').insert(payload).select().single(); if(error)throw error; visits.unshift({...data,visitDate:data.visit_date});
    }
    render(); wrap.classList.remove('open');
  } catch(error) { alert(prettyError(error)); }
  finally { button.disabled=false; }
};

function exportVisits(data=visits, prefix='School_Visit_Log') {
  const columns=[['Visit date','visitDate'],['School','school'],['District','district'],['Beat / locality','beat'],['Person met','contact'],['Phone / WhatsApp','phone'],['Uniform opportunity','opportunity'],['Estimated students','students'],['Current supplier / renewal','supplier'],['Follow-up date','followup'],['Visit notes','notes']];
  const rows=[columns.map(([title])=>title),...data.map(v=>columns.map(([_,key])=>v[key]??''))];
  const x=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const rowXml=rows.map((row,ri)=>`<Row>${row.map((cell,ci)=>`<Cell><Data ss:Type="${ri>0&&ci===7&&cell!==''&&Number.isFinite(Number(cell))?'Number':'String'}">${x(cell)}</Data></Cell>`).join('')}</Row>`).join('');
  const workbook=`<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="School Visits"><Table>${rowXml}</Table></Worksheet></Workbook>`;
  const url=URL.createObjectURL(new Blob([workbook],{type:'application/vnd.ms-excel;charset=utf-8'})),a=document.createElement('a'); a.href=url; a.download=`${prefix}_${new Date().toISOString().slice(0,10)}.xls`; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('#exportVisits').onclick=exportVisits;

$('#authMode').onclick=()=>{const signup=$('#authSubmit').dataset.mode!=='signup'; $('#authSubmit').dataset.mode=signup?'signup':'login'; $('#authSubmit').textContent=signup?'Create account':'Sign in'; $('#authMode').textContent=signup?'Already have an account? Sign in':'New salesperson? Create an account'; authNotice('');};
authForm.onsubmit=async e=>{
  e.preventDefault(); if(!db){authNotice('Add your Supabase project URL and public key in supabase-config.js first.',true);return;}
  const email=$('#authEmail').value.trim(),password=$('#authPassword').value,signup=$('#authSubmit').dataset.mode==='signup';
  $('#authSubmit').disabled=true; authNotice(signup?'Creating account…':'Signing in…');
  try {
    if(signup){const {data,error}=await db.auth.signUp({email,password}); if(error)throw error; if(!data.session){authNotice('Account created. Check your email to confirm, then sign in.');return;}}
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
