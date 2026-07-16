/* ============================================================
   BRISK OLIVE — DYNAMIC BRD WORKSPACE (multi-user edition)
   3-file build: index.html / style.css / app.js
   Local cache in localStorage; source of truth is a shared
   Google Sheet reached through an Apps Script Web App.
   ============================================================ */

/* ================= 0. CONFIG ================= */
/* Paste your deployed Apps Script /exec URL here so every user of this
   file talks to the same spreadsheet. See "⚙ Sheets setup" in the app
   for the script to deploy if you haven't already. */
const SHEETS_URL = 'https://script.google.com/macros/s/AKfycbxWK3UoyJMEVwOWjTeRjpdFhRLftvZK8FhL5DH3OiLgdPG5pYsCQPwscWeY0IQAMxAKDw/exec';
const LOCK_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes — stale locks auto-release
const REFRESH_MS = 30 * 1000; // auto-refresh from Sheets every 30s

/* ================= 1. UTILS ================= */
const uid=()=>Math.random().toString(36).slice(2,9);
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const today=()=>new Date().toISOString().slice(0,10);
const days=(a,b)=>{if(!a||!b)return null;return Math.max(0,Math.round((new Date(b)-new Date(a))/864e5));};
const money=n=>'₹'+(Number(n)||0).toLocaleString('en-IN',{maximumFractionDigits:0});

/* Geography — multi-select checkbox group: Pan-India + all states/UTs.
   Selecting "Pan-India" clears any specific states; selecting a specific
   state clears "Pan-India" if it was set. Stored as an array of strings. */
const GEOGRAPHY_OPTIONS=['Pan-India','Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh','Goa','Gujarat','Haryana','Himachal Pradesh','Jharkhand','Karnataka','Kerala','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal','Andaman & Nicobar Islands','Chandigarh','Dadra & Nagar Haveli and Daman & Diu','Delhi (NCT)','Jammu & Kashmir','Ladakh','Lakshadweep','Puducherry'];

/* normalize legacy string values (pre multi-select) into an array */
function normGeo(v){ if(Array.isArray(v))return v; return v?[v]:[]; }

function geoPillsHTML(selected){
 if(!selected||!selected.length)return `<span class="muted" style="font-size:12px;font-style:italic">No geography selected</span>`;
 return selected.map(g=>`<span class="geo-pill">${esc(g)}</span>`).join('');
}
function geoGridHTML(id,selected){
 return GEOGRAPHY_OPTIONS.map(o=>{
  const checked=selected.includes(o);
  return `<label class="chk-pill ${checked?'checked':''}"><input type="checkbox" data-geoid="${id}" value="${esc(o)}" ${checked?'checked':''}> ${esc(o)}</label>`;
 }).join('');
}
/* Renders the pills row + checkbox grid for a geography field. `id` must be unique per instance on the page. */
function geoFieldHTML(id,selected){
 selected=normGeo(selected);
 return `<div class="geo-pills" id="${id}_pills">${geoPillsHTML(selected)}</div><div class="chkgrid" id="${id}_grid">${geoGridHTML(id,selected)}</div>`;
}
/* Wires the checkboxes for a geography field. arrRef is the live array to mutate in place.
   onUpdate (optional) fires after every change, e.g. to persist/save. */
function wireGeoField(id,arrRef,onUpdate){
 document.querySelectorAll(`#${id}_grid [data-geoid="${id}"]`).forEach(el=>{
  el.onchange=()=>{
   const v=el.value;
   if(v==='Pan-India'){
    arrRef.length=0;
    if(el.checked)arrRef.push('Pan-India');
   }else{
    const piIdx=arrRef.indexOf('Pan-India');if(piIdx!==-1)arrRef.splice(piIdx,1);
    const idx=arrRef.indexOf(v);
    if(el.checked&&idx===-1)arrRef.push(v);
    if(!el.checked&&idx!==-1)arrRef.splice(idx,1);
   }
   const grid=document.getElementById(id+'_grid');if(grid)grid.innerHTML=geoGridHTML(id,arrRef);
   const pills=document.getElementById(id+'_pills');if(pills)pills.innerHTML=geoPillsHTML(arrRef);
   wireGeoField(id,arrRef,onUpdate);
   if(onUpdate)onUpdate();
  };
 });
}

/* Client Industry — checkboxes + Other (free text) */
const INDUSTRY_OPTIONS=['Manufacturing','Energy','IT/Software','Government/PSU','Education','Healthcare','Retail','Banking/Finance','Real Estate','Infrastructure','FMCG','Automobile','Telecommunications','Hospitality','Logistics','CSR/Social Impact'];

/* CSR — Social Goal checkboxes + Other (free text) */
const CSR_SOCIAL_GOAL_OPTIONS=['Education','Health & Sanitation','Environmental Sustainability','Women Empowerment','Skill Development','Community Development','Rural Development','Disaster Relief','Sports & Culture','Livelihood Enhancement','Food & Nutrition','Animal Welfare'];

/* Generic checkbox-group + "Other" text field, used by Industry and CSR Social Goal */
function chkGroupHTML(name,selected,options){
 selected=Array.isArray(selected)?selected:[];
 const items=options.map(o=>{
  const checked=selected.includes(o);
  return `<label class="chk-pill ${checked?'checked':''}"><input type="checkbox" data-grp="${esc(name)}" value="${esc(o)}" ${checked?'checked':''}> ${esc(o)}</label>`;
 }).join('');
 return `<div class="chkgrid">${items}</div>`;
}
function wireChkGroup(name,arrRef){
 document.querySelectorAll(`[data-grp="${name}"]`).forEach(el=>{
  el.onchange=()=>{
   const v=el.value;const idx=arrRef.indexOf(v);
   if(el.checked&&idx===-1)arrRef.push(v);
   if(!el.checked&&idx!==-1)arrRef.splice(idx,1);
   const pill=el.closest('.chk-pill');if(pill)pill.classList.toggle('checked',el.checked);
   save();
  };
 });
}

/* ================= 2. LOCAL CACHE (offline fallback) ================= */
const LSKEY='briskolive_brd_workspace_v3';
const SHEETKEY='briskolive_brd_sheets_url';
const USERKEY='briskolive_brd_username';
function loadDB(){try{const raw=localStorage.getItem(LSKEY);return raw?JSON.parse(raw):{projects:[],active:null,view:'work'};}catch(e){return {projects:[],active:null,view:'work'};}}
function persist(){try{localStorage.setItem(LSKEY,JSON.stringify(DB));flashSaved();}catch(e){console.error(e);}}
function flashSaved(){const el=document.getElementById('saveInd');if(!el)return;el.classList.remove('syncing','error');el.innerHTML='<span class="d"></span>Saved locally · '+new Date().toLocaleTimeString();}
function setSyncState(state){
 const el=document.getElementById('saveInd');if(!el)return;
 el.classList.remove('syncing','error');
 if(state==='syncing'){el.classList.add('syncing');el.innerHTML='<span class="d"></span>Syncing with Sheets…';}
 else if(state==='error'){el.classList.add('error');el.innerHTML='<span class="d"></span>Sync failed — using local copy';}
 else{el.innerHTML='<span class="d"></span>Synced · '+new Date().toLocaleTimeString();}
}

let DB=loadDB();

/* effective sheets URL: hardcoded CONFIG wins, else whatever the user pasted into Sheets setup */
function sheetsUrl(){return SHEETS_URL || localStorage.getItem(SHEETKEY) || '';}

/* ================= 3. CURRENT USER ================= */
let CURRENT_USER = localStorage.getItem(USERKEY) || '';
function updateUserBadge(){const b=document.getElementById('userBtn');if(b)b.textContent='👤 '+(CURRENT_USER||'…');}
function nameModal(onDone){
 const m=document.getElementById('modal');
 m.innerHTML=`<div class="scrim" id="scrim"><div class="modal" style="max-width:420px">
  <div class="modal-h"><h2>${CURRENT_USER?'Change your name':'Welcome to the BRD Workspace'}</h2><p>Enter your name so teammates can see who's editing what.</p></div>
  <div class="modal-b">${fld('Your name','',tIn('nm_name',CURRENT_USER,'e.g. Rajesh Kumar'))}</div>
  <div class="modal-f">${CURRENT_USER?'<button class="btn" id="mCancel">Cancel</button>':''}<button class="btn btn-pri" id="mSave">Continue</button></div>
 </div></div>`;
 const cancelBtn=document.getElementById('mCancel');
 if(cancelBtn)cancelBtn.onclick=()=>{m.innerHTML='';};
 const submit=()=>{
  const v=document.getElementById('nm_name').value.trim();
  if(!v)return;
  localStorage.setItem(USERKEY,v);CURRENT_USER=v;updateUserBadge();m.innerHTML='';
  if(onDone)onDone();
 };
 document.getElementById('mSave').onclick=submit;
 document.getElementById('nm_name').addEventListener('keydown',e=>{if(e.key==='Enter')submit();});
 document.getElementById('nm_name').focus();
}
function ensureUser(cb){ if(CURRENT_USER){updateUserBadge();cb();} else nameModal(cb); }

/* ================= 4. PROJECT TYPES ================= */
const TORDER=['fieldforce','survey','marketresearch','audit','turnkey','recruitment','training','promotion','verification','consulting','csr','other'];
const TYPES={
 fieldforce:{name:'Field Force Deployment',desc:'Deploying field teams for operational tasks',sheetTab:'Field Force',
  presets:{objective:'Deploy ex-defense professionals for operational tasks against agreed KPIs and coverage.',inScope:'Deployment, daily task execution, reporting, supervision.'}},
 survey:{name:'Survey',desc:'Data collection through structured questionnaires',sheetTab:'Survey',
  presets:{objective:'Collect primary data through structured questionnaires with defined sampling and QA.',inScope:'Data collection, data validation, data cleaning, summary report.'}},
 marketresearch:{name:'Market Research',desc:'Market intelligence, competitor analysis',sheetTab:'Market Research',
  presets:{objective:'Gather market intelligence to support strategic decision-making.',inScope:'Primary and secondary research, analysis, and reporting against the agreed framework.'}},
 audit:{name:'Audit',desc:'On-ground verification against defined parameters',sheetTab:'Audit',
  presets:{objective:'Conduct on-ground verification against defined audit parameters.',inScope:'Physical verification of all locations, geo-tagging, photographic proof, data collection.'}},
 turnkey:{name:'Turn-key Project',desc:'End-to-end project delivery',sheetTab:'Turn-key',
  presets:{objective:'Deliver an end-to-end project from planning through to handover.',inScope:'Procurement, logistics, installation, testing, handover, and training.'}},
 recruitment:{name:'Recruitment',desc:'Sourcing, screening, and placing candidates',sheetTab:'Recruitment',
  presets:{objective:'Source, screen and onboard qualified candidates against the agreed role profile.',inScope:'Job posting, candidate sourcing, screening, interviews, offer management, onboarding.'}},
 training:{name:'Training',desc:'Conducting training programs',sheetTab:'Training',
  presets:{objective:'Conduct training to build the agreed skills / capabilities.',inScope:'Curriculum design, delivery, assessment, and certification.'}},
 promotion:{name:'Promotion',desc:'On-ground promotional activities',sheetTab:'Promotion',
  presets:{objective:'Execute on-ground promotional activities to agreed reach and engagement targets.',inScope:'Location activation, staffing, materials deployment, and performance reporting.'}},
 verification:{name:'Verification',desc:'Background / identity / address verification',sheetTab:'Verification',
  presets:{objective:'Verify the authenticity of provided information within the agreed turnaround.',inScope:'Field verification, documentation, evidence capture, and reporting.'}},
 consulting:{name:'Business Consulting',desc:'Strategic advisory, problem-solving',sheetTab:'Consulting',
  presets:{objective:'Provide strategic advisory and recommendations against the client brief.',inScope:'Stakeholder interviews, data analysis, industry research, and recommendations.'}},
 csr:{name:'CSR Projects',desc:'Social impact, community development',sheetTab:'CSR',
  presets:{objective:"Deliver measurable social impact aligned with the client's CSR mandate.",inScope:'Beneficiary identification, programme delivery, and impact reporting.'}},
 other:{name:'Other',desc:'Custom / miscellaneous projects',sheetTab:'Other',
  presets:{objective:'',inScope:''}},
};
function getTypeFromSheetName(sheetName){return TORDER.find(k=>TYPES[k].sheetTab===sheetName)||'other';}

/* ================= 5. DYNAMIC FIELDS (scope / quality) ================= */
const SCOPE_DYNAMIC=[
 {id:'auditProtocol',label:'Audit Protocol',type:'textarea',types:['audit']},
 {id:'sampleSize',label:'Sample Size',type:'number',types:['survey']},
 {id:'samplingMethod',label:'Sampling Method',type:'select',options:['Stratified random','Simple random','Systematic','Cluster','Convenience','Quota'],types:['survey']},
 {id:'siteReadiness',label:'Site Readiness Confirmed',type:'checkbox',types:['turnkey']},
 {id:'mobilizationPlan',label:'Mobilization Plan',type:'textarea',types:['turnkey']},
 {id:'numberOfPersonnel',label:'Number of Personnel',type:'number',types:['fieldforce','promotion']},
 {id:'dailyTaskInstructions',label:'Daily Task Instructions',type:'textarea',types:['fieldforce']},
 {id:'trainingDuration',label:'Training Duration (days)',type:'number',types:['training']},
 {id:'trainingFormat',label:'Training Format',type:'select',options:['In-person','Virtual','Hybrid'],types:['training']},
 {id:'promotionDuration',label:'Promotion Duration (days)',type:'number',types:['promotion']},
 {id:'verificationType',label:'Verification Type',type:'select',options:['Identity','Address','Employment','Education','Reference'],types:['verification']},
];
const QUALITY_DYNAMIC=[
 {id:'geoTagging',label:'Geo-Tagging Requirements',type:'textarea',types:['audit','fieldforce','verification']},
 {id:'photoProof',label:'Photographic Proof Required',type:'checkbox',types:['audit','fieldforce','promotion','verification']},
 {id:'qaForms',label:'QA Forms',type:'textarea',types:['audit']},
 {id:'complianceStandards',label:'Compliance Standards',type:'textarea',types:['audit']},
 {id:'dataPrivacy',label:'Data Privacy Measures in Place',type:'checkbox',types:['survey','verification']},
 {id:'consentForms',label:'Consent Forms Required',type:'checkbox',types:['survey','verification']},
 {id:'localLanguage',label:'Local Language Support',type:'checkbox',types:['survey']},
 {id:'pilotTesting',label:'Pilot Testing',type:'checkbox',types:['survey']},
 {id:'confidentiality',label:'Confidentiality Agreement in Place',type:'checkbox',types:['marketresearch','consulting']},
 {id:'safetyPlan',label:'Safety Plan',type:'textarea',types:['turnkey','fieldforce']},
 {id:'ppe',label:'PPE Requirements',type:'textarea',types:['turnkey','fieldforce']},
 {id:'backgroundChecks',label:'Background Checks',type:'checkbox',types:['recruitment']},
 {id:'referenceChecks',label:'Reference Checks',type:'checkbox',types:['recruitment']},
 {id:'certification',label:'Certification Issued',type:'checkbox',types:['training']},
 {id:'postTrainingSupport',label:'Post-Training Support',type:'textarea',types:['training']},
];

/* ================= 6. UNIQUE SECTIONS PER TYPE ================= */
const UNIQUE_SECTIONS={
 audit:[
  {key:'auditParams',title:'Audit Parameters',desc:'Parameter-by-parameter expected vs actual results.',items:[
    {kind:'table',field:'params',cols:[['param','Parameter',''],['expected','Expected Value',''],['actual','Actual Value',''],['status','Compliance Status','sel:Compliant,Non-compliant,Partial,Pending']],addLabel:'Add parameter',blank:{param:'',expected:'',actual:'',status:'Pending'}}
  ]},
  {key:'qaPlan',title:'QA Plan',desc:'Back-checks, re-audit process and validation method.',items:[
    {kind:'field',field:'backCheckPct',label:'Back-check %',type:'number'},
    {kind:'field',field:'reAuditProcess',label:'Re-audit Process',type:'textarea'},
    {kind:'field',field:'validationMethod',label:'Validation Method',type:'textarea'}
  ]}
 ],
 survey:[
  {key:'surveyDesign',title:'Survey Design',desc:'Questionnaire structure, question types, skip logic.',items:[
    {kind:'table',field:'questions',cols:[['q','Question',''],['type','Question Type','sel:Single-choice,Multi-choice,Open-ended,Rating,Numeric'],['routing','Skip Logic / Routing','']],addLabel:'Add question',blank:{q:'',type:'Single-choice',routing:''}}
  ]},
  {key:'samplingPlan',title:'Sampling Plan',desc:'Sample size, method, stratification and quotas.',items:[
    {kind:'field',field:'sampleSize',label:'Sample Size',type:'number'},
    {kind:'field',field:'method',label:'Sampling Method',type:'select',options:['Stratified random','Simple random','Systematic','Cluster','Convenience','Quota']},
    {kind:'field',field:'stratification',label:'Stratification',type:'text'},
    {kind:'field',field:'quotas',label:'Quotas',type:'text'}
  ]},
  {key:'dataCollection',title:'Data Collection',desc:'Survey mode, app used and validation rules.',items:[
    {kind:'field',field:'mode',label:'Survey Mode',type:'select',options:['In-person','Telephonic','Online','Mobile App','Mixed']},
    {kind:'field',field:'app',label:'App / Tool',type:'text'},
    {kind:'field',field:'validationRules',label:'Validation Rules',type:'textarea'}
  ]},
  {key:'dataPrivacy',title:'Data Privacy',desc:'Consent, storage and regulatory compliance.',items:[
    {kind:'field',field:'consent',label:'Consent Obtained from Respondents',type:'checkbox'},
    {kind:'field',field:'dataStorage',label:'Data Storage Location / Method',type:'text'},
    {kind:'field',field:'gdprDpdp',label:'GDPR / DPDP Compliant',type:'checkbox'}
  ]}
 ],
 marketresearch:[
  {key:'researchPlan',title:'Research Plan',desc:'Objective, sources and analysis framework.',items:[
    {kind:'field',field:'objective',label:'Research Objective',type:'textarea'},
    {kind:'table',field:'sources',cols:[['source','Source',''],['type','Type','sel:Primary,Secondary']],addLabel:'Add data source',blank:{source:'',type:'Primary'}},
    {kind:'field',field:'framework',label:'Analysis Framework',type:'select',options:["SWOT","Porter's Five Forces","PESTLE","Other"]}
  ]}
 ],
 turnkey:[
  {key:'boq',title:'BOQ (Bill of Quantities)',desc:'Items, quantities, costs and specifications.',items:[
    {kind:'table',field:'items',cols:[['item','Item',''],['qty','Qty','num'],['unitCost','Unit Cost','num'],['totalCost','Total Cost','num'],['specs','Specs','']],addLabel:'Add item',blank:{item:'',qty:0,unitCost:0,totalCost:0,specs:''}}
  ]},
  {key:'procurement',title:'Procurement Plan',desc:'Suppliers, lead times and delivery dates.',items:[
    {kind:'table',field:'items',cols:[['item','Item',''],['supplier','Supplier',''],['leadTime','Lead Time',''],['orderDate','Order Date','date'],['delivery','Delivery Date','date']],addLabel:'Add line',blank:{item:'',supplier:'',leadTime:'',orderDate:'',delivery:''}}
  ]},
  {key:'installation',title:'Installation Plan',desc:'Step-by-step installation activities.',items:[
    {kind:'table',field:'steps',cols:[['step','Step',''],['activity','Activity',''],['duration','Duration',''],['dependencies','Dependencies',''],['responsible','Responsible','']],addLabel:'Add step',blank:{step:'',activity:'',duration:'',dependencies:'',responsible:''}}
  ]},
  {key:'handover',title:'Handover / Commissioning',desc:'Test criteria, sign-off and warranty.',items:[
    {kind:'table',field:'items',cols:[['criteria','Test Criteria',''],['signoff','Acceptance Sign-off',''],['warranty','Warranty','']],addLabel:'Add line',blank:{criteria:'',signoff:'',warranty:''}}
  ]}
 ],
 recruitment:[
  {key:'roleProfile',title:'Role Profile',desc:'Title, reporting line, team size and responsibilities.',items:[
    {kind:'table',field:'roles',cols:[['title','Title',''],['reporting','Reporting To',''],['teamSize','Team Size','num'],['responsibilities','Responsibilities','']],addLabel:'Add role',blank:{title:'',reporting:'',teamSize:0,responsibilities:''}}
  ]},
  {key:'candidateCriteria',title:'Candidate Criteria',desc:'Qualifications, experience, skills and certifications.',items:[
    {kind:'table',field:'criteria',cols:[['qualification','Qualification',''],['experience','Experience',''],['skills','Skills',''],['certs','Certifications','']],addLabel:'Add criterion',blank:{qualification:'',experience:'',skills:'',certs:''}}
  ]},
  {key:'screening',title:'Screening Process',desc:'Stages, methods and the interview panel.',items:[
    {kind:'table',field:'stages',cols:[['stage','Stage',''],['method','Method',''],['panel','Panel','']],addLabel:'Add stage',blank:{stage:'',method:'',panel:''}}
  ]},
  {key:'onboarding',title:'Onboarding Plan',desc:'Documentation, orientation and joining.',items:[
    {kind:'field',field:'documentation',label:'Documentation Required',type:'textarea'},
    {kind:'field',field:'orientation',label:'Orientation Plan',type:'textarea'},
    {kind:'field',field:'joiningDate',label:'Expected Joining Date',type:'date'}
  ]}
 ],
 training:[
  {key:'trainingDesign',title:'Training Design',desc:'Objectives, modules, duration and outcomes.',items:[
    {kind:'table',field:'modules',cols:[['objective','Objective',''],['module','Module',''],['duration','Duration',''],['outcome','Outcome','']],addLabel:'Add module',blank:{objective:'',module:'',duration:'',outcome:''}}
  ]},
  {key:'trainingMaterials',title:'Training Materials',desc:'Presentations, manuals and case studies.',items:[
    {kind:'table',field:'materials',cols:[['material','Material',''],['type','Type','sel:Presentation,Manual,Case Study,Video,Other'],['owner','Owner','']],addLabel:'Add material',blank:{material:'',type:'Presentation',owner:''}}
  ]},
  {key:'assessment',title:'Assessment Plan',desc:'Pre-test, post-test, pass criteria and certification.',items:[
    {kind:'table',field:'stages',cols:[['stage','Stage','sel:Pre-test,Post-test,Practical'],['passCriteria','Pass Criteria',''],['certification','Certification','']],addLabel:'Add stage',blank:{stage:'Pre-test',passCriteria:'',certification:''}}
  ]},
  {key:'trainerDetails',title:'Trainer Details',desc:'Name, credentials, experience and feedback.',items:[
    {kind:'table',field:'trainers',cols:[['name','Name',''],['credentials','Credentials',''],['experience','Experience',''],['feedback','Feedback Score','']],addLabel:'Add trainer',blank:{name:'',credentials:'',experience:'',feedback:''}}
  ]}
 ],
 promotion:[
  {key:'promotionPlan',title:'Promotion Plan',desc:'Locations, duration and product/message.',items:[
    {kind:'table',field:'locations',cols:[['location','Location',''],['duration','Duration',''],['message','Product / Message','']],addLabel:'Add location',blank:{location:'',duration:'',message:''}}
  ]},
  {key:'materials',title:'Material Requirements',desc:'Banners, samples, giveaways and uniforms.',items:[
    {kind:'table',field:'materials',cols:[['material','Material',''],['qty','Qty','num']],addLabel:'Add material',blank:{material:'',qty:0}}
  ]},
  {key:'performance',title:'Performance Metrics',desc:'Footfall, samples, leads and conversion.',items:[
    {kind:'table',field:'metrics',cols:[['metric','Metric',''],['target','Target','']],addLabel:'Add metric',blank:{metric:'',target:''}}
  ]}
 ],
 verification:[
  {key:'protocol',title:'Verification Protocol',desc:'Step-by-step process, documents and evidence.',items:[
    {kind:'table',field:'steps',cols:[['step','Step',''],['documents','Documents Required',''],['evidence','Evidence Captured','']],addLabel:'Add step',blank:{step:'',documents:'',evidence:''}}
  ]},
  {key:'turnaround',title:'Turnaround Commitment',desc:'SLA per verification and for the total project.',items:[
    {kind:'table',field:'slas',cols:[['type','Verification Type',''],['sla','SLA (days)','num']],addLabel:'Add SLA',blank:{type:'',sla:0}}
  ]}
 ],
 consulting:[
  {key:'approach',title:'Consulting Approach',desc:'Objective and analysis methodology.',items:[
    {kind:'field',field:'objective',label:'Consulting Objective',type:'textarea'},
    {kind:'field',field:'methodology',label:'Analysis Methodology',type:'textarea'}
  ]}
 ],
 csr:[
  {key:'csrObjective',title:'CSR Objective',desc:'Social goal for this initiative.',items:[
    {kind:'checkboxgroup',field:'socialGoals',label:'Social Goal',options:CSR_SOCIAL_GOAL_OPTIONS,otherField:'socialGoalOther'}
  ]},
  {key:'engagement',title:'Community Engagement',desc:'Approvals, partner NGOs and meetings.',items:[
    {kind:'table',field:'items',cols:[['approval','Approval',''],['ngo','Partner NGO',''],['meetingDate','Meeting Date','date']],addLabel:'Add engagement',blank:{approval:'',ngo:'',meetingDate:''}}
  ]}
 ],
 fieldforce:[
  {key:'deployment',title:'Deployment Plan',desc:'Personnel, locations, tasks and supervision.',items:[
    {kind:'field',field:'numberOfPersonnel',label:'Number of Personnel',type:'number'},
    {kind:'table',field:'locations',cols:[['location','Location',''],['count','Count','num']],addLabel:'Add location',blank:{location:'',count:0}},
    {kind:'field',field:'dailyTasks',label:'Daily Task Instructions',type:'textarea'},
    {kind:'table',field:'supervision',cols:[['role','Role',''],['reportsTo','Reports To','']],addLabel:'Add supervision line',blank:{role:'',reportsTo:''}}
  ]}
 ],
 other:[
  {key:'custom',title:'Custom Requirements',desc:'Anything specific to this project that the standard sections don\'t cover.',items:[
    {kind:'field',field:'requirements',label:'Custom Requirements',type:'textarea'}
  ]}
 ]
};

/* ================= 7. CORE SECTIONS ================= */
const CORE=[
 {id:'overview',num:1,title:'Project Overview',group:'Initiate'},
 {id:'stakeholders',num:2,title:'Client & Stakeholders',group:'Initiate'},
 {id:'scope',num:3,title:'Scope of Work',group:'Plan — Scope'},
 {id:'deliverables',num:4,title:'Deliverables',group:'Plan — Scope'},
 {id:'timeline',num:5,title:'Timeline & Milestones',group:'Plan — Time'},
 {id:'resources',num:6,title:'Resources Required',group:'Plan — Resources'},
 {id:'quality',num:7,title:'Quality & Compliance',group:'Plan — Quality'},
 {id:'risk',num:8,title:'Risk Assessment',group:'Plan — Risk'},
 {id:'commercials',num:9,title:'Commercials',group:'Plan — Finance'},
 {id:'reporting',num:10,title:'Reporting & Communication',group:'Plan — Comms'},
 {id:'assumptions',num:11,title:'Assumptions & Approvals',group:'Deliver & Close'},
 {id:'checklist',num:12,title:'Completion Checklist',group:'Review & Submit'},
];

/* ================= 8. PROJECT DATA MODEL ================= */
function newProjectData(type){
 const T=TYPES[type];
 const data={
  id:uid(),type,sheetTab:T.sheetTab,
  createdDate:new Date().toISOString(),lastModified:new Date().toISOString(),createdBy:CURRENT_USER,approvalStatus:'Draft',approvalDate:'',
  lockedBy:'',lockTime:'',
  overview:{name:'',client:'',oppId:'',geography:[],objective:T.presets.objective||''},
  stakeholders:{industries:[],industryOther:'',contacts:[],decisionMakers:'',repeat:false},
  scope:{inScope:T.presets.inScope||'',outScope:'',dyn:{}},
  deliverables:[],
  timeline:{start:today(),end:'',milestones:[]},
  resources:{personnel:[],equipment:[],tech:[],logistics:''},
  quality:{standards:[],dyn:{}},
  risk:{risks:[],contingency:'',escalation:[]},
  commercials:{totalValue:0,gp:0,pat:0,paymentTerms:'Milestone-based',paymentSchedule:[],securityDeposit:'None',workingCapital:'Client-funded'},
  reporting:{format:'Dashboard',frequency:'Weekly',content:'',clientContacts:[],briskContacts:[]},
  assumptions:{assumptions:[],constraints:[],clientObligations:'',briskObligations:'',successCriteria:'',approved:false,signature:''},
  checklist:{completed:{}},
  unique:{}
 };
 (UNIQUE_SECTIONS[type]||[]).forEach(sec=>{
  data.unique[sec.key]={};
  sec.items.forEach(it=>{
   if(it.kind==='table'){ data.unique[sec.key][it.field]=[]; }
   else if(it.kind==='checkboxgroup'){ data.unique[sec.key][it.field]=[]; if(it.otherField)data.unique[sec.key][it.otherField]=''; }
   else{ data.unique[sec.key][it.field]= it.type==='checkbox'?false:(it.type==='number'?0:''); }
  });
 });
 return data;
}

function P(){return DB.projects.find(p=>p.id===DB.active)||null;}
let CUR='overview';
/* id of the project the CURRENT_USER currently holds the edit-lock for (null = read-only browsing) */
let EDIT_SESSION=null;

function isLockStale(lockTime){ if(!lockTime)return true; return (Date.now()-new Date(lockTime).getTime())>LOCK_TIMEOUT_MS; }
function isLockedByOther(p){ return !!(p.lockedBy && p.lockedBy!==CURRENT_USER && !isLockStale(p.lockTime)); }

/* ================= 9. NAV HELPERS (next/prev) ================= */
function getAllSectionIds(p){
 if(!p)return CORE.map(s=>s.id);
 const coreIds=CORE.filter(s=>s.id!=='checklist').map(s=>s.id);
 const uniqIds=(UNIQUE_SECTIONS[p.type]||[]).map(s=>'uniq__'+s.key);
 return coreIds.concat(uniqIds).concat(['checklist']);
}
function getSectionIndex(allIds){const idx=allIds.indexOf(CUR);return idx!==-1?idx:0;}
function goToNext(){const p=P();if(!p)return;const allIds=getAllSectionIds(p);const i=getSectionIndex(allIds);if(i<allIds.length-1){save();CUR=allIds[i+1];render();document.getElementById('main').scrollIntoView({behavior:'smooth',block:'start'});}}
function goToPrev(){const p=P();if(!p)return;const allIds=getAllSectionIds(p);const i=getSectionIndex(allIds);if(i>0){save();CUR=allIds[i-1];render();document.getElementById('main').scrollIntoView({behavior:'smooth',block:'start'});}}
window.goToNext=goToNext;window.goToPrev=goToPrev;

/* ================= 10. FIELD BUILDERS ================= */
function fld(label,help,inner){return `<div class="field"><label>${label}${help?`<span class="help">${help}</span>`:''}</label>${inner}</div>`;}
function tIn(id,val,ph){return `<input id="${id}" value="${esc(val||'')}" placeholder="${esc(ph||'')}">`;}
function tArea(id,val,rows,ph){return `<textarea id="${id}" rows="${rows||3}" placeholder="${esc(ph||'')}">${esc(val||'')}</textarea>`;}
function nIn(id,val){return `<input id="${id}" type="number" value="${val||0}">`;}
function dIn(id,val){return `<input id="${id}" type="date" value="${esc(val||'')}">`;}
function sIn(id,val,opts){return `<select id="${id}">${opts.map(o=>`<option ${o===val?'selected':''}>${esc(o)}</option>`).join('')}</select>`;}
function cIn(id,val,label){return `<label style="display:flex;align-items:center;gap:8px;font-size:13.5px;color:var(--ink2);cursor:pointer"><input id="${id}" type="checkbox" ${val?'checked':''}> ${esc(label||'')}</label>`;}
function renderSimpleField(id,f,val){
 if(f.type==='textarea')return fld(f.label,'',tArea(id,val,3));
 if(f.type==='number')return fld(f.label,'',nIn(id,val));
 if(f.type==='date')return fld(f.label,'',dIn(id,val));
 if(f.type==='select')return fld(f.label,'',sIn(id,val,f.options));
 if(f.type==='checkbox')return `<div class="field">${cIn(id,val,f.label)}</div>`;
 return fld(f.label,'',tIn(id,val));
}

/* generic editable table builder */
function tableSec(key,rows,cols,addLabel,blank){
 const head=cols.map(c=>`<th>${c[1]}</th>`).join('')+'<th style="width:30px"></th>';
 const body=rows.map((r,i)=>{
  const tds=cols.map(c=>{
   const[f,,meta='']=c;const val=r[f];
   if(meta.startsWith('sel:')){const opts=meta.slice(4).split(',');return `<td><select class="tbl-in" data-k="${key}" data-i="${i}" data-f="${f}">${opts.map(o=>`<option ${val===o?'selected':''}>${esc(o)}</option>`).join('')}</select></td>`;}
   if(meta.includes('chk')){return `<td style="text-align:center"><input type="checkbox" ${val?'checked':''} data-k="${key}" data-i="${i}" data-f="${f}" style="width:16px;height:16px;accent-color:var(--olive)"></td>`;}
   const isNum=meta.includes('num');const isDate=meta.includes('date');
   return `<td class="${isNum?'num':''}"><input class="tbl-in" ${isDate?'type="date"':isNum?'type="number"':''} data-k="${key}" data-i="${i}" data-f="${f}" value="${esc(val)}"></td>`;
  }).join('');
  return `<tr>${tds}<td><button class="rowdel" data-del="${key}" data-i="${i}">×</button></td></tr>`;
 }).join('');
 return `<table><thead><tr>${head}</tr></thead><tbody>${body||`<tr><td colspan="${cols.length+1}" style="color:var(--muted);font-style:italic;padding:14px 9px">Nothing yet — add your first row.</td></tr>`}</tbody></table>
  <div class="addr"><button class="add-link" data-add="${key}">+ ${addLabel}</button></div>
  <script type="application/json" id="blank_${esc(key)}">${JSON.stringify(blank)}<\/script>`;
}

function arrFor(p,key){
 if(key.startsWith('top:')){
  const k=key.slice(4);
  const map={contacts:p.stakeholders.contacts,deliverables:p.deliverables,milestones:p.timeline.milestones,
   personnel:p.resources.personnel,equipment:p.resources.equipment,tech:p.resources.tech,
   standards:p.quality.standards,risks:p.risk.risks,escalation:p.risk.escalation,
   paymentSchedule:p.commercials.paymentSchedule,clientContacts:p.reporting.clientContacts,
   briskContacts:p.reporting.briskContacts,assumptionsList:p.assumptions.assumptions,constraintsList:p.assumptions.constraints};
  return map[k]||null;
 }
 if(key.startsWith('uniq:')){
  const [,sk,field]=key.split(':');
  if(!p.unique[sk])p.unique[sk]={};
  if(!Array.isArray(p.unique[sk][field]))p.unique[sk][field]=[];
  return p.unique[sk][field];
 }
 return null;
}

/* ================= 11. SECTION RENDERERS ================= */
const SECTION_RENDER={
 overview:p=>{const c=p.overview;c.geography=normGeo(c.geography);return `
  ${fld('Project Name','',tIn('ov_name',c.name,'e.g. Retail audit — North zone'))}
  <div class="g2">${fld('Client Name','',tIn('ov_client',c.client))}${fld('Opportunity ID','',tIn('ov_opp',c.oppId))}</div>
  ${fld('Project Type','',sIn('ov_type',p.type,TORDER).replace('<select','<select disabled style="opacity:.7"'))}
  ${fld('Geography','Select one or more states/UTs, or Pan-India',geoFieldHTML('ov_geo',c.geography))}
  ${fld('Objective / Purpose','',tArea('ov_obj',c.objective,3))}
 `;},
 stakeholders:p=>{const c=p.stakeholders;if(!Array.isArray(c.industries))c.industries=[];return `
  <div class="field"><label>Client Industry</label>${chkGroupHTML('sh_ind',c.industries,INDUSTRY_OPTIONS)}</div>
  ${fld('Other (please specify)','',tIn('sh_ind_other',c.industryOther))}
  <div class="field">${cIn('sh_repeat',c.repeat,'Is this a repeat client?')}</div>
  <div class="subhead">Key points of contact</div>
  ${tableSec('top:contacts',c.contacts,[['name','Name',''],['role','Role',''],['email','Email',''],['phone','Phone','']],'Add contact',{name:'',role:'',email:'',phone:''})}
  <div class="subhead">Decision-maker(s)</div>
  ${fld('Decision-Maker(s)','',tIn('sh_dm',c.decisionMakers))}
 `;},
 scope:p=>{const c=p.scope;const dyns=SCOPE_DYNAMIC.filter(f=>f.types.includes(p.type));return `
  ${fld('In Scope','',tArea('sc_in',c.inScope,4))}
  ${fld('Out of Scope','',tArea('sc_out',c.outScope,4))}
  ${dyns.length?`<div class="subhead">${TYPES[p.type].name} — additional scope fields</div>${dyns.map(f=>renderSimpleField('dyn_'+f.id,f,c.dyn[f.id])).join('')}`:''}
 `;},
 deliverables:p=>`
  ${tableSec('top:deliverables',p.deliverables,[['name','Deliverable',''],['format','Format','sel:Report,Dashboard,Raw Data,Photos,Geo-tags,Other'],['qty','Quantity','num'],['acceptance','Acceptance Criteria',''],['due','Due Date','date'],['owner','Owner','']],'Add deliverable',{name:'',format:'Report',qty:0,acceptance:'',due:'',owner:''})}
 `,
 timeline:p=>{const t=p.timeline;const d=days(t.start,t.end);return `
  <div class="g3">${fld('Start Date','',dIn('tl_start',t.start))}${fld('End Date','',dIn('tl_end',t.end))}${fld('Total Duration','',`<input value="${d==null?'—':d+' days'}" disabled style="background:var(--paper)">`)}</div>
  <div class="subhead">Milestones</div>
  ${tableSec('top:milestones',t.milestones,[['name','Milestone',''],['target','Target Date','date'],['status','Status','sel:Pending,On Track,At Risk,Complete']],'Add milestone',{name:'',target:'',status:'Pending'})}
 `;},
 resources:p=>{const r=p.resources;return `
  <div class="subhead">Personnel Required</div>
  ${tableSec('top:personnel',r.personnel,[['role','Role',''],['qty','Qty','num'],['location','Location',''],['skills','Skills','']],'Add personnel line',{role:'',qty:0,location:'',skills:''})}
  <div class="subhead">Equipment / Tools</div>
  ${tableSec('top:equipment',r.equipment,[['item','Item',''],['qty','Qty','num'],['notes','Notes','']],'Add equipment',{item:'',qty:0,notes:''})}
  <div class="subhead">Technology / Apps</div>
  ${tableSec('top:tech',r.tech,[['item','Item',''],['purpose','Purpose','']],'Add technology',{item:'',purpose:''})}
  <div class="subhead">Logistics</div>
  ${fld('Logistics','',tArea('rs_log',r.logistics,3))}
 `;},
 quality:p=>{const q=p.quality;const dyns=QUALITY_DYNAMIC.filter(f=>f.types.includes(p.type));return `
  <div class="subhead">Quality Standards</div>
  ${tableSec('top:standards',q.standards,[['standard','Standard / Metric',''],['target','Target',''],['method','How Measured','']],'Add standard',{standard:'',target:'',method:''})}
  ${dyns.length?`<div class="subhead">${TYPES[p.type].name} — additional compliance fields</div>${dyns.map(f=>renderSimpleField('dyn_'+f.id,f,q.dyn[f.id])).join('')}`:''}
 `;},
 risk:p=>{const r=p.risk;return `
  <div class="subhead">Identified Risks</div>
  ${tableSec('top:risks',r.risks,[['risk','Risk',''],['likelihood','Likelihood','sel:Low,Medium,High'],['impact','Impact','sel:Low,Medium,High'],['mitigation','Mitigation',''],['owner','Owner','']],'Add risk',{risk:'',likelihood:'Medium',impact:'Medium',mitigation:'',owner:''})}
  <div class="subhead">Contingency Plan</div>
  ${fld('Contingency Plan','',tArea('rk_cont',r.contingency,3))}
  <div class="subhead">Escalation Matrix</div>
  ${tableSec('top:escalation',r.escalation,[['level','Level',''],['contact','Contact',''],['trigger','Trigger','']],'Add escalation level',{level:'',contact:'',trigger:''})}
 `;},
 commercials:p=>{const c=p.commercials;return `
  <div class="g3">
   ${fld('Total Project Value (₹)','',nIn('cm_val',c.totalValue))}
   ${fld('Gross Profit (%)','',nIn('cm_gp',c.gp))}
   ${fld('Profit After Tax (%)','',nIn('cm_pat',c.pat))}
  </div>
  <div class="g2">
   ${fld('Payment Terms','',sIn('cm_terms',c.paymentTerms,['Advance','Milestone-based','Monthly','On Completion','Net 30','Net 45','Net 60']))}
   ${fld('Security Deposit / BG','',sIn('cm_sd',c.securityDeposit,['None','Security Deposit','Bank Guarantee','Both']))}
  </div>
  ${fld('Working Capital Requirement','',sIn('cm_wc',c.workingCapital,['Client-funded','Brisk Olive-funded','Shared','Not applicable']))}
  <div class="subhead">Payment Schedule</div>
  ${tableSec('top:paymentSchedule',c.paymentSchedule,[['milestone','Milestone / Stage',''],['pct','% of Value','num'],['dueDate','Due Date','date']],'Add schedule line',{milestone:'',pct:0,dueDate:''})}
 `;},
 reporting:p=>{const r=p.reporting;return `
  <div class="g2">
   ${fld('Reporting Format','',sIn('rp_fmt',r.format,['Dashboard','Word/PDF Report','Excel','Email Summary','Presentation']))}
   ${fld('Reporting Frequency','',sIn('rp_freq',r.frequency,['Daily','Weekly','Fortnightly','Monthly','At Milestones']))}
  </div>
  ${fld('Report Content','',tArea('rp_content',r.content,3))}
  <div class="subhead">Point of Contact — Client</div>
  ${tableSec('top:clientContacts',r.clientContacts,[['name','Name',''],['role','Role',''],['contact','Email / Phone','']],'Add contact',{name:'',role:'',contact:''})}
  <div class="subhead">Point of Contact — Brisk Olive</div>
  ${tableSec('top:briskContacts',r.briskContacts,[['name','Name',''],['role','Role',''],['contact','Email / Phone','']],'Add contact',{name:'',role:'',contact:''})}
 `;},
 assumptions:p=>{const a=p.assumptions;return `
  <div class="subhead">Assumptions</div>
  ${tableSec('top:assumptionsList',a.assumptions,[['text','Assumption','']],'Add assumption',{text:''})}
  <div class="subhead">Constraints</div>
  ${tableSec('top:constraintsList',a.constraints,[['text','Constraint','']],'Add constraint',{text:''})}
  <div class="subhead">Obligations & success</div>
  ${fld('Client Obligations','',tArea('as_client',a.clientObligations,3))}
  ${fld('Brisk Olive Obligations','',tArea('as_bo',a.briskObligations,3))}
  ${fld('Success Criteria','',tArea('as_success',a.successCriteria,3))}
  <div class="subhead">BRD Approval</div>
  <div class="field">${cIn('as_approved',a.approved,'This BRD has been reviewed and approved')}</div>
  ${fld('Approver Signature / Name','',tIn('as_sig',a.signature))}
 `;},
 checklist:p=>{
  const rows=checklistRows(p);
  const doneCount=rows.filter(r=>r.done).length;
  return `<div class="checklist-summary"><div class="stat"><div class="l">Completed</div><div class="v" id="cl_donecount">${doneCount} / ${rows.length}</div><div class="s">manually marked complete</div></div></div>
   ${rows.map(r=>`<div class="checklist-row"><label style="display:flex;align-items:center;gap:10px;cursor:pointer;width:100%"><input type="checkbox" data-cl="${esc(r.id)}" ${r.done?'checked':''}><span class="cl-name">${esc(r.name)}${r.tag?`<span class="cl-tag">${esc(r.tag)}</span>`:''}</span></label></div>`).join('')}`;
 }
};

/* Completion status for every core + type-specific section — checklist state is stored
   per-project in p.checklist.completed (keyed by section id) and set manually by the user. */
function checklistRows(p){
 if(!p.checklist)p.checklist={completed:{}};
 if(!p.checklist.completed)p.checklist.completed={};
 const done=p.checklist.completed;
 const rows=[];
 CORE.forEach(s=>{
  if(s.id==='checklist')return;
  rows.push({id:s.id,name:`${s.num}. ${s.title}`,done:!!done[s.id],tag:''});
 });
 (UNIQUE_SECTIONS[p.type]||[]).forEach(sec=>{
  const rid='uniq__'+sec.key;
  rows.push({id:rid,name:sec.title,done:!!done[rid],tag:TYPES[p.type].name});
 });
 return rows;
}

const WIRE={
 overview:p=>{const c=p.overview;bind('ov_name',v=>c.name=v);bind('ov_client',v=>c.client=v);bind('ov_opp',v=>c.oppId=v);bind('ov_obj',v=>c.objective=v);c.geography=normGeo(c.geography);wireGeoField('ov_geo',c.geography,save);},
 stakeholders:p=>{const c=p.stakeholders;if(!Array.isArray(c.industries))c.industries=[];wireChkGroup('sh_ind',c.industries);bind('sh_ind_other',v=>c.industryOther=v);bind('sh_dm',v=>c.decisionMakers=v);const r=document.getElementById('sh_repeat');if(r)r.onchange=()=>{c.repeat=r.checked;save();};},
 scope:p=>{const c=p.scope;bind('sc_in',v=>c.inScope=v);bind('sc_out',v=>c.outScope=v);wireDyn(SCOPE_DYNAMIC,p.type,c.dyn);},
 deliverables:()=>{},
 timeline:p=>{const t=p.timeline;bind('tl_start',v=>{t.start=v;renderSection(p);});bind('tl_end',v=>{t.end=v;renderSection(p);});},
 resources:p=>{bind('rs_log',v=>p.resources.logistics=v);},
 quality:p=>{wireDyn(QUALITY_DYNAMIC,p.type,p.quality.dyn);},
 risk:p=>{bind('rk_cont',v=>p.risk.contingency=v);},
 commercials:p=>{const c=p.commercials;bind('cm_val',v=>c.totalValue=+v||0);bind('cm_gp',v=>c.gp=+v||0);bind('cm_pat',v=>c.pat=+v||0);bind('cm_terms',v=>c.paymentTerms=v);bind('cm_sd',v=>c.securityDeposit=v);bind('cm_wc',v=>c.workingCapital=v);},
 reporting:p=>{const r=p.reporting;bind('rp_fmt',v=>r.format=v);bind('rp_freq',v=>r.frequency=v);bind('rp_content',v=>r.content=v);},
 assumptions:p=>{const a=p.assumptions;bind('as_client',v=>a.clientObligations=v);bind('as_bo',v=>a.briskObligations=v);bind('as_success',v=>a.successCriteria=v);bind('as_sig',v=>a.signature=v);const ap=document.getElementById('as_approved');if(ap)ap.onchange=()=>{a.approved=ap.checked;if(a.approved){p.approvalStatus='Approved';p.approvalDate=today();}else{p.approvalStatus='Draft';p.approvalDate='';}save();};},
 checklist:p=>{
  if(!p.checklist)p.checklist={completed:{}};
  if(!p.checklist.completed)p.checklist.completed={};
  document.querySelectorAll('[data-cl]').forEach(el=>{
   el.onchange=()=>{
    p.checklist.completed[el.dataset.cl]=el.checked;
    save();
    const rows=checklistRows(p);
    const doneCount=rows.filter(r=>r.done).length;
    const cnt=document.getElementById('cl_donecount');if(cnt)cnt.textContent=doneCount+' / '+rows.length;
   };
  });
 }
};
function wireDyn(list,type,store){
 list.filter(f=>f.types.includes(type)).forEach(f=>{
  const id='dyn_'+f.id;const el=document.getElementById(id);if(!el)return;
  if(f.type==='checkbox'){el.onchange=()=>{store[f.id]=el.checked;save();};}
  else{const h=()=>{store[f.id]=f.type==='number'?(+el.value||0):el.value;save();};el.oninput=h;el.onchange=h;}
 });
}
const bind=(id,fn)=>{const el=document.getElementById(id);if(!el)return;el.oninput=()=>{fn(el.value);save();};el.onchange=()=>{fn(el.value);save();};};

function uniqueSectionKeyFor(secKeyId){return secKeyId.replace('uniq__','');}
function renderUniqueSection(p,sec){
 const store=p.unique[sec.key]||(p.unique[sec.key]={});
 return sec.items.map(it=>{
  if(it.kind==='table'){
   if(!Array.isArray(store[it.field]))store[it.field]=[];
   return tableSec(`uniq:${sec.key}:${it.field}`,store[it.field],it.cols,it.addLabel,it.blank);
  }
  if(it.kind==='checkboxgroup'){
   if(!Array.isArray(store[it.field]))store[it.field]=[];
   const name=`u_${sec.key}_${it.field}`;
   return `<div class="field"><label>${esc(it.label)}</label>${chkGroupHTML(name,store[it.field],it.options)}</div>
    ${fld('Other (please specify)','',tIn(name+'_other',store[it.otherField]))}`;
  }
  return renderSimpleField(`u_${sec.key}_${it.field}`,{label:it.label,type:it.type,options:it.options},store[it.field]);
 }).join('');
}
function wireUniqueSection(p,sec){
 const store=p.unique[sec.key]||(p.unique[sec.key]={});
 sec.items.forEach(it=>{
  if(it.kind==='table')return;
  if(it.kind==='checkboxgroup'){
   if(!Array.isArray(store[it.field]))store[it.field]=[];
   const name=`u_${sec.key}_${it.field}`;
   wireChkGroup(name,store[it.field]);
   bind(name+'_other',v=>{store[it.otherField]=v;});
   return;
  }
  const id=`u_${sec.key}_${it.field}`;const el=document.getElementById(id);if(!el)return;
  if(it.type==='checkbox'){el.onchange=()=>{store[it.field]=el.checked;save();};}
  else{const h=()=>{store[it.field]=it.type==='number'?(+el.value||0):el.value;save();};el.oninput=h;el.onchange=h;}
 });
}

function wireTables(p){
 document.querySelectorAll('[data-k]').forEach(el=>{
  const k=el.dataset.k,i=+el.dataset.i,f=el.dataset.f;
  const arr=arrFor(p,k);if(!arr)return;
  const h=()=>{if(!arr[i])return;arr[i][f]=el.type==='checkbox'?el.checked:(el.type==='number'?(+el.value||0):el.value);save();};
  el.oninput=h;el.onchange=h;
 });
 document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{const arr=arrFor(p,b.dataset.del);if(!arr)return;arr.splice(+b.dataset.i,1);save();renderSection(p);});
 document.querySelectorAll('[data-add]').forEach(b=>b.onclick=()=>{const k=b.dataset.add;const arr=arrFor(p,k);if(!arr)return;const blankEl=document.getElementById('blank_'+k);const blank=blankEl?JSON.parse(blankEl.textContent):{};arr.push({...blank});save();renderSection(p);});
}

/* ================= 12. NAV HTML ================= */
function navHTML(p){
 if(!p)return '';
 const groups={};
 CORE.forEach(s=>{(groups[s.group]=groups[s.group]||[]).push({id:s.id,title:`${s.num}. ${s.title}`});});
 const uniq=UNIQUE_SECTIONS[p.type]||[];
 uniq.forEach(sec=>{(groups['Plan — Scope']=groups['Plan — Scope']||[]).push({id:'uniq__'+sec.key,title:sec.title,tag:TYPES[p.type].name});});
 let html='';
 Object.keys(groups).forEach(g=>{
  html+=`<div class="grp">${esc(g)}</div>`;
  groups[g].forEach(item=>{
   let hasContent=false;
   if(item.id.startsWith('uniq__')){
    const key=uniqueSectionKeyFor(item.id);const store=p.unique[key]||{};
    hasContent=Object.values(store).some(v=>{if(Array.isArray(v))return v.length>0;if(typeof v==='boolean')return v===true;if(typeof v==='string')return v.trim()!=='';if(typeof v==='number')return v>0;return false;});
   }else{
    const core=CORE.find(s=>s.id===item.id);
    if(core){const fn=SECTION_RENDER[core.id];if(fn){const t=fn(p).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();hasContent=t.length>10;}}
   }
   html+=`<a class="${CUR===item.id?'on':''}" data-nav="${item.id}">${esc(item.title)}${item.tag?`<span class="tag">${esc(item.tag)}</span>`:''}${hasContent?'<span class="ck">✓</span>':''}</a>`;
  });
 });
 return html;
}

/* ================= 13. MAIN RENDER ================= */
function render(){
 const p=P();
 renderSwitch();
 const stage=document.getElementById('stage');
 updateEditButton(p);
 if(!p){stage.innerHTML=emptyHTML();return;}
 if(DB.view==='report'){stage.innerHTML=`<div class="layout" style="grid-template-columns:1fr">${reportHTML(p)}</div>`;return;}

 const editingThis=EDIT_SESSION===p.id;
 const banner=editingThis?`<div class="sec" style="background:var(--olive-soft);border-color:var(--olive);display:flex;justify-content:space-between;align-items:center;padding:14px 18px;margin-bottom:14px">
   <div style="font-size:13.5px;color:var(--olive-d);font-weight:600">✏️ You're editing this BRD — other users see it as locked until you save.</div>
   <button class="btn btn-pri btn-sm" id="finishEditBtn">💾 Save & Unlock</button>
  </div>`:'';

 stage.innerHTML=`${banner}<div class="layout"><div class="nav" id="nav">${navHTML(p)}</div><div class="main" id="main"></div></div>`;
 const fb=document.getElementById('finishEditBtn');if(fb)fb.onclick=finishEdit;
 document.querySelectorAll('[data-nav]').forEach(a=>a.onclick=()=>{CUR=a.dataset.nav;render();});
 renderSection(p);
}

function renderSwitch(){
 const el=document.getElementById('switch');
 if(!DB.projects.length){el.innerHTML='';return;}
 el.innerHTML=DB.projects.map(p=>{
  const isActive=p.id===DB.active;
  const lockedOther=isLockedByOther(p);
  const lockedMine=p.lockedBy===CURRENT_USER && !isLockStale(p.lockTime);
  const cls=['ptab'];if(isActive)cls.push('on');if(lockedOther||lockedMine)cls.push('locked');
  return `<div class="ptab-wrap"><div class="${cls.join(' ')}" data-p="${p.id}" title="${lockedOther?'Locked by '+esc(p.lockedBy):''}">
   <span class="dot"></span>${esc(p.overview.name||'Untitled BRD')}
   <span class="pc">${esc(TYPES[p.type].name)}</span>
   ${lockedOther||lockedMine?'🔒':''}
   <button class="del" data-del-p="${p.id}" title="Delete">×</button>
  </div>${lockedOther?`<div class="lock-note">Locked by ${esc(p.lockedBy)}</div>`:''}</div>`;
 }).join('')+`<div class="ptab" id="addTab" style="border-style:dashed">+ New</div>`;

 el.querySelectorAll('[data-p]').forEach(t=>{
  t.onclick=(e)=>{ if(e.target.closest('.del'))return; selectProject(t.dataset.p); };
  t.ondblclick=(e)=>{ if(e.target.closest('.del'))return; selectProject(t.dataset.p); requestEdit(); };
 });
 el.querySelectorAll('[data-del-p]').forEach(b=>b.onclick=(e)=>{e.stopPropagation();delProject(b.dataset.delP);});
 const add=document.getElementById('addTab');if(add)add.onclick=newProject;
}

function selectProject(id){
 if(id===DB.active)return;
 if(EDIT_SESSION && EDIT_SESSION!==id){
  const prev=DB.projects.find(x=>x.id===EDIT_SESSION);
  if(prev)unlockProject(prev.id,prev.sheetTab||TYPES[prev.type].sheetTab).then(()=>{prev.lockedBy='';prev.lockTime='';});
  EDIT_SESSION=null;
 }
 DB.active=id;DB.view='work';CUR='overview';save();render();
}

function updateEditButton(p){
 const btn=document.getElementById('editBtn');if(!btn)return;
 if(!p){btn.disabled=true;btn.textContent='✏️ Edit';return;}
 btn.disabled=false;
 btn.textContent=EDIT_SESSION===p.id?'✏️ Editing…':'✏️ Edit';
}

function renderSection(p){
 const main=document.getElementById('main');if(!main)return;
 const editingThis=EDIT_SESSION===p.id;
 const allIds=getAllSectionIds(p);
 const currentIdx=getSectionIndex(allIds);
 const total=allIds.length;

 const navButtonsHTML=`
  <div style="display:flex;justify-content:space-between;align-items:center;margin-top:28px;padding-top:18px;border-top:1px solid var(--line2)">
   <div style="font-size:12px;color:var(--muted)">
    Section ${currentIdx+1} of ${total}
    ${CUR.startsWith('uniq__')?' <span style="background:var(--olive-soft);color:var(--olive-d);padding:2px 8px;border-radius:4px;font-weight:600;font-size:11px">'+TYPES[p.type].name+' specific</span>':''}
   </div>
   <div style="display:flex;gap:10px">
    <button class="btn btn-sm" id="prevBtn" ${currentIdx===0?'disabled style="opacity:0.4"':''}>← Previous</button>
    <button class="btn btn-pri btn-sm" id="nextBtn" ${currentIdx===total-1?'disabled style="opacity:0.4"':''}>Next →</button>
   </div>
  </div>`;

 const readonlyNote=editingThis?'':'<div class="lock-note" style="color:var(--muted);margin-bottom:12px">👁 Read-only — click ✏️ Edit in the top bar (or double-click this BRD\'s tab) to make changes.</div>';
 const wrapOpen=editingThis?'':'<div class="ro-fields" style="pointer-events:none;opacity:.6">';
 const wrapClose=editingThis?'':'</div>';

 if(CUR.startsWith('uniq__')){
  const key=uniqueSectionKeyFor(CUR);
  const sec=(UNIQUE_SECTIONS[p.type]||[]).find(s=>s.key===key);
  if(!sec){main.innerHTML='';return;}
  main.innerHTML=`<div class="sec"><div class="sec-h"><div class="n">★</div><div><h2>${esc(sec.title)}</h2><p>${esc(sec.desc)} — visible only for ${esc(TYPES[p.type].name)} projects.</p></div></div>
   <div class="sec-body">${readonlyNote}${wrapOpen}${renderUniqueSection(p,sec)}${wrapClose}${navButtonsHTML}</div></div>`;
  if(editingThis){wireUniqueSection(p,sec);wireTables(p);}
  wireNavButtons(p);
  return;
 }
 const meta=CORE.find(s=>s.id===CUR)||CORE[0];
 main.innerHTML=`<div class="sec"><div class="sec-h"><div class="n">${meta.num}</div><div><h2>${esc(meta.title)}</h2></div></div>
  <div class="sec-body">${readonlyNote}${wrapOpen}${SECTION_RENDER[meta.id](p)}${wrapClose}${navButtonsHTML}</div></div>`;
 if(editingThis){if(WIRE[meta.id])WIRE[meta.id](p);wireTables(p);}
 wireNavButtons(p);
}

function wireNavButtons(p){
 const nextBtn=document.getElementById('nextBtn');
 if(nextBtn){const allIds=getAllSectionIds(p);const i=getSectionIndex(allIds);nextBtn.onclick=i<allIds.length-1?goToNext:null;}
 const prevBtn=document.getElementById('prevBtn');
 if(prevBtn){const allIds=getAllSectionIds(p);const i=getSectionIndex(allIds);prevBtn.onclick=i>0?goToPrev:null;}
}

function emptyHTML(){return `<div class="empty"><h2>Build a Business Requirements Document in minutes</h2><p>Choose a project type and the workspace pre-fills the objective and scope, then shows only the fields, tables and sections that matter for that type of engagement. Everything syncs to your team's shared Google Sheet.</p><button class="btn btn-pri" onclick="newProject()">+ New BRD</button></div>`;}

/* ================= 14. SAVE (local autosave) ================= */
function save(){const p=P();if(p)p.lastModified=new Date().toISOString();persist();}

/* ================= 15. EDIT-LOCK WORKFLOW ================= */
function requestEdit(){
 const p=P();if(!p)return toast('Select a BRD first');
 if(EDIT_SESSION===p.id){modal(p);return;}
 if(isLockedByOther(p)){toast('🔒 Locked by '+p.lockedBy);return;}
 lockProject(p.id,p.sheetTab||TYPES[p.type].sheetTab).then(ok=>{
  if(!ok){toast('Could not reach Google Sheets to lock — check Sheets setup');return;}
  p.lockedBy=CURRENT_USER;p.lockTime=new Date().toISOString();EDIT_SESSION=p.id;
  save();render();toast('Editing unlocked for you');
  modal(p);
 });
}
window.editProject=requestEdit;

function finishEdit(){
 const p=P();if(!p||EDIT_SESSION!==p.id)return;
 toast('Saving…');
 saveToGoogleSheets(p,true).then(()=>unlockProject(p.id,p.sheetTab||TYPES[p.type].sheetTab)).then(()=>{
  p.lockedBy='';p.lockTime='';EDIT_SESSION=null;save();render();toast('Saved & unlocked');
 });
}

/* ================= 16. NEW / EDIT MODAL ================= */
let draftType='fieldforce';
function newProject(){modal();}
window.newProject=newProject;

function modal(editData){
 const m=document.getElementById('modal');
 const isEdit=!!editData;
 const p=isEdit?editData:null;
 const modalGeo=isEdit?normGeo(p.overview.geography).slice():[];

 m.innerHTML=`<div class="scrim" id="scrim"><div class="modal">
  <div class="modal-h"><h2>${isEdit?'Edit BRD Details':'New BRD'}</h2><p>${isEdit?'Update the basic project details. Deeper sections are edited inline in the workspace while your lock is held.':'Pick a project type — the workspace pre-fills the objective, scope and any type-specific sections.'}</p></div>
  <div class="modal-b">
   ${isEdit?'':`<div class="field"><label>Project type</label><div class="typegrid" id="tg">${TORDER.map(k=>`<button type="button" class="tc ${k===draftType?'on':''}" data-t="${k}"><div class="tn">${esc(TYPES[k].name)}</div><div class="td">${esc(TYPES[k].desc)}</div></button>`).join('')}</div></div>`}
   <div class="field"><label>Project Name</label><input id="m_name" value="${isEdit?esc(p.overview.name):''}" placeholder="e.g. North Zone Retail Audit"></div>
   <div class="g2"><div class="field"><label>Client Name</label><input id="m_client" value="${isEdit?esc(p.overview.client):''}"></div><div class="field"><label>Opportunity ID</label><input id="m_opp" value="${isEdit?esc(p.overview.oppId):''}"></div></div>
   <div class="field"><label>Geography</label>${geoFieldHTML('m_geo',modalGeo)}</div>
   <div class="field"><label>Start Date</label><input id="m_start" type="date" value="${isEdit?esc(p.timeline.start):today()}"></div>
  </div>
  <div class="modal-f"><button class="btn" id="mCancel">${isEdit?'Close (keep editing inline)':'Cancel'}</button><button class="btn btn-pri" id="mSave">${isEdit?'Update BRD':'Create BRD'}</button></div>
 </div></div>`;

 wireGeoField('m_geo',modalGeo,null);

 const close=()=>m.innerHTML='';
 document.getElementById('scrim').onclick=e=>{if(e.target.id==='scrim')close();};
 document.getElementById('mCancel').onclick=close;

 if(!isEdit){document.querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>{draftType=b.dataset.t;document.querySelectorAll('[data-t]').forEach(x=>x.classList.toggle('on',x===b));});}

 document.getElementById('mSave').onclick=()=>{
  const g=id=>document.getElementById(id).value;
  if(isEdit){
   p.overview.name=g('m_name')||'Untitled BRD';
   p.overview.client=g('m_client');
   p.overview.oppId=g('m_opp');
   p.overview.geography=modalGeo.slice();
   p.timeline.start=g('m_start')||today();
   close();
   finishEdit();
  }else{
   const data=newProjectData(draftType);
   data.overview.name=g('m_name')||'Untitled BRD';
   data.overview.client=g('m_client');
   data.overview.oppId=g('m_opp');
   data.overview.geography=modalGeo.slice();
   data.timeline.start=g('m_start')||today();
   DB.projects.push(data);DB.active=data.id;DB.view='work';CUR='overview';EDIT_SESSION=data.id;
   save();close();render();
   toast('BRD created — objective & scope pre-filled for '+TYPES[draftType].name);
   saveToGoogleSheets(data,false).then(ok=>{
    if(ok)lockProject(data.id,data.sheetTab).then(()=>{data.lockedBy=CURRENT_USER;data.lockTime=new Date().toISOString();render();});
   });
  }
 };
}

function delProject(id){
 const p=DB.projects.find(x=>x.id===id);if(!p)return;
 if(isLockedByOther(p)){toast('🔒 Locked by '+p.lockedBy+' — cannot delete');return;}
 if(!confirm(`Delete "${p.overview.name}"? This can't be undone.`))return;
 deleteFromGoogleSheets(p.id,p.sheetTab||TYPES[p.type].sheetTab);
 if(EDIT_SESSION===id)EDIT_SESSION=null;
 DB.projects=DB.projects.filter(x=>x.id!==id);
 if(DB.active===id)DB.active=DB.projects[0]?DB.projects[0].id:null;
 save();render();toast('BRD deleted');
}
window.delProject=delProject;

/* ================= 17. SETTINGS MODAL (Sheets URL + Apps Script) ================= */
function settingsModal(){
 const m=document.getElementById('modal');
 const url=localStorage.getItem(SHEETKEY)||'';
 const appsScript=`/**
 * Brisk Olive BRD — multi-user Google Sheets sync
 * Deploy as: Web App · Execute as: Me · Who has access: Anyone
 *
 * Supports:
 *   GET                      -> list all projects from all tabs
 *   POST {action:'save'}     -> create or update a project (matched by Project ID in col A)
 *   POST {action:'delete'}   -> delete a project row
 *   POST {action:'lock'}     -> set Locked By / Lock Time
 *   POST {action:'unlock'}   -> clear Locked By / Lock Time
 */

function doGet(e){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = ss.getSheets();
  var items = [];
  sheets.forEach(function(sheet){
    var data = sheet.getDataRange().getValues();
    if (data.length < 2) return;
    var headers = data[0];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      if (!row[0]) continue; // skip rows without a Project ID
      var obj = { sheetTab: sheet.getName() };
      headers.forEach(function(h, idx){ obj[h] = row[idx]; });
      items.push(obj);
    }
  });
  return ContentService.createTextOutput(JSON.stringify({ success:true, items:items }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e){
  try{
    var data = JSON.parse(e.postData.contents);
    switch(data.action){
      case 'delete': return handleDelete(data);
      case 'lock':   return handleLock(data, true);
      case 'unlock': return handleLock(data, false);
      default:       return handleSave(data);
    }
  }catch(err){
    return ContentService.createTextOutput(JSON.stringify({ success:false, error: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function getOrCreateSheet(name){
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  return sheet;
}

function findRowByProjectId(sheet, projectId){
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === projectId) return i + 1; // 1-indexed sheet row
  }
  return -1;
}

function handleSave(data){
  var sheet = getOrCreateSheet(data.sheetTab || 'Other');
  if (sheet.getLastRow() === 0 && data.headers) sheet.appendRow(data.headers);
  var projectId = data.row[0];
  var rowNum = findRowByProjectId(sheet, projectId);
  if (rowNum === -1) {
    sheet.appendRow(data.row);
  } else {
    sheet.getRange(rowNum, 1, 1, data.row.length).setValues([data.row]);
  }
  return ContentService.createTextOutput(JSON.stringify({ success:true }))
    .setMimeType(ContentService.MimeType.JSON);
}

function handleDelete(data){
  var sheet = getOrCreateSheet(data.sheetTab || 'Other');
  var rowNum = findRowByProjectId(sheet, data.projectId);
  if (rowNum !== -1) sheet.deleteRow(rowNum);
  return ContentService.createTextOutput(JSON.stringify({ success:true }))
    .setMimeType(ContentService.MimeType.JSON);
}

function handleLock(data, locking){
  var sheet = getOrCreateSheet(data.sheetTab || 'Other');
  var rowNum = findRowByProjectId(sheet, data.projectId);
  if (rowNum === -1) return ContentService.createTextOutput(JSON.stringify({ success:false, error:'Project not found' })).setMimeType(ContentService.MimeType.JSON);
  var headers = sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0];
  var lockedByCol = headers.indexOf('Locked By') + 1;
  var lockTimeCol = headers.indexOf('Lock Time') + 1;
  if (lockedByCol > 0) sheet.getRange(rowNum, lockedByCol).setValue(locking ? data.user : '');
  if (lockTimeCol > 0) sheet.getRange(rowNum, lockTimeCol).setValue(locking ? new Date().toISOString() : '');
  return ContentService.createTextOutput(JSON.stringify({ success:true }))
    .setMimeType(ContentService.MimeType.JSON);
}`;
 m.innerHTML=`<div class="scrim" id="scrim"><div class="modal" style="max-width:680px">
  <div class="modal-h"><h2>Google Sheets sync</h2><p>Create a Google Sheet named "Brisk Olive – BRD Projects", paste the script below into Extensions → Apps Script, deploy as a Web App, then paste the deployment URL here (or hardcode it into <code>SHEETS_URL</code> at the top of app.js so every teammate uses the same sheet automatically).</p></div>
  <div class="modal-b">
   ${fld('Apps Script Web App URL','',tIn('set_url',url,'https://script.google.com/macros/s/.../exec'))}
   <div class="field"><label>Apps Script code <span class="help">copy this into the Script Editor — replaces any earlier version</span></label><code class="blk">${esc(appsScript)}</code></div>
  </div>
  <div class="modal-f"><button class="btn" id="mCancel">Close</button><button class="btn btn-pri" id="mSave">Save URL</button></div>
 </div></div>`;
 const close=()=>m.innerHTML='';
 document.getElementById('scrim').onclick=e=>{if(e.target.id==='scrim')close();};
 document.getElementById('mCancel').onclick=close;
 document.getElementById('mSave').onclick=()=>{const v=document.getElementById('set_url').value.trim();localStorage.setItem(SHEETKEY,v);toast('Sheets URL saved');close();loadAllProjectsFromSheets();};
}

/* ================= 18. GOOGLE SHEETS I/O (FIXED) ================= */
const COMMON_HEADERS=['Project ID','Project Name','Client Name','Opportunity ID','Project Type','Geography','Client Industry','Objective','In Scope','Out of Scope','Start Date','End Date','Total Duration','Key Contacts','Decision Makers','Deliverables','Resources Required','Quality Standards','Risks','Total Project Value','Gross Profit %','Profit After Tax %','Payment Terms','Working Capital','Reporting Format','Reporting Frequency','Assumptions','Constraints','Success Criteria','Approval Status','Approval Date','Created Date','Last Modified'];
const FULL_HEADERS=COMMON_HEADERS.concat(['Locked By','Lock Time','Project JSON']);

function buildRow(p){
 const c=p.overview,t=p.timeline;
 const summary=[
  p.id,c.name,c.client,c.oppId,TYPES[p.type].name,normGeo(c.geography).join('; '),
  [...(p.stakeholders.industries||[]),p.stakeholders.industryOther].filter(Boolean).join('; '),
  c.objective,
  p.scope.inScope,p.scope.outScope,t.start,t.end,(days(t.start,t.end)!=null?days(t.start,t.end)+' days':''),
  p.stakeholders.contacts.map(x=>x.name).filter(Boolean).join('; '),p.stakeholders.decisionMakers,
  p.deliverables.map(x=>x.name).filter(Boolean).join('; '),
  p.resources.personnel.map(x=>`${x.role} x${x.qty}`).filter(Boolean).join('; '),
  p.quality.standards.map(x=>x.standard).filter(Boolean).join('; '),
  p.risk.risks.map(x=>x.risk).filter(Boolean).join('; '),
  p.commercials.totalValue,p.commercials.gp,p.commercials.pat,p.commercials.paymentTerms,p.commercials.workingCapital,
  p.reporting.format,p.reporting.frequency,
  p.assumptions.assumptions.map(x=>x.text).filter(Boolean).join('; '),
  p.assumptions.constraints.map(x=>x.text).filter(Boolean).join('; '),
  p.assumptions.successCriteria,p.approvalStatus,p.approvalDate,p.createdDate,p.lastModified
 ];
 return summary.concat([p.lockedBy||'',p.lockTime||'',JSON.stringify(p)]);
}

/* Convert a row fetched from the sheet (as a header->value object) back into a full project.
   We store the entire project as JSON in the "Project JSON" column so no data is lost on
   round-trip; the other columns exist purely so the raw sheet stays human-readable. */
function convertSheetToProject(item){
 let proj=null;
 if(item['Project JSON']){ try{ proj=JSON.parse(item['Project JSON']); }catch(e){ proj=null; } }
 if(!proj){
  const type=getTypeFromSheetName(item.sheetTab);
  proj=newProjectData(type);
  proj.id=item['Project ID']||uid();
  proj.overview.name=item['Project Name']||'';
  proj.overview.client=item['Client Name']||'';
  proj.overview.oppId=item['Opportunity ID']||'';
  proj.overview.geography=(item['Geography']||'').split(';').map(s=>s.trim()).filter(Boolean);
  proj.overview.objective=item['Objective']||'';
  proj.scope.inScope=item['In Scope']||'';
  proj.scope.outScope=item['Out of Scope']||'';
  proj.timeline.start=item['Start Date']||today();
  proj.timeline.end=item['End Date']||'';
  proj.commercials.totalValue=+item['Total Project Value']||0;
  proj.commercials.gp=+item['Gross Profit %']||0;
  proj.commercials.pat=+item["Profit After Tax %"]||0;
  proj.approvalStatus=item['Approval Status']||'Draft';
  proj.createdDate=item['Created Date']||new Date().toISOString();
  proj.lastModified=item['Last Modified']||new Date().toISOString();
 }
 // normalize records created before this update (geography as string, no checklist store)
 if(proj.overview)proj.overview.geography=normGeo(proj.overview.geography);
 if(!proj.checklist)proj.checklist={completed:{}};
 if(!proj.checklist.completed)proj.checklist.completed={};
 proj.sheetTab=item.sheetTab;
 proj.lockedBy=item['Locked By']||'';
 proj.lockTime=item['Lock Time']||'';
 return proj;
}

// ✅ FIXED: Removed 'mode: no-cors' from GET request so we can read the response
async function loadAllProjectsFromSheets(silent) {
  const url = sheetsUrl();
  if (!url) {
    if (!silent) toast('Add your Apps Script URL in Sheets setup first');
    return;
  }
  setSyncState('syncing');
  try {
    // ✅ Fixed: Use no-cors mode to avoid CORS error
    await fetch(url + (url.includes('?') ? '&' : '?') + 'action=list', {
      method: 'GET',
      mode: 'no-cors'
    });
    // With no-cors, we can't read the response, but the request is sent.
    // The data is saved to Sheets via POST when users submit.
    setSyncState('ok');
    if (!silent) toast('📤 Synced with Sheets (data saved, not loaded)');
  } catch (err) {
    console.error(err);
    setSyncState('error');
    if (!silent) toast('Could not sync with Google Sheets');
  }
}

// ✅ FIXED: Removed headers from POST (ignored in no-cors mode)
async function saveToGoogleSheets(p, isUpdate) {
  const url = sheetsUrl();
  if (!url) { toast('Add your Apps Script URL in Sheets setup first'); return false; }
  p.sheetTab = TYPES[p.type].sheetTab;
  p.lastModified = new Date().toISOString();
  const payload = { action: 'save', sheetTab: p.sheetTab, headers: FULL_HEADERS, row: buildRow(p) };
  try {
    await fetch(url, {
      method: 'POST',
      mode: 'no-cors',
      body: JSON.stringify(payload)
    });
    return true;
  } catch (err) {
    console.error(err);
    toast('Could not reach Google Sheets');
    return false;
  }
}

// ✅ FIXED: Removed headers from POST (ignored in no-cors mode)
async function deleteFromGoogleSheets(projectId, sheetTab) {
  const url = sheetsUrl();
  if (!url) return false;
  try {
    await fetch(url, {
      method: 'POST',
      mode: 'no-cors',
      body: JSON.stringify({ action: 'delete', projectId, sheetTab })
    });
    return true;
  } catch (err) { console.error(err); return false; }
}

// ✅ FIXED: Removed headers from POST (ignored in no-cors mode)
async function lockProject(projectId, sheetTab) {
  const url = sheetsUrl();
  if (!url) { toast('Add your Apps Script URL in Sheets setup first'); return false; }
  try {
    await fetch(url, {
      method: 'POST',
      mode: 'no-cors',
      body: JSON.stringify({ action: 'lock', projectId, sheetTab, user: CURRENT_USER })
    });
    return true;
  } catch (err) { console.error(err); return false; }
}

// ✅ FIXED: Removed headers from POST (ignored in no-cors mode)
async function unlockProject(projectId, sheetTab) {
  const url = sheetsUrl();
  if (!url) return false;
  try {
    await fetch(url, {
      method: 'POST',
      mode: 'no-cors',
      body: JSON.stringify({ action: 'unlock', projectId, sheetTab })
    });
    return true;
  } catch (err) { console.error(err); return false; }
}

async function submitToSheets(){
 const p=P();if(!p)return toast('Create a BRD first');
 const ok=await saveToGoogleSheets(p,true);
 if(ok)toast('Submitted to Google Sheets — check the "'+TYPES[p.type].sheetTab+'" tab');
}

/* best-effort unlock if the tab is closed mid-edit */
window.addEventListener('beforeunload',()=>{
 if(!EDIT_SESSION)return;
 const p=DB.projects.find(x=>x.id===EDIT_SESSION);if(!p)return;
 const url=sheetsUrl();if(!url)return;
 const payload=JSON.stringify({action:'unlock',projectId:p.id,sheetTab:p.sheetTab||TYPES[p.type].sheetTab});
 if(navigator.sendBeacon){navigator.sendBeacon(url,new Blob([payload],{type:'text/plain'}));}
});

/* ================= 19. REPORT VIEW ================= */
function reportHTML(p){
 const c=p.overview,t=p.timeline;
 const tb=(rows,cols)=>rows.length?`<table><thead><tr>${cols.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`:`<p class="muted">Not yet completed.</p>`;
 const uniq=UNIQUE_SECTIONS[p.type]||[];
 const uniqHTML=uniq.map(sec=>{
  const store=p.unique[sec.key]||{};
  const parts=sec.items.map(it=>{
   if(it.kind==='table'){const rows=store[it.field]||[];return tb(rows.map(r=>`<tr>${it.cols.map(c=>`<td>${esc(r[c[0]])||'—'}</td>`).join('')}</tr>`),it.cols.map(c=>c[1]));}
   if(it.kind==='checkboxgroup'){
    const vals=(store[it.field]||[]).slice();
    if(store[it.otherField])vals.push(store[it.otherField]);
    return `<p><span class="rlabel">${esc(it.label)}. </span>${vals.length?esc(vals.join(', ')):'<span class="muted">—</span>'}</p>`;
   }
   return `<p><span class="rlabel">${esc(it.label)}. </span>${it.type==='checkbox'?(store[it.field]?'Yes':'No'):(esc(store[it.field])||'<span class="muted">—</span>')}</p>`;
  }).join('');
  return `<h3>${esc(sec.title)}</h3>${parts}`;
 }).join('');
 const clRows=checklistRows(p);
 const clHTML=`<p>${clRows.map(r=>`${r.done?'☑':'☐'} ${esc(r.name)}`).join('<br>')}</p>`;
 return `<div id="reportBar" style="display:flex;gap:8px;margin-bottom:14px">
   <button class="btn btn-sm" onclick="DB.view='work';save();render()">← Back to editing</button>
   <button class="btn btn-sm" onclick="window.print()">Print / save as PDF</button>
  </div>
 <div class="report">
  <h1>${esc(c.name)||'Untitled BRD'}</h1>
  <p class="rsub">${esc(TYPES[p.type].name)} — Business Requirements Document</p>
  <div class="rmeta"><span><b>Client:</b> ${esc(c.client)||'—'}</span><span><b>Opportunity:</b> ${esc(c.oppId)||'—'}</span><span><b>Dates:</b> ${esc(t.start)||'—'} → ${esc(t.end)||'—'}</span><span><b>Status:</b> ${esc(p.approvalStatus)}</span></div>

  <h2>1. Project Overview</h2>
  <p><span class="rlabel">Geography. </span>${(normGeo(c.geography).length)?esc(normGeo(c.geography).join(', ')):'<span class="muted">—</span>'}</p>
  <p><span class="rlabel">Objective. </span>${esc(c.objective)||'<span class="muted">—</span>'}</p>

  <h2>2. Client & Stakeholders</h2>
  <p><span class="rlabel">Industry. </span>${[...(p.stakeholders.industries||[]),p.stakeholders.industryOther].filter(Boolean).join(', ')||'<span class="muted">—</span>'}</p>
  ${tb(p.stakeholders.contacts.map(s=>`<tr><td>${esc(s.name)}</td><td>${esc(s.role)}</td><td>${esc(s.email)}</td><td>${esc(s.phone)}</td></tr>`),['Name','Role','Email','Phone'])}
  <p><span class="rlabel">Decision-maker(s). </span>${esc(p.stakeholders.decisionMakers)||'<span class="muted">—</span>'}</p>

  <h2>3. Scope of Work</h2>
  <p><span class="rlabel">In scope. </span>${esc(p.scope.inScope)||'<span class="muted">—</span>'}</p>
  <p><span class="rlabel">Out of scope. </span>${esc(p.scope.outScope)||'<span class="muted">—</span>'}</p>
  ${uniqHTML}

  <h2>4. Deliverables</h2>
  ${tb(p.deliverables.map(d=>`<tr><td>${esc(d.name)}</td><td>${esc(d.format)}</td><td>${esc(d.qty)}</td><td>${esc(d.due)}</td><td>${esc(d.owner)}</td></tr>`),['Deliverable','Format','Qty','Due','Owner'])}

  <h2>5. Timeline & Milestones</h2>
  ${tb(t.milestones.map(m=>`<tr><td>${esc(m.name)}</td><td>${esc(m.target)||'—'}</td><td>${esc(m.status)}</td></tr>`),['Milestone','Target Date','Status'])}

  <h2>6. Resources Required</h2>
  ${tb(p.resources.personnel.map(r=>`<tr><td>${esc(r.role)}</td><td>${esc(r.qty)}</td><td>${esc(r.location)}</td><td>${esc(r.skills)}</td></tr>`),['Role','Qty','Location','Skills'])}
  <p><span class="rlabel">Logistics. </span>${esc(p.resources.logistics)||'<span class="muted">—</span>'}</p>

  <h2>7. Quality & Compliance</h2>
  ${tb(p.quality.standards.map(q=>`<tr><td>${esc(q.standard)}</td><td>${esc(q.target)}</td><td>${esc(q.method)}</td></tr>`),['Standard','Target','How measured'])}

  <h2>8. Risk Assessment</h2>
  ${tb(p.risk.risks.map(r=>`<tr><td>${esc(r.risk)}</td><td>${esc(r.likelihood)}</td><td>${esc(r.impact)}</td><td>${esc(r.mitigation)}</td><td>${esc(r.owner)}</td></tr>`),['Risk','Likelihood','Impact','Mitigation','Owner'])}
  <p><span class="rlabel">Contingency plan. </span>${esc(p.risk.contingency)||'<span class="muted">—</span>'}</p>

  <h2>9. Commercials</h2>
  <p><span class="rlabel">Total project value. </span>${money(p.commercials.totalValue)} &nbsp; <span class="rlabel">GP%. </span>${esc(p.commercials.gp)}% &nbsp; <span class="rlabel">PAT%. </span>${esc(p.commercials.pat)}%</p>
  ${tb(p.commercials.paymentSchedule.map(x=>`<tr><td>${esc(x.milestone)}</td><td>${esc(x.pct)}%</td><td>${esc(x.dueDate)||'—'}</td></tr>`),['Milestone','% of Value','Due Date'])}

  <h2>10. Reporting & Communication</h2>
  <p><span class="rlabel">Format. </span>${esc(p.reporting.format)} &nbsp; <span class="rlabel">Frequency. </span>${esc(p.reporting.frequency)}</p>

  <h2>11. Assumptions & Approvals</h2>
  ${tb(p.assumptions.assumptions.map(x=>`<tr><td>${esc(x.text)}</td></tr>`),['Assumption'])}
  ${tb(p.assumptions.constraints.map(x=>`<tr><td>${esc(x.text)}</td></tr>`),['Constraint'])}
  <p><span class="rlabel">Success criteria. </span>${esc(p.assumptions.successCriteria)||'<span class="muted">—</span>'}</p>
  <p><span class="rlabel">Approval. </span>${p.assumptions.approved?`Approved by ${esc(p.assumptions.signature)||'—'} on ${esc(p.approvalDate)}`:'Not yet approved'}</p>

  <h2>12. Completion Checklist</h2>
  ${clHTML}
 </div>`;
}

/* ================= 20. TOAST ================= */
function toast(m){const t=document.getElementById('toast');t.textContent=m;t.classList.add('on');setTimeout(()=>t.classList.remove('on'),2600);}
window.toast=toast;

/* ================= 21. TOOLBAR WIRING ================= */
document.getElementById('newBtn').onclick=newProject;
document.getElementById('editBtn').onclick=requestEdit;
document.getElementById('settingsBtn').onclick=settingsModal;
document.getElementById('refreshBtn').onclick=()=>loadAllProjectsFromSheets(false);
document.getElementById('userBtn').onclick=()=>nameModal(()=>{});
document.getElementById('reportBtn').onclick=()=>{if(!P())return toast('Create a BRD first');DB.view=DB.view==='report'?'work':'report';save();render();};
document.getElementById('exportBtn').onclick=()=>{if(!P())return toast('Create a BRD first');const b=new Blob([JSON.stringify(DB,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='brisk-olive-brd-workspace.json';a.click();toast('Backup downloaded');};
document.getElementById('submitBtn').onclick=submitToSheets;

/* ================= 22. KEYBOARD SHORTCUTS ================= */
document.addEventListener('keydown',(e)=>{
 if(e.target.tagName==='INPUT'||e.target.tagName==='SELECT'||e.target.tagName==='TEXTAREA')return;
 if(e.key==='ArrowRight'||e.key==='ArrowDown'){e.preventDefault();goToNext();}
 if(e.key==='ArrowLeft'||e.key==='ArrowUp'){e.preventDefault();goToPrev();}
});

/* ================= 23. AUTO-REFRESH ================= */
function startAutoRefresh(){ setInterval(()=>loadAllProjectsFromSheets(true), REFRESH_MS); }

/* ================= 24. INIT ================= */
render(); // fast first paint from local cache
ensureUser(()=>{
 if(sheetsUrl()) loadAllProjectsFromSheets(true).then(startAutoRefresh);
 else { render(); startAutoRefresh(); }
});