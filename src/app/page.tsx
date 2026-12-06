"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createClient, SupabaseClient, User } from "@supabase/supabase-js";
import {
  Activity, ArrowDownToLine, Bell, CalendarClock, Check, ChevronDown, CircleDollarSign,
  ClipboardList, LayoutDashboard, LoaderCircle, LogOut, Mail, Plus, Search, Settings2,
  Target, TrendingUp, Users, X, GripVertical, ExternalLink, Copy, Clock3
} from "lucide-react";

type Status = "New"|"Contacted"|"Qualified"|"Proposal Sent"|"Negotiation"|"Won"|"Lost";
type Lead = {id:string;name:string;company:string;email:string;phone:string;source:string;status:Status;value:number;notes:string;date:string;createdBy:string|null};
type FollowUp = {id:string;lead_id:string;title:string;due_at:string;completed_at:string|null;assigned_to:string|null};
type Member = {user_id:string;email:string;role:string;joined_at:string};
type ActivityItem = {id:string;lead_id:string;kind:string;body:string;created_at:string;actor_id:string|null};
const supabaseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const supabase:SupabaseClient|null=supabaseUrl&&supabaseKey?createClient(supabaseUrl,supabaseKey):null;
const money=(n:number)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format(n||0);
const stages:Status[]=["New","Contacted","Qualified","Proposal Sent","Negotiation","Won","Lost"];
const stageClass=(s:string)=>s.toLowerCase().replaceAll(" ","-");
const dateLabel=(d:string)=>new Date(d).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"});

export default function Home(){
 const [user,setUser]=useState<User|null>(null),[workspaceId,setWorkspaceId]=useState<string|null>(null);
 const [leads,setLeads]=useState<Lead[]>([]),[followUps,setFollowUps]=useState<FollowUp[]>([]);
 const [members,setMembers]=useState<Member[]>([]),[activities,setActivities]=useState<ActivityItem[]>([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [mode,setMode]=useState<"signin"|"signup">("signin"),[email,setEmail]=useState(""),[password,setPassword]=useState("");
 const [view,setView]=useState<"Overview"|"Pipeline"|"Leads"|"Follow-ups"|"Analytics"|"Team">("Overview");
 const [filter,setFilter]=useState("All leads"),[query,setQuery]=useState("");
 const [showAdd,setShowAdd]=useState(false),[showFollowUp,setShowFollowUp]=useState(false);
 const [newLead,setNewLead]=useState({name:"",company:"",email:"",phone:"",value:"",source:"Manual"});
 const [selected,setSelected]=useState<Lead|null>(null),[note,setNote]=useState("");
 const [followForm,setFollowForm]=useState({lead_id:"",title:"",due_at:""});
 const [inviteEmail,setInviteEmail]=useState(""),[inviteRole,setInviteRole]=useState("member"),[inviteLink,setInviteLink]=useState("");
 const [touchDrag,setTouchDrag]=useState<{id:string;from:Status;startX:number;startY:number;x:number;y:number;active:boolean}|null>(null);
 const suppressCardClick=useRef(false);

 async function loadWorkspace(currentUser:User){
  if(!supabase)return;setLoading(true);setError("");
  try{
   const token=new URLSearchParams(window.location.search).get("invite");
   if(token){const {data,error:inviteError}=await supabase.rpc("accept_workspace_invitation",{invite_token:token});if(inviteError)throw inviteError;window.history.replaceState({}, "", window.location.pathname);setNotice("Workspace invitation accepted.");}
   const {data:memberships,error:memberError}=await supabase.from("workspace_members").select("workspace_id").eq("user_id",currentUser.id).limit(1);
   if(memberError)throw memberError;
   let id=memberships?.[0]?.workspace_id as string|undefined;
   if(!id){const {data:w,error:e}=await supabase.from("workspaces").insert({name:"My Workspace",owner_id:currentUser.id}).select("id").single();if(e)throw e;id=w.id;const {error:j}=await supabase.from("workspace_members").insert({workspace_id:id,user_id:currentUser.id,role:"owner"});if(j)throw j;}
   if(!id)throw new Error("Workspace could not be created or found.");
   setWorkspaceId(id);
   const [lr,fr,mr]=await Promise.all([
    supabase.from("leads").select("id,name,company,email,phone,source,status,estimated_value,notes,created_at,created_by").eq("workspace_id",id).order("created_at",{ascending:false}),
    supabase.from("follow_ups").select("id,lead_id,title,due_at,completed_at,assigned_to").eq("workspace_id",id).order("due_at",{ascending:true}),
    supabase.rpc("list_workspace_members",{target_workspace:id})
   ]);
   if(lr.error)throw lr.error;if(fr.error)throw fr.error;if(mr.error)throw mr.error;
   setLeads((lr.data||[]).map((r:any)=>({id:r.id,name:r.name,company:r.company||"",email:r.email||"",phone:r.phone||"",source:r.source||"Manual",status:r.status,value:Number(r.estimated_value)||0,notes:r.notes||"",date:dateLabel(r.created_at),createdBy:r.created_by})));
   setFollowUps(fr.data||[]);setMembers(mr.data||[]);
   const {data:ar,error:ae}=await supabase.from("lead_activities").select("id,lead_id,kind,body,created_at,actor_id").eq("workspace_id",id).order("created_at",{ascending:false}).limit(30);
   if(ae)throw ae;setActivities(ar||[]);
  }catch(e:any){setError(e.message||"Could not load your workspace.");}
  finally{setLoading(false);}
 }
 useEffect(()=>{
  if(!supabase){setLoading(false);return;}
  const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
   setUser(session?.user??null);
   if(event==="SIGNED_OUT"||!session?.user){
    setWorkspaceId(null);setLeads([]);setFollowUps([]);setMembers([]);setActivities([]);setLoading(false);
    return;
   }
   // Load only when a session is first restored or a user signs in.
   // TOKEN_REFRESHED fires during normal API activity and must not reset the dashboard.
   if(event==="INITIAL_SESSION"||event==="SIGNED_IN"){
    window.setTimeout(()=>void loadWorkspace(session.user),0);
   }
  });
  return()=>subscription.unsubscribe();
 },[]);
 async function authenticate(e:FormEvent){e.preventDefault();if(!supabase)return;setBusy(true);setError("");setNotice("");const r=mode==="signup"?await supabase.auth.signUp({email,password}):await supabase.auth.signInWithPassword({email,password});if(r.error)setError(r.error.message);else if(mode==="signup"&&!r.data.session)setNotice("Account created. Confirm your email, then sign in.");setBusy(false);}
 async function logActivity(leadId:string,kind:string,body:string){if(!supabase||!workspaceId||!user)return;const {error:e}=await supabase.from("lead_activities").insert({workspace_id:workspaceId,lead_id:leadId,actor_id:user.id,kind,body});if(e)throw e;const {data}=await supabase.from("lead_activities").select("id,lead_id,kind,body,created_at,actor_id").eq("lead_id",leadId).order("created_at",{ascending:false}).limit(30);setActivities(data||[]);}
 async function addLead(e:FormEvent){e.preventDefault();if(!supabase||!workspaceId||!user||!newLead.name.trim())return;setBusy(true);setError("");try{const {data,error:e2}=await supabase.from("leads").insert({workspace_id:workspaceId,created_by:user.id,name:newLead.name.trim(),company:newLead.company.trim()||null,email:newLead.email.trim()||null,phone:newLead.phone.trim()||null,source:newLead.source,status:"New",estimated_value:Number(newLead.value)||0}).select("*").single();if(e2)throw e2;const l:Lead={id:data.id,name:data.name,company:data.company||"",email:data.email||"",phone:data.phone||"",source:data.source,status:data.status,value:Number(data.estimated_value)||0,notes:data.notes||"",date:"Today",createdBy:user.id};setLeads(p=>[l,...p]);await logActivity(l.id,"created","Lead created");setShowAdd(false);setNewLead({name:"",company:"",email:"",phone:"",value:"",source:"Manual"});}catch(e:any){setError(e.message);}finally{setBusy(false);}}
 async function updateLead(patch:Partial<Lead>){if(!supabase||!selected)return;setBusy(true);setError("");try{const dbPatch:any={};if(patch.status)dbPatch.status=patch.status;if(patch.name!==undefined)dbPatch.name=patch.name;if(patch.company!==undefined)dbPatch.company=patch.company;if(patch.email!==undefined)dbPatch.email=patch.email;if(patch.phone!==undefined)dbPatch.phone=patch.phone;if(patch.value!==undefined)dbPatch.estimated_value=patch.value;if(patch.notes!==undefined)dbPatch.notes=patch.notes;dbPatch.updated_at=new Date().toISOString();const {error:e}=await supabase.from("leads").update(dbPatch).eq("id",selected.id);if(e)throw e;const next={...selected,...patch};setSelected(next);setLeads(p=>p.map(x=>x.id===selected.id?next:x));if(patch.status)await logActivity(selected.id,"status","Status changed to "+patch.status);else await logActivity(selected.id,"updated","Lead details updated");}catch(e:any){setError(e.message);}finally{setBusy(false);}}
 useEffect(()=>{
  if(!touchDrag)return;
  const movePointer=(event:PointerEvent)=>{
   setTouchDrag(current=>{
    if(!current)return null;
    const distance=Math.hypot(event.clientX-current.startX,event.clientY-current.startY);
    return {...current,x:event.clientX,y:event.clientY,active:current.active||distance>8};
   });
  };
  const finishTouchDrag=(event:PointerEvent)=>{
   const current=touchDrag;
   if(current.active){
    const target=document.elementFromPoint(event.clientX,event.clientY) as HTMLElement|null;
    const column=target?.closest<HTMLElement>("[data-drop-stage]");
    const destination=column?.dataset.dropStage as Status|undefined;
    if(destination&&destination!==current.from){
     suppressCardClick.current=true;
     void moveLead(current.id,destination);
     window.setTimeout(()=>{suppressCardClick.current=false;},350);
    }
   }
   setTouchDrag(null);
  };
  const cancelTouchDrag=()=>setTouchDrag(null);
  window.addEventListener("pointermove",movePointer,{passive:true});
  window.addEventListener("pointerup",finishTouchDrag);
  window.addEventListener("pointercancel",cancelTouchDrag);
  return()=>{window.removeEventListener("pointermove",movePointer);window.removeEventListener("pointerup",finishTouchDrag);window.removeEventListener("pointercancel",cancelTouchDrag);};
 },[touchDrag]);
 async function moveLead(id:string,status:Status){
  const lead=leads.find(x=>x.id===id);
  if(!supabase||!lead||lead.status===status)return;
  setError("");setNotice("");
  // Update the UI immediately; roll back if the database rejects the move.
  setLeads(p=>p.map(x=>x.id===id?{...x,status}:x));
  if(selected?.id===id)setSelected({...selected,status});
  const {error:e}=await supabase.from("leads").update({status,updated_at:new Date().toISOString()}).eq("id",id);
  if(e){
   setLeads(p=>p.map(x=>x.id===id?{...x,status:lead.status}:x));
   if(selected?.id===id)setSelected({...selected,status:lead.status});
   setError("Couldn't move this lead: "+e.message);
   return;
  }
  // Activity history is secondary: its failure must not undo or interrupt a successful move.
  try{await logActivity(id,"status","Status changed to "+status);}
  catch(e:any){setNotice("Stage updated. Activity history couldn't be refreshed: "+(e?.message||"unknown error"));}
 }
 async function addFollowUp(e:FormEvent){e.preventDefault();if(!supabase||!workspaceId||!user)return;setBusy(true);try{const {data,error:e2}=await supabase.from("follow_ups").insert({workspace_id:workspaceId,lead_id:followForm.lead_id,title:followForm.title,due_at:new Date(followForm.due_at).toISOString(),assigned_to:user.id}).select("*").single();if(e2)throw e2;setFollowUps(p=>[...p,data].sort((a,b)=>a.due_at.localeCompare(b.due_at)));await logActivity(followForm.lead_id,"follow_up","Follow-up scheduled: "+followForm.title);setShowFollowUp(false);setFollowForm({lead_id:"",title:"",due_at:""});}catch(e:any){setError(e.message);}finally{setBusy(false);}}
 async function toggleFollowUp(f:FollowUp){const completed=f.completed_at?null:new Date().toISOString();const {error:e}=await supabase!.from("follow_ups").update({completed_at:completed}).eq("id",f.id);if(e){setError(e.message);return;}setFollowUps(p=>p.map(x=>x.id===f.id?{...x,completed_at:completed}:x));}
 async function inviteMember(e:FormEvent){e.preventDefault();if(!supabase||!workspaceId)return;setBusy(true);setError("");try{const {data,error:e2}=await supabase.rpc("create_workspace_invitation",{target_workspace:workspaceId,target_email:inviteEmail,target_role:inviteRole});if(e2)throw e2;const link=window.location.origin+"/?invite="+data;setInviteLink(link);await navigator.clipboard?.writeText(link);setInviteEmail("");}catch(e:any){setError(e.message);}finally{setBusy(false);}}
 const filtered=useMemo(()=>leads.filter(l=>(filter==="All leads"||l.status===filter)&&[l.name,l.company,l.email,l.source].join(" ").toLowerCase().includes(query.toLowerCase())),[leads,filter,query]);
 const won=leads.filter(l=>l.status==="Won"),lost=leads.filter(l=>l.status==="Lost"),open=leads.filter(l=>!["Won","Lost"].includes(l.status));
 const revenue=won.reduce((s,l)=>s+l.value,0),pipeline=open.reduce((s,l)=>s+l.value,0),conversion=leads.length?Math.round(won.length/leads.length*100):0;
 const overdue=followUps.filter(f=>!f.completed_at&&new Date(f.due_at)<new Date());
 function exportCsv(){const rows=[["Name","Company","Email","Phone","Source","Status","Value"],...leads.map(l=>[l.name,l.company,l.email,l.phone,l.source,l.status,String(l.value)])];const csv=rows.map(r=>r.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(",")).join("\n");const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.download="lumvik-leads.csv";a.click();URL.revokeObjectURL(a.href);}
 if(!supabase)return <div className="auth-screen"><div className="auth-card"><div className="brand-mark">L</div><p className="eyebrow">LUMVIK LEADS</p><h1>Connect your workspace</h1><p className="auth-copy">Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel, then redeploy.</p></div></div>;
 if(!user)return <div className="auth-screen"><form className="auth-card" onSubmit={authenticate}><div className="brand-mark">L</div><p className="eyebrow">LUMVIK LEADS</p><h1>{mode==="signin"?"Welcome back.":"Create your workspace."}</h1><p className="auth-copy">A clearer way to manage every opportunity.</p>{error&&<div className="error-banner">{error}</div>}{notice&&<div className="success-banner">{notice}</div>}<label>Email address<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@company.com"/></label><label>Password<input type="password" required minLength={6} value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 6 characters"/></label><button className="button primary auth-submit" disabled={busy}>{busy?<LoaderCircle className="spin" size={16}/>:null}{mode==="signin"?"Sign in":"Create account"}</button><p className="auth-switch">{mode==="signin"?"New to LUMVIK LEADS?":"Already have an account?"} <button type="button" onClick={()=>{setMode(mode==="signin"?"signup":"signin");setError("");setNotice("");}}>{mode==="signin"?"Create an account":"Sign in"}</button></p></form></div>;

 const nav:[typeof view,any, string][]=[["Overview",LayoutDashboard,"Overview"],["Pipeline",Target,"Pipeline"],["Leads",Users,"Leads"],["Follow-ups",CalendarClock,"Follow-ups"],["Analytics",TrendingUp,"Analytics"],["Team",Users,"Team"]];
 const draggedLead=touchDrag?leads.find(l=>l.id===touchDrag.id):null;
 return <div className="app-shell"><aside className="sidebar"><div className="brand"><div className="brand-mark">L</div><div><div className="brand-name">LUMVIK<span>®</span></div><div className="brand-sub">LEADS WORKSPACE</div></div></div><div className="workspace"><div className="workspace-icon">L</div><div className="workspace-copy"><strong>My Workspace</strong><span>Connected</span></div></div><div className="nav-label">WORKSPACE</div><nav className="nav">{nav.map(([v,Icon,label])=><button key={v} className={"nav-item "+(view===v?"active":"")} onClick={()=>setView(v)}><Icon size={17}/>{label}{v==="Leads"&&<span className="nav-count">{leads.length}</span>}{v==="Follow-ups"&&overdue.length>0&&<span className="nav-count">{overdue.length}</span>}</button>)}</nav><div className="sidebar-bottom"><div className="profile"><div className="avatar user-avatar">{(user.email||"U").slice(0,1).toUpperCase()}</div><div className="profile-info"><strong>{user.email}</strong><span>Workspace member</span></div><button className="signout" title="Sign out" onClick={()=>supabase.auth.signOut()}><LogOut size={16}/></button></div></div></aside>
 <main className="main"><header className="topbar"><div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><strong>{view}</strong></div><div className="top-actions"><span className="connected-label">● DATABASE CONNECTED</span><div className="avatar user-avatar small">{(user.email||"U").slice(0,1).toUpperCase()}</div></div></header>
 <div className="content"><div className="welcome-row"><div><div className="eyebrow"><span className="live-dot"/> YOUR BUSINESS AT A GLANCE</div><h1>{view==="Overview"?"Your leads, in one place.":view==="Pipeline"?"Move every deal forward.":view==="Leads"?"Every relationship, organized.":view==="Follow-ups"?"Never miss a follow-up.":view==="Analytics"?"Know what drives growth.":"Build your team."} <span className="wave">✳</span></h1><p className="subheading">Track every enquiry and opportunity across your business.</p></div><div className="welcome-actions"><button className="button secondary" onClick={exportCsv}><ArrowDownToLine size={16}/> Export</button><button className="button primary" onClick={()=>setShowAdd(true)}><Plus size={17}/> Add lead</button></div></div>
 {error&&<div className="error-banner">{error}</div>}{notice&&<div className="success-banner">{notice}</div>}
 {loading?<div className="loading-panel"><LoaderCircle className="spin" size={20}/> Loading your workspace…</div>:<>
 {(view==="Overview"||view==="Analytics")&&<><section className="metrics"><Metric icon={<Users size={17}/>} label="Total leads" value={String(leads.length)}/><Metric icon={<CircleDollarSign size={17}/>} label="Open pipeline" value={money(pipeline)}/><Metric icon={<TrendingUp size={17}/>} label="Won revenue" value={money(revenue)}/><Metric icon={<Target size={17}/>} label="Conversion rate" value={conversion+"%"}/></section>
 <section className="analytics-grid"><div className="panel"><div className="panel-head"><div><h2>Pipeline overview</h2><p>Lead distribution by stage</p></div></div><div className="stage-summary">{stages.map(s=>{const count=leads.filter(l=>l.status===s).length;return <div className="stage-summary-row" key={s}><span className={"stage-dot dot-"+stageClass(s)}/><span>{s}</span><strong>{count}</strong><div className="summary-track"><i style={{width:(leads.length?count/leads.length*100:0)+"%"}}/></div></div>})}</div></div><div className="panel"><div className="panel-head"><div><h2>Follow-up health</h2><p>Tasks that need attention</p></div></div><div className="health-number">{overdue.length}<span> overdue</span></div><p className="muted-copy">{followUps.filter(f=>!f.completed_at).length} open tasks · {followUps.filter(f=>f.completed_at).length} completed</p><button className="text-button" onClick={()=>setView("Follow-ups")}>View follow-ups <ExternalLink size={13}/></button></div></section>
 <section className="panel recent-panel"><div className="panel-head"><div><h2>Recent leads</h2><p>Your latest opportunities</p></div><button className="text-button" onClick={()=>setView("Leads")}>View all <ExternalLink size={13}/></button></div><LeadTable leads={leads.slice(0,6)} onSelect={setSelected}/></section></>}
 {view==="Pipeline"&&<section className="kanban">{stages.map(s=><div className={"kanban-column "+(touchDrag&&leads.some(l=>l.id===touchDrag.id)&&touchDrag.from!==s?"touch-drop-target":"")} key={s} data-drop-stage={s} onDragOver={e=>e.preventDefault()} onDrop={e=>{const id=e.dataTransfer.getData("text/plain");if(id)void moveLead(id,s);}}><div className="kanban-head"><span className={"stage-dot dot-"+stageClass(s)}/><strong>{s}</strong><span>{leads.filter(l=>l.status===s).length}</span></div>{leads.filter(l=>l.status===s).map(l=><div className={"deal-card "+(touchDrag?.id===l.id?"touch-dragging":"")} key={l.id} draggable onPointerDown={e=>{if((e.pointerType==="touch"||e.pointerType==="pen")&&!(e.target as HTMLElement).closest("select,button,input,textarea")){e.preventDefault();setTouchDrag({id:l.id,from:l.status,startX:e.clientX,startY:e.clientY,x:e.clientX,y:e.clientY,active:false});}}} onDragStart={e=>e.dataTransfer.setData("text/plain",l.id)} onClick={()=>{if(suppressCardClick.current){suppressCardClick.current=false;return;}setSelected(l);}} style={{touchAction:"none",userSelect:"none"}}><div className="deal-card-top"><span>{l.company||"Individual"}</span><GripVertical size={14}/></div><strong>{l.name}</strong><span className="deal-email">{l.email||"No email added"}</span><div className="deal-card-foot"><b>{money(l.value)}</b><span>{l.source}</span></div><label className="stage-move-control" onClick={e=>e.stopPropagation()}><span>Move to</span><select aria-label={"Move "+l.name+" to stage"} value={l.status} onChange={e=>{e.stopPropagation();void moveLead(l.id,e.target.value as Status);}} onMouseDown={e=>e.stopPropagation()}>{stages.map(stage=><option key={stage} value={stage}>{stage}</option>)}</select></label></div>)}{leads.filter(l=>l.status===s).length===0&&<div className="kanban-empty">Drop a lead here</div>}</div>)}</section>}
 {view==="Leads"&&<section className="panel leads-panel"><div className="panel-head leads-heading"><div><h2>All leads</h2><p>Click a lead to view and edit its profile.</p></div><span className="sync-pill">Live database</span></div><div className="table-toolbar"><div className="tabs"><button className={filter==="All leads"?"tab active-tab":"tab"} onClick={()=>setFilter("All leads")}>All leads <span>{leads.length}</span></button>{stages.map(s=><button key={s} className={filter===s?"tab active-tab":"tab"} onClick={()=>setFilter(s)}>{s}</button>)}</div><div className="table-tools"><label className="table-search"><Search size={15}/><input placeholder="Search leads..." value={query} onChange={e=>setQuery(e.target.value)}/></label></div></div><LeadTable leads={filtered} onSelect={setSelected}/><div className="table-footer">Showing <strong>{filtered.length}</strong> of <strong>{leads.length}</strong> leads</div></section>}
 {view==="Follow-ups"&&<section className="panel"><div className="panel-head"><div><h2>Follow-up tasks</h2><p>Stay on top of every customer conversation.</p></div><button className="button primary" onClick={()=>{setFollowForm({lead_id:leads[0]?.id||"",title:"",due_at:""});setShowFollowUp(true);}} disabled={!leads.length}><Plus size={15}/> Schedule follow-up</button></div><div className="follow-list">{followUps.map(f=>{const l=leads.find(x=>x.id===f.lead_id);return <div className={"follow-row "+(f.completed_at?"is-complete":"")} key={f.id}><button className="task-check" onClick={()=>void toggleFollowUp(f)}>{f.completed_at?<Check size={14}/>:null}</button><div className="follow-main"><strong>{f.title}</strong><span>{l?.name||"Lead"} · {l?.company||""}</span></div><span className={"due-label "+(!f.completed_at&&new Date(f.due_at)<new Date()?"is-overdue":"")}>{f.completed_at?"Completed":dateLabel(f.due_at)}</span></div>})}{followUps.length===0&&<div className="empty-state">No follow-ups yet. Schedule your first reminder.</div>}</div></section>}
 {view==="Team"&&<section className="panel"><div className="panel-head"><div><h2>Workspace members</h2><p>Invite teammates to collaborate on your leads.</p></div></div><form className="invite-form" onSubmit={inviteMember}><input type="email" required placeholder="teammate@company.com" value={inviteEmail} onChange={e=>setInviteEmail(e.target.value)}/><select value={inviteRole} onChange={e=>setInviteRole(e.target.value)}><option value="member">Member</option><option value="admin">Admin</option></select><button className="button primary" disabled={busy}><Mail size={15}/> Create invite link</button></form>{inviteLink&&<div className="invite-result"><div><strong>Invitation link created</strong><span>Share this link with {inviteEmail||"your teammate"}. They must sign in with the invited email.</span><code>{inviteLink}</code></div><button className="button secondary" onClick={()=>navigator.clipboard?.writeText(inviteLink)}><Copy size={14}/> Copy link</button></div>}<div className="member-list">{members.map(m=><div className="member-row" key={m.user_id}><div className="avatar avatar-violet">{(m.email||"U").slice(0,1).toUpperCase()}</div><div className="member-info"><strong>{m.email||m.user_id}</strong><span>Joined {dateLabel(m.joined_at)}</span></div><span className="role-pill">{m.role}</span></div>)}</div></section>}
 </>}
 <footer className="footer"><span>© 2026 LUMVIK LEADS</span><span>Built for businesses that move forward ✳</span><span>Phase 1</span></footer></div></main>
 {touchDrag?.active&&draggedLead&&<div className="drag-preview" style={{left:touchDrag.x+18,top:touchDrag.y+18}}><span>{draggedLead.company||"Individual"}</span><strong>{draggedLead.name}</strong><small>{draggedLead.email||"No email added"}</small><b>{money(draggedLead.value)}</b></div>}
 {showAdd&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowAdd(false)}}><form className="modal" onSubmit={addLead}><div className="modal-head"><div><span className="eyebrow">NEW OPPORTUNITY</span><h2>Add a lead</h2><p>This lead will be saved to your workspace.</p></div><button type="button" className="icon-btn" onClick={()=>setShowAdd(false)}><X size={18}/></button></div><label>Full name<input required autoFocus value={newLead.name} onChange={e=>setNewLead({...newLead,name:e.target.value})} placeholder="Alex Morgan"/></label><label>Company<input value={newLead.company} onChange={e=>setNewLead({...newLead,company:e.target.value})} placeholder="Company name"/></label><label>Email<input type="email" value={newLead.email} onChange={e=>setNewLead({...newLead,email:e.target.value})} placeholder="alex@company.com"/></label><label>Phone<input value={newLead.phone} onChange={e=>setNewLead({...newLead,phone:e.target.value})} placeholder="+91..."/></label><label>Estimated deal value (INR)<input type="number" min="0" value={newLead.value} onChange={e=>setNewLead({...newLead,value:e.target.value})} placeholder="5000"/></label><label>Lead source<select value={newLead.source} onChange={e=>setNewLead({...newLead,source:e.target.value})}><option>Manual</option><option>Website</option><option>Referral</option><option>Social media</option><option>Advertisement</option><option>Other</option></select></label><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setShowAdd(false)}>Cancel</button><button className="button primary" disabled={busy}>{busy?"Saving…":"Create lead"}</button></div></form></div>}
 {showFollowUp&&<div className="modal-backdrop"><form className="modal" onSubmit={addFollowUp}><div className="modal-head"><div><span className="eyebrow">REMINDER</span><h2>Schedule follow-up</h2></div><button type="button" className="icon-btn" onClick={()=>setShowFollowUp(false)}><X size={18}/></button></div><label>Lead<select required value={followForm.lead_id} onChange={e=>setFollowForm({...followForm,lead_id:e.target.value})}>{leads.map(l=><option key={l.id} value={l.id}>{l.name} — {l.company}</option>)}</select></label><label>Task<input required value={followForm.title} onChange={e=>setFollowForm({...followForm,title:e.target.value})} placeholder="Call to discuss proposal"/></label><label>Due date and time<input type="datetime-local" required value={followForm.due_at} onChange={e=>setFollowForm({...followForm,due_at:e.target.value})}/></label><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setShowFollowUp(false)}>Cancel</button><button className="button primary" disabled={busy}>Save reminder</button></div></form></div>}
 {selected&&<LeadProfile lead={selected} activities={activities} busy={busy} onClose={()=>{setSelected(null);setNote("");}} onSave={updateLead} note={note} setNote={setNote} onAddNote={async()=>{if(!note.trim())return;try{await logActivity(selected.id,"note",note.trim());setNote("");}catch(e:any){setError(e.message);}}}/>}
 </div>;
}

function Metric({icon,label,value}:{icon:React.ReactNode;label:string;value:string}){return <div className="metric-card"><div className="metric-top"><span className="metric-icon">{icon}</span></div><div className="metric-label">{label}</div><div className="metric-value">{value}</div><div className="metric-foot"><span className="metric-note">Synced from your workspace</span></div></div>;}
function LeadTable({leads,onSelect}:{leads:Lead[];onSelect:(l:Lead)=>void}){return <div className="table-wrap"><table><thead><tr><th>LEAD</th><th>STATUS</th><th>SOURCE</th><th>EST. VALUE</th><th>DATE ADDED</th></tr></thead><tbody>{leads.map(l=><tr key={l.id} onClick={()=>onSelect(l)} className="clickable-row"><td><div className="lead-person"><div className="avatar avatar-violet">{l.name.split(" ").map(x=>x[0]).join("").slice(0,2).toUpperCase()}</div><div><strong>{l.name}</strong><span>{l.company||l.email||"—"}</span></div></div></td><td><span className={"status status-"+stageClass(l.status)}><i/>{l.status}</span></td><td className="muted-cell">{l.source}</td><td className="value-cell">{money(l.value)}</td><td className="muted-cell">{l.date}</td></tr>)}</tbody></table>{leads.length===0&&<div className="empty-state">No leads found.</div>}</div>;}
function LeadProfile({lead,activities,busy,onClose,onSave,note,setNote,onAddNote}:{lead:Lead;activities:ActivityItem[];busy:boolean;onClose:()=>void;onSave:(p:Partial<Lead>)=>void;note:string;setNote:(s:string)=>void;onAddNote:()=>void}){const [form,setForm]=useState(lead);useEffect(()=>setForm(lead),[lead]);const copyTemplate=(text:string)=>{void navigator.clipboard?.writeText(text.replaceAll("{{name}}",lead.name));};return <div className="modal-backdrop profile-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div className="profile-modal"><div className="modal-head"><div><span className="eyebrow">LEAD PROFILE</span><h2>{lead.name}</h2><p>{lead.company||"Individual contact"}</p></div><button className="icon-btn" onClick={onClose}><X size={18}/></button></div><div className="profile-grid"><div className="profile-fields"><label>Name<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label><label>Company<input value={form.company} onChange={e=>setForm({...form,company:e.target.value})}/></label><label>Email<input value={form.email} onChange={e=>setForm({...form,email:e.target.value})}/></label><label>Phone<input value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></label><label>Deal value (INR)<input type="number" min="0" value={form.value} onChange={e=>setForm({...form,value:Number(e.target.value)})}/></label><label>Stage<select value={form.status} onChange={e=>setForm({...form,status:e.target.value as Status})}>{stages.map(s=><option key={s}>{s}</option>)}</select></label><label className="full-field">Internal notes<textarea rows={3} value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})}/></label><button className="button primary" disabled={busy} onClick={()=>onSave(form)}>Save changes</button></div><div className="activity-column"><h3><Activity size={15}/> Activity history</h3><form className="note-form" onSubmit={e=>{e.preventDefault();onAddNote();}}><textarea rows={2} value={note} onChange={e=>setNote(e.target.value)} placeholder="Add an internal note..."/><button className="button secondary" disabled={!note.trim()}>Add note</button></form><section className="quick-templates"><div className="quick-templates-head"><div><h4>Follow-up templates</h4><p>Copy a ready-to-edit message. No AI or API credits required.</p></div><span>FREE</span></div><div className="quick-template-actions"><button type="button" onClick={()=>copyTemplate("Hi {{name}}, just checking in on my previous message. Let me know if you had a chance to review it. Happy to answer any questions.")}>Gentle check-in</button><button type="button" onClick={()=>copyTemplate("Hi {{name}}, I wanted to follow up on the proposal I shared. Is there anything you would like me to clarify or adjust?")}>Proposal follow-up</button><button type="button" onClick={()=>copyTemplate("Hi {{name}}, thanks for your time. Would you be available for a short call this week to discuss the next steps?")}>Book a call</button></div></section><div className="activity-list">{activities.filter(a=>a.lead_id===lead.id&&a.body).map(a=><div className="activity-item" key={a.id}><span className="activity-dot"/><div><strong>{a.kind==="note"?"Note added":a.kind==="status"?"Stage updated":a.kind==="created"?"Lead created":a.kind==="follow_up"?"Follow-up scheduled":"Details updated"}</strong><p>{a.body}</p><time>{new Date(a.created_at).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"})}</time></div></div>)}</div></div></div></div></div>;}
