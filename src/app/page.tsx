"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createClient, SupabaseClient, User } from "@supabase/supabase-js";
import TeamCenter from "@/components/TeamCenter";
import {
  Activity, ArrowDownToLine, Bell, CalendarClock, Check, ChevronDown, CircleDollarSign,
  ClipboardList, LayoutDashboard, LoaderCircle, LogOut, Mail, Plus, Search, Settings2,
  Target, TrendingUp, Users, X, GripVertical, ExternalLink, Copy, Clock3, PlugZap, MessageCircle, Settings, Sun, Moon
} from "lucide-react";

type Status = "New"|"Contacted"|"Qualified"|"Proposal Sent"|"Negotiation"|"Won"|"Lost";
type Lead = {id:string;name:string;company:string;email:string;phone:string;website:string;source:string;status:Status;value:number;notes:string;date:string;createdBy:string|null};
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
 const [displayName,setDisplayName]=useState(""),[needsName,setNeedsName]=useState(false),[showNameEditor,setShowNameEditor]=useState(false),[nameDraft,setNameDraft]=useState(""),[nameBusy,setNameBusy]=useState(false),[nameChangesRemaining,setNameChangesRemaining]=useState(2);
 const [leads,setLeads]=useState<Lead[]>([]),[followUps,setFollowUps]=useState<FollowUp[]>([]);
 const [members,setMembers]=useState<Member[]>([]),[activities,setActivities]=useState<ActivityItem[]>([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [pendingInvitation,setPendingInvitation]=useState(false);
 const [joinPending,setJoinPending]=useState(false);
 const [mode,setMode]=useState<"signin"|"signup">("signin"),[email,setEmail]=useState(""),[password,setPassword]=useState("");
 const [view,setView]=useState<"Overview"|"Inbox"|"Pipeline"|"Leads"|"Follow-ups"|"Analytics"|"Team"|"Automations"|"Integrations"|"Settings">("Overview");
 const [theme,setTheme]=useState<"dark"|"light">("light");
 useEffect(()=>{const saved=window.localStorage.getItem("lumvik-leads-theme");if(saved==="light"||saved==="dark")setTheme(saved);},[]);
 useEffect(()=>{setPendingInvitation(new URLSearchParams(window.location.search).has("invite"));},[]);
 useEffect(()=>{window.localStorage.setItem("lumvik-leads-theme",theme);},[theme]);
 const [filter,setFilter]=useState("All leads"),[query,setQuery]=useState("");
 const [showAdd,setShowAdd]=useState(false),[showFollowUp,setShowFollowUp]=useState(false);
 const [newLead,setNewLead]=useState({name:"",company:"",email:"",phone:"",website:"",value:"",source:"Manual"});
 const [selected,setSelected]=useState<Lead|null>(null),[note,setNote]=useState("");
 const [followForm,setFollowForm]=useState({lead_id:"",title:"",due_at:""});
 const [inviteEmail,setInviteEmail]=useState(""),[inviteRole,setInviteRole]=useState("member"),[inviteLink,setInviteLink]=useState("");
 const [integrationStatus,setIntegrationStatus]=useState<any>({});
 const [waConfig,setWaConfig]=useState({phoneNumberId:"",businessAccountId:"",accessToken:""});
 const [integrationBusy,setIntegrationBusy]=useState(false);
 const [touchDrag,setTouchDrag]=useState<{id:string;from:Status;startX:number;startY:number;x:number;y:number;active:boolean}|null>(null);
 const suppressCardClick=useRef(false);

 async function loadWorkspace(currentUser:User){
  if(!supabase)return;setLoading(true);setError("");setJoinPending(false);
  try{
   // Redeem the in-app invitation before profile onboarding can return early.
   // The SQL function is idempotent for the same signed-in account and token.
   const token=new URLSearchParams(window.location.search).get("invite");
   let invitationAccepted=!token;
   let invitedWorkspaceId:string|null=null;
   if(token){
    const {data:acceptedWorkspace,error:inviteError}=await supabase.rpc("accept_workspace_invitation",{invite_token:token});
    if(inviteError){
     setError("Invitation could not be accepted: "+inviteError.message);
     setLoading(false);
     return;
    }
    if(!acceptedWorkspace){
     setError("Invitation could not be accepted: no workspace was returned. Ask the Founder to create a new invitation.");
     setLoading(false);
     return;
    }
    invitationAccepted=true;
    invitedWorkspaceId=acceptedWorkspace as string;
    setNotice("Invitation link verified. Your join request is being checked.");
   }
   const {data:profile,error:profileError}=await supabase.from("user_profiles").select("display_name").eq("user_id",currentUser.id).maybeSingle();
   if(profileError)throw profileError;
   if(!profile){setNeedsName(true);setLoading(false);return;}
   setDisplayName(profile.display_name);setNameDraft(profile.display_name);setNeedsName(false);
   const {data:nameStatus,error:nameStatusError}=await supabase.rpc("get_my_display_name_status");
   if(nameStatusError)throw nameStatusError;
   setNameChangesRemaining(Number(nameStatus?.changes_remaining??0));
   if(currentUser.email?.toLowerCase()==="madhujana2009@gmail.com"){
    const {error:recoveryError}=await supabase.rpc("recover_original_founder");
    if(recoveryError)setError("Founder recovery was not completed: "+recoveryError.message);
   }
   let membershipsQuery=supabase.from("workspace_members").select("workspace_id").eq("user_id",currentUser.id);
   if(invitedWorkspaceId)membershipsQuery=membershipsQuery.eq("workspace_id",invitedWorkspaceId);
   const {data:memberships,error:memberError}=await membershipsQuery.limit(1);
   if(memberError)throw memberError;
   let id=memberships?.[0]?.workspace_id as string|undefined;
   if(!id&&token&&invitedWorkspaceId){setJoinPending(true);setLoading(false);return;}
   if(!id&&token&&!invitationAccepted){setLoading(false);return;}
   if(id&&invitedWorkspaceId){setJoinPending(false);setPendingInvitation(false);window.history.replaceState({}, "", window.location.pathname);}
   if(!id&&currentUser.email?.toLowerCase()==="madhujana2009@gmail.com"){setLoading(false);return;}
   if(!id){const {data:w,error:e}=await supabase.from("workspaces").insert({name:"My Workspace",owner_id:currentUser.id}).select("id").single();if(e)throw e;id=w.id;const {error:j}=await supabase.from("workspace_members").insert({workspace_id:id,user_id:currentUser.id,role:"owner"});if(j)throw j;}
   if(!id)throw new Error("Workspace could not be created or found.");
   setWorkspaceId(id);
   const [lr,fr,mr]=await Promise.all([
    supabase.from("leads").select("id,name,company,email,phone,source,status,estimated_value,notes,created_at,created_by").eq("workspace_id",id).order("created_at",{ascending:false}),
    supabase.from("follow_ups").select("id,lead_id,title,due_at,completed_at,assigned_to").eq("workspace_id",id).order("due_at",{ascending:true}),
    supabase.rpc("list_workspace_members",{target_workspace:id})
   ]);
   if(lr.error)throw lr.error;if(fr.error)throw fr.error;if(mr.error)throw mr.error;
   setLeads((lr.data||[]).map((r:any)=>({id:r.id,name:r.name,company:r.company||"",email:r.email||"",phone:r.phone||"",website:r.website||"",source:r.source||"Manual",status:r.status,value:Number(r.estimated_value)||0,notes:r.notes||"",date:dateLabel(r.created_at),createdBy:r.created_by})));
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
    setWorkspaceId(null);setLeads([]);setFollowUps([]);setMembers([]);setActivities([]);setJoinPending(false);setLoading(false);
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
 async function saveDisplayName(e:FormEvent){
  e.preventDefault();
  const next=nameDraft.trim();
  if(!/^\p{L}{2,32}$/u.test(next)){setError("Use 2–32 letters only. Spaces, periods, symbols and emoji aren't allowed.");return;}
  if(!supabase)return;
  setNameBusy(true);setError("");setNotice("");
  try{
   const {data,error:e2}=await supabase.rpc("set_my_display_name",{new_display_name:next});
   if(e2)throw e2;
   setDisplayName(data.display_name);setNameDraft(data.display_name);
   setNameChangesRemaining(Number(data.changes_remaining??0));
   setNeedsName(false);setShowNameEditor(false);
   if(needsName)await loadWorkspace(user!);
   else setNotice("Your display name has been updated.");
  }catch(e:any){setError(e.message||"Could not save your display name.");}
  finally{setNameBusy(false);}
 }
 async function authenticate(e:FormEvent){
  e.preventDefault();if(!supabase)return;
  setBusy(true);setError("");setNotice("");
  try{
   let result;
   if(mode==="signup"){
    const inviteToken=new URLSearchParams(window.location.search).get("invite");
    const configuredAppUrl=process.env.NEXT_PUBLIC_APP_URL?.trim();
    const redirectBase=configuredAppUrl||window.location.origin;
    const emailRedirectTo=new URL("/",redirectBase);
    if(inviteToken)emailRedirectTo.searchParams.set("invite",inviteToken);
    result=await supabase.auth.signUp({email,password,options:{emailRedirectTo:emailRedirectTo.toString()}});
   }else{
    result=await supabase.auth.signInWithPassword({email,password});
   }
   if(result.error)throw result.error;
   if(mode==="signup"&&!result.data.session){
    setNotice(new URLSearchParams(window.location.search).has("invite")
      ?"Account created. Confirm the email address using the link we sent. You will return to Lumvik Leads with your invitation and can submit your join request."
      :"Account created. Confirm your email, then sign in.");
   }
  }catch(e:any){setError(e.message||"Could not authenticate.");}
  finally{setBusy(false);}
 }
 async function logActivity(leadId:string,kind:string,body:string){if(!supabase||!workspaceId||!user)return;const {error:e}=await supabase.from("lead_activities").insert({workspace_id:workspaceId,lead_id:leadId,actor_id:user.id,kind,body});if(e)throw e;const {data}=await supabase.from("lead_activities").select("id,lead_id,kind,body,created_at,actor_id").eq("lead_id",leadId).order("created_at",{ascending:false}).limit(30);setActivities(data||[]);}
 async function addLead(e:FormEvent){e.preventDefault();if(!supabase||!workspaceId||!user||!newLead.name.trim())return;setBusy(true);setError("");try{const {data,error:e2}=await supabase.from("leads").insert({workspace_id:workspaceId,created_by:user.id,name:newLead.name.trim(),company:newLead.company.trim()||null,email:newLead.email.trim()||null,phone:newLead.phone.trim()||null,website:newLead.website.trim()||null,source:newLead.source,status:"New",estimated_value:Number(newLead.value)||0}).select("*").single();if(e2)throw e2;const l:Lead={id:data.id,name:data.name,company:data.company||"",email:data.email||"",phone:data.phone||"",website:data.website||"",source:data.source,status:data.status,value:Number(data.estimated_value)||0,notes:data.notes||"",date:"Today",createdBy:user.id};setLeads(p=>[l,...p]);await logActivity(l.id,"created","Lead created");setShowAdd(false);setNewLead({name:"",company:"",email:"",phone:"",website:"",value:"",source:"Manual"});}catch(e:any){setError(e.message);}finally{setBusy(false);}}
 async function updateLead(patch:Partial<Lead>){if(!supabase||!selected)return;setBusy(true);setError("");try{const dbPatch:any={};if(patch.status)dbPatch.status=patch.status;if(patch.name!==undefined)dbPatch.name=patch.name;if(patch.company!==undefined)dbPatch.company=patch.company;if(patch.email!==undefined)dbPatch.email=patch.email;if(patch.phone!==undefined)dbPatch.phone=patch.phone;if(patch.website!==undefined)dbPatch.website=patch.website;if(patch.value!==undefined)dbPatch.estimated_value=patch.value;if(patch.notes!==undefined)dbPatch.notes=patch.notes;dbPatch.updated_at=new Date().toISOString();const {error:e}=await supabase.from("leads").update(dbPatch).eq("id",selected.id);if(e)throw e;const next={...selected,...patch};setSelected(next);setLeads(p=>p.map(x=>x.id===selected.id?next:x));if(patch.status)await logActivity(selected.id,"status","Status changed to "+patch.status);else await logActivity(selected.id,"updated","Lead details updated");}catch(e:any){setError(e.message);}finally{setBusy(false);}}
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
 useEffect(()=>{if(!supabase||!workspaceId||!user)return;let active=true;(async()=>{try{const {data:{session}}=await supabase!.auth.getSession();if(!session)return;const response=await fetch("/api/integrations/status?workspaceId="+encodeURIComponent(workspaceId),{headers:{Authorization:"Bearer "+session.access_token},cache:"no-store"});const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not load integrations.");if(active)setIntegrationStatus(result);}catch(e:any){if(active)setError(e.message);}})();return()=>{active=false;};},[workspaceId,user]);
 async function connectGmail(){if(!supabase||!workspaceId)return;setIntegrationBusy(true);setError("");try{const {data:{session}}=await supabase.auth.getSession();if(!session)throw new Error("Sign in again to connect Gmail.");const response=await fetch("/api/integrations/gmail/start",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},body:JSON.stringify({workspaceId})});const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not start Google authorization.");window.location.href=result.url;}catch(e:any){setError(e.message);setIntegrationBusy(false);}}
 async function connectWhatsApp(){if(!supabase||!workspaceId)return;setIntegrationBusy(true);setError("");setNotice("");try{const {data:{session}}=await supabase.auth.getSession();if(!session)throw new Error("Sign in again to connect WhatsApp.");const response=await fetch("/api/integrations/whatsapp/connect",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},body:JSON.stringify({workspaceId,...waConfig})});const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not connect WhatsApp.");setIntegrationStatus((p:any)=>({...p,whatsapp:{connected:true,metadata:{display_phone_number:result.displayPhoneNumber,verified_name:result.verifiedName}}}));setWaConfig({phoneNumberId:"",businessAccountId:"",accessToken:""});setNotice("WhatsApp Business connected.");}catch(e:any){setError(e.message);}finally{setIntegrationBusy(false);}}
 const filtered=useMemo(()=>leads.filter(l=>(filter==="All leads"||l.status===filter)&&[l.name,l.company,l.email,l.source].join(" ").toLowerCase().includes(query.toLowerCase())),[leads,filter,query]);
 const won=leads.filter(l=>l.status==="Won"),lost=leads.filter(l=>l.status==="Lost"),open=leads.filter(l=>!["Won","Lost"].includes(l.status));
 const revenue=won.reduce((s,l)=>s+l.value,0),pipeline=open.reduce((s,l)=>s+l.value,0),conversion=leads.length?Math.round(won.length/leads.length*100):0;
 const overdue=followUps.filter(f=>!f.completed_at&&new Date(f.due_at)<new Date());
 function exportCsv(){const rows=[["Name","Company","Email","Phone","Source","Status","Value"],...leads.map(l=>[l.name,l.company,l.email,l.phone,l.source,l.status,String(l.value)])];const csv=rows.map(r=>r.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(",")).join("\n");const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.download="lumvik-leads.csv";a.click();URL.revokeObjectURL(a.href);}
 if(!supabase)return <div className="auth-screen"><div className="auth-card"><p className="eyebrow">LUMVIK LEADS</p><h1>Connect your workspace</h1><p className="auth-copy">Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel, then redeploy.</p></div></div>;
 if(user&&loading&&!workspaceId)return <div className="auth-screen"><section className="auth-card"><p className="eyebrow">LUMVIK LEADS</p><LoaderCircle className="spin" size={24}/><h1>Checking workspace access…</h1><p className="auth-copy">Please wait while we verify your invitation and membership.</p></section></div>;
 if(user&&pendingInvitation&&!workspaceId&&!loading&&!joinPending)return <div className="auth-screen"><section className="auth-card"><p className="eyebrow">LUMVIK LEADS</p><h1>Check your invitation</h1><p className="auth-copy">The invitation has not been accepted yet. Make sure you are signed in with the invited email and that the link has not expired or been revoked.</p>{error&&<div className="error-banner">{error}</div>}<button className="button primary auth-submit" type="button" onClick={()=>void loadWorkspace(user)}>Try again</button><button className="name-signout" type="button" onClick={()=>void supabase?.auth.signOut()}>Sign out to use another account</button></section></div>;
 if(user&&!needsName&&!workspaceId&&!loading&&user.email?.toLowerCase()==="madhujana2009@gmail.com")return <div className="auth-screen"><section className="auth-card"><p className="eyebrow">LUMVIK LEADS</p><h1>Founder account recovery</h1><p className="auth-copy">We could not confirm an existing Founder workspace membership for this account. No workspace was created and no data was changed.</p>{error&&<div className="error-banner">{error}</div>}<button className="name-signout" type="button" onClick={()=>void supabase?.auth.signOut()}>Sign out</button></section></div>;
 if(user&&needsName)return <div className="auth-screen"><form className="auth-card name-setup-card" onSubmit={saveDisplayName}><p className="eyebrow">LUMVIK LEADS</p><h1>What should we call you?</h1><p className="auth-copy">Add your display name to continue to your workspace. This will be shown to your teammates instead of your email address.</p>{error&&<div className="error-banner">{error}</div>}<label>Your name<input autoFocus type="text" required minLength={2} maxLength={32} pattern="[\\p{L}]{2,32}" value={nameDraft} onChange={e=>setNameDraft(e.target.value)} placeholder="Enter your name"/></label><p className="name-rules">Use letters only. No spaces, periods, symbols or emoji.</p><button className="button primary auth-submit" disabled={nameBusy||!nameDraft.trim()}>{nameBusy?<LoaderCircle className="spin" size={16}/>:null}Continue to Lead Manager</button><button type="button" className="name-signout" onClick={()=>supabase.auth.signOut()}>Sign out</button></form></div>;
 if(user&&joinPending)return <div className="auth-screen"><section className="auth-card join-pending-card"><p className="eyebrow">LUMVIK LEADS · TEAM ACCESS</p><div className="join-pending-icon"><Users size={24}/></div><h1>Request sent for approval.</h1><p className="auth-copy">Your invitation link was verified. A workspace administrator must approve your request before you can access the team, leads and departments.</p><div className="invitation-welcome"><strong>What happens next?</strong><span>The Founder, Co-founder or authorised team manager will review your request. Once approved, refresh this page to enter the workspace.</span></div>{error&&<div className="error-banner">{error}</div>}<button className="button primary auth-submit" type="button" onClick={()=>void loadWorkspace(user)}>Check approval status</button><button className="name-signout" type="button" onClick={()=>void supabase?.auth.signOut()}>Sign out</button></section></div>;
 if(!user)return <div className="auth-screen"><form className="auth-card" onSubmit={authenticate}><p className="eyebrow">LUMVIK LEADS</p>{pendingInvitation&&<div className="invitation-welcome"><strong>You have a workspace invitation</strong><span>Sign in or create an account with the invited email. We will check the link after authentication. Invitation links are single-use and can expire.</span></div>}<h1>{mode==="signin"?"Welcome back.":"Create your workspace."}</h1><p className="auth-copy">{pendingInvitation?"Sign in to continue to your invitation.":"A clearer way to manage every opportunity."}</p>{error&&<div className="error-banner">{error}</div>}{notice&&<div className="success-banner">{notice}</div>}<label>Email address<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@company.com"/></label><label>Password<input type="password" required minLength={6} value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 6 characters"/></label><button className="button primary auth-submit" disabled={busy}>{busy?<LoaderCircle className="spin" size={16}/>:null}{mode==="signin"?"Sign in":"Create account"}</button><p className="auth-switch">{mode==="signin"?"New to LUMVIK LEADS?":"Already have an account?"} <button type="button" onClick={()=>{setMode(mode==="signin"?"signup":"signin");setError("");setNotice("");}}>{mode==="signin"?"Create an account":"Sign in"}</button></p></form></div>;

 const nav:[typeof view,any, string][]=[["Overview",LayoutDashboard,"Overview"],["Inbox",Mail,"Inbox"],["Pipeline",Target,"Pipeline"],["Leads",Users,"Leads"],["Follow-ups",CalendarClock,"Follow-ups"],["Analytics",TrendingUp,"Analytics"],["Team",Users,"Team"],["Automations",Activity,"Automations"],["Integrations",PlugZap,"Integrations"],["Settings",Settings,"Settings"]];
 const draggedLead=touchDrag?leads.find(l=>l.id===touchDrag.id):null;
 return <div className={"app-shell "+(theme==="light"?"theme-light":"theme-dark")}><aside className="sidebar"><div className="brand"><span className="brand-name">LUMVIK <span>LEADS</span></span></div><div className="workspace"><div className="workspace-icon"><LayoutDashboard size={15}/></div><div className="workspace-copy"><strong>My Workspace</strong><span>Connected</span></div></div><div className="nav-label">WORKSPACE</div><nav className="nav">{nav.map(([v,Icon,label])=><button key={v} className={"nav-item "+(view===v?"active":"")} onClick={()=>setView(v)}><Icon size={17}/>{label}{v==="Leads"&&<span className="nav-count">{leads.length}</span>}{v==="Follow-ups"&&overdue.length>0&&<span className="nav-count">{overdue.length}</span>}</button>)}</nav><div className="sidebar-bottom"><div className="profile"><div className="avatar user-avatar">{(displayName||"U").slice(0,1).toUpperCase()}</div><div className="profile-info"><strong title={displayName}>{displayName}</strong><button type="button" className="change-name-link" onClick={()=>{setNameDraft(displayName);setError("");setShowNameEditor(true);}} disabled={nameChangesRemaining<=0}>Change name</button></div><button className="signout" title="Sign out" onClick={()=>supabase.auth.signOut()}><LogOut size={16}/></button></div></div></aside>
 {showNameEditor&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowNameEditor(false);}}><form className="modal name-edit-modal" onSubmit={saveDisplayName}><div className="modal-head"><div><span className="eyebrow">PROFILE</span><h2>Change display name</h2></div><button type="button" className="icon-btn" onClick={()=>setShowNameEditor(false)}><X size={18}/></button></div><label>New name<input autoFocus type="text" required minLength={2} maxLength={32} value={nameDraft} onChange={e=>setNameDraft(e.target.value)} placeholder="Enter your name"/></label><p className="name-rules">Letters only · No spaces, periods, symbols or emoji.</p><p className="name-limit">{nameChangesRemaining} name change{nameChangesRemaining===1?"":"s"} remaining in the current 14-day period.</p><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setShowNameEditor(false)}>Cancel</button><button className="button primary" disabled={nameBusy||nameChangesRemaining<=0}>{nameBusy?<LoaderCircle className="spin" size={16}/>:null}Save name</button></div></form></div>}
 <main className="main"><header className="topbar"><div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><strong>{view}</strong></div><div className="top-actions"><span className="connected-label">● DATABASE CONNECTED</span><div className="avatar user-avatar small">{(displayName||"U").slice(0,1).toUpperCase()}</div></div></header>
 <div className="content"><div className="welcome-row"><div><div className="eyebrow"><span className="live-dot"/> YOUR BUSINESS AT A GLANCE</div><h1>{view==="Overview"?"Your leads, in one place.":view==="Inbox"?"Conversations, in context.":view==="Automations"?"Build workflows visually.":view==="Pipeline"?"Move every deal forward.":view==="Leads"?"Every relationship, organized.":view==="Follow-ups"?"Never miss a follow-up.":view==="Analytics"?"Know what drives growth.":view==="Integrations"?"Connect the conversations that matter.":view==="Settings"?"Make your workspace feel right.":"Build your team."} <span className="wave">✳</span></h1><p className="subheading">Track every enquiry and opportunity across your business.</p></div><div className="welcome-actions"><button className="button secondary" onClick={exportCsv}><ArrowDownToLine size={16}/> Export</button><button className="button primary" onClick={()=>setShowAdd(true)}><Plus size={17}/> Add lead</button></div></div>
 {error&&<div className="error-banner">{error}</div>}{notice&&<div className="success-banner">{notice}</div>}
 {loading?<div className="loading-panel"><LoaderCircle className="spin" size={20}/> Loading your workspace…</div>:<>
 {(view==="Overview"||view==="Analytics")&&<><section className="metrics"><Metric icon={<Users size={17}/>} label="Total leads" value={String(leads.length)}/><Metric icon={<CircleDollarSign size={17}/>} label="Open pipeline" value={money(pipeline)}/><Metric icon={<TrendingUp size={17}/>} label="Won revenue" value={money(revenue)}/><Metric icon={<Target size={17}/>} label="Conversion rate" value={conversion+"%"}/></section>
 <section className="analytics-grid"><div className="panel"><div className="panel-head"><div><h2>Pipeline overview</h2><p>Lead distribution by stage</p></div></div><div className="stage-summary">{stages.map(s=>{const count=leads.filter(l=>l.status===s).length;return <div className="stage-summary-row" key={s}><span className={"stage-dot dot-"+stageClass(s)}/><span>{s}</span><strong>{count}</strong><div className="summary-track"><i style={{width:(leads.length?count/leads.length*100:0)+"%"}}/></div></div>})}</div></div><div className="panel"><div className="panel-head"><div><h2>Follow-up health</h2><p>Tasks that need attention</p></div></div><div className="health-number">{overdue.length}<span> overdue</span></div><p className="muted-copy">{followUps.filter(f=>!f.completed_at).length} open tasks · {followUps.filter(f=>f.completed_at).length} completed</p><button className="text-button" onClick={()=>setView("Follow-ups")}>View follow-ups <ExternalLink size={13}/></button></div></section>
 <section className="panel recent-panel"><div className="panel-head"><div><h2>Recent leads</h2><p>Your latest opportunities</p></div><button className="text-button" onClick={()=>setView("Leads")}>View all <ExternalLink size={13}/></button></div><LeadTable leads={leads.slice(0,6)} onSelect={setSelected}/></section></>}
 {view==="Inbox"&&<section className="panel"><div className="panel-head"><div><h2>Lead inbox</h2><p>Recent conversations connected to your leads.</p></div><button className="button secondary" onClick={()=>setView("Integrations")}><PlugZap size={14}/> Manage integrations</button></div><div className="inbox-list">{leads.filter(l=>l.email||l.phone).map(l=><button className="inbox-row" key={l.id} onClick={()=>setSelected(l)}><span className="inbox-avatar">{l.name.slice(0,1).toUpperCase()}</span><span className="inbox-person"><strong>{l.name}</strong><small>{l.company||l.email||l.phone}</small><em>Open this lead to view its Gmail and WhatsApp conversation history</em></span><span className="inbox-stage">{l.status}</span><ChevronDown size={15}/></button>)}{leads.filter(l=>l.email||l.phone).length===0&&<div className="empty-state">Add leads with email addresses or phone numbers to see their conversations here.</div>}</div></section>}
 {view==="Automations"&&<WorkflowEditor leads={leads} workspaceId={workspaceId} supabase={supabase} gmailConnected={!!integrationStatus.gmail?.connected}/> }
 {view==="Pipeline"&&<section className="kanban">{stages.map(s=><div className={"kanban-column "+(touchDrag&&leads.some(l=>l.id===touchDrag.id)&&touchDrag.from!==s?"touch-drop-target":"")} key={s} data-drop-stage={s} onDragOver={e=>e.preventDefault()} onDrop={e=>{const id=e.dataTransfer.getData("text/plain");if(id)void moveLead(id,s);}}><div className="kanban-head"><span className={"stage-dot dot-"+stageClass(s)}/><strong>{s}</strong><span>{leads.filter(l=>l.status===s).length}</span></div>{leads.filter(l=>l.status===s).map(l=><div className={"deal-card "+(touchDrag?.id===l.id?"touch-dragging":"")} key={l.id} draggable onPointerDown={e=>{if((e.pointerType==="touch"||e.pointerType==="pen")&&!(e.target as HTMLElement).closest("select,button,input,textarea")){e.preventDefault();setTouchDrag({id:l.id,from:l.status,startX:e.clientX,startY:e.clientY,x:e.clientX,y:e.clientY,active:false});}}} onDragStart={e=>e.dataTransfer.setData("text/plain",l.id)} onClick={()=>{if(suppressCardClick.current){suppressCardClick.current=false;return;}setSelected(l);}} style={{touchAction:"none",userSelect:"none"}}><div className="deal-card-top"><span>{l.company||"Individual"}</span><GripVertical size={14}/></div><strong>{l.name}</strong><span className="deal-email">{l.email||"No email added"}</span><div className="deal-card-foot"><b>{money(l.value)}</b><span>{l.source}</span></div><label className="stage-move-control" onClick={e=>e.stopPropagation()}><span>Move to</span><select aria-label={"Move "+l.name+" to stage"} value={l.status} onChange={e=>{e.stopPropagation();void moveLead(l.id,e.target.value as Status);}} onMouseDown={e=>e.stopPropagation()}>{stages.map(stage=><option key={stage} value={stage}>{stage}</option>)}</select></label></div>)}{leads.filter(l=>l.status===s).length===0&&<div className="kanban-empty">Drop a lead here</div>}</div>)}</section>}
 {view==="Leads"&&<section className="panel leads-panel"><div className="panel-head leads-heading"><div><h2>All leads</h2><p>Click a lead to view and edit its profile.</p></div><span className="sync-pill">Live database</span></div><div className="table-toolbar"><div className="tabs"><button className={filter==="All leads"?"tab active-tab":"tab"} onClick={()=>setFilter("All leads")}>All leads <span>{leads.length}</span></button>{stages.map(s=><button key={s} className={filter===s?"tab active-tab":"tab"} onClick={()=>setFilter(s)}>{s}</button>)}</div><div className="table-tools"><label className="table-search"><Search size={15}/><input placeholder="Search leads..." value={query} onChange={e=>setQuery(e.target.value)}/></label></div></div><LeadTable leads={filtered} onSelect={setSelected}/><div className="table-footer">Showing <strong>{filtered.length}</strong> of <strong>{leads.length}</strong> leads</div></section>}
 {view==="Follow-ups"&&<section className="panel"><div className="panel-head"><div><h2>Follow-up tasks</h2><p>Stay on top of every customer conversation.</p></div><button className="button primary" onClick={()=>{setFollowForm({lead_id:leads[0]?.id||"",title:"",due_at:""});setShowFollowUp(true);}} disabled={!leads.length}><Plus size={15}/> Schedule follow-up</button></div><div className="follow-list">{followUps.map(f=>{const l=leads.find(x=>x.id===f.lead_id);return <div className={"follow-row "+(f.completed_at?"is-complete":"")} key={f.id}><button className="task-check" onClick={()=>void toggleFollowUp(f)}>{f.completed_at?<Check size={14}/>:null}</button><div className="follow-main"><strong>{f.title}</strong><span>{l?.name||"Lead"} · {l?.company||""}</span></div><span className={"due-label "+(!f.completed_at&&new Date(f.due_at)<new Date()?"is-overdue":"")}>{f.completed_at?"Completed":dateLabel(f.due_at)}</span></div>})}{followUps.length===0&&<div className="empty-state">No follow-ups yet. Schedule your first reminder.</div>}</div></section>}
 {view==="Team"&&<TeamCenter workspaceId={workspaceId!} user={user} supabase={supabase}/>}{view==="Settings"&&<section className="settings-layout"><div className="panel settings-intro"><div className="settings-icon"><Settings size={19}/></div><div><h2>Workspace settings</h2><p>Personalise your LUMVIK LEADS experience. Your appearance preference is saved on this device.</p></div></div><div className="panel settings-section"><div className="settings-section-head"><div><h2>Appearance</h2><p>Choose how your workspace looks.</p></div><span className="settings-tag">PERSONAL</span></div><div className="theme-options"><button className={"theme-option "+(theme==="light"?"selected":"")} onClick={()=>setTheme("light")}><span className="theme-preview light-preview"><i/><i/><i/></span><span><strong>Light</strong><small>Bright surfaces and dark text</small></span><span className="theme-radio">{theme==="light"&&<Check size={13}/>}</span></button><button className={"theme-option "+(theme==="dark"?"selected":"")} onClick={()=>setTheme("dark")}><span className="theme-preview dark-preview"><i/><i/><i/></span><span><strong>Dark</strong><small>Low-light charcoal workspace</small></span><span className="theme-radio">{theme==="dark"&&<Check size={13}/>}</span></button></div></div><div className="panel settings-section"><div className="settings-section-head"><div><h2>Workspace details</h2><p>Account and workspace information.</p></div></div><div className="settings-detail"><span>Signed in as</span><strong>{user.email}</strong></div><div className="settings-detail"><span>Workspace</span><strong>My Workspace</strong></div><div className="settings-detail"><span>Data storage</span><strong className="settings-status"><i/> Supabase connected</strong></div></div></section>}
 {view==="Integrations"&&<section className="integrations-grid"><div className="panel integration-card"><div className="integration-card-head"><div className="integration-icon gmail-icon"><Mail size={20}/></div><div><h2>Gmail</h2><p>Connect your inbox to customer leads.</p></div><span className={"integration-state "+(integrationStatus.gmail?.connected?"is-connected":"")}>{integrationStatus.gmail?.connected?"Connected":"Not connected"}</span></div><ul><li>Find recent emails using a lead email address</li><li>Create drafts directly in your Gmail account</li><li>Access includes reading, creating drafts and sending emails</li></ul>{integrationStatus.gmail?.connected&&<p className="integration-account">Connected as {integrationStatus.gmail.metadata?.email||"Google account"}</p>}<button className="button primary" onClick={()=>void connectGmail()} disabled={integrationBusy}><PlugZap size={15}/>{integrationStatus.gmail?.connected?"Reconnect Gmail":"Connect Gmail"}</button><p className="integration-hint">To enable automated sending, reconnect once after this update and approve Gmail send access.</p></div><div className="panel integration-card"><div className="integration-card-head"><div className="integration-icon whatsapp-icon"><MessageCircle size={20}/></div><div><h2>WhatsApp Business</h2><p>Connect your official business phone number.</p></div><span className={"integration-state "+(integrationStatus.whatsapp?.connected?"is-connected":"")}>{integrationStatus.whatsapp?.connected?"Connected":"Not connected"}</span></div><ul><li>Receive messages through a Meta webhook</li><li>Send approved customer replies from your workspace</li><li>Uses the official WhatsApp Business Platform</li></ul>{integrationStatus.whatsapp?.connected&&<p className="integration-account">Connected number: {integrationStatus.whatsapp.metadata?.display_phone_number||"Verified WhatsApp number"}</p>}<div className="integration-form"><label>Phone Number ID<input value={waConfig.phoneNumberId} onChange={e=>setWaConfig({...waConfig,phoneNumberId:e.target.value})} placeholder="Meta phone number ID"/></label><label>WhatsApp Business Account ID <span>(optional)</span><input value={waConfig.businessAccountId} onChange={e=>setWaConfig({...waConfig,businessAccountId:e.target.value})} placeholder="WABA ID"/></label><label>Permanent access token<input type="password" autoComplete="off" value={waConfig.accessToken} onChange={e=>setWaConfig({...waConfig,accessToken:e.target.value})} placeholder="Paste Meta access token"/></label></div><button className="button primary" onClick={()=>void connectWhatsApp()} disabled={integrationBusy||!waConfig.phoneNumberId||!waConfig.accessToken}><PlugZap size={15}/>{integrationStatus.whatsapp?.connected?"Update WhatsApp connection":"Connect WhatsApp"}</button><p className="integration-hint">Webhook URL: <code>{typeof window!=="undefined"?window.location.origin:"https://your-domain.com"}/api/integrations/whatsapp/webhook</code></p></div></section> }
 </>}
 <footer className="footer"><span>© 2026 LUMVIK LEADS</span><span>Built for businesses that move forward ✳</span><span>Phase 1</span></footer></div></main>
 {touchDrag?.active&&draggedLead&&<div className="drag-preview" style={{left:touchDrag.x+18,top:touchDrag.y+18}}><span>{draggedLead.company||"Individual"}</span><strong>{draggedLead.name}</strong><small>{draggedLead.email||"No email added"}</small><b>{money(draggedLead.value)}</b></div>}
 {showAdd&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowAdd(false)}}><form className="modal" onSubmit={addLead}><div className="modal-head"><div><span className="eyebrow">NEW OPPORTUNITY</span><h2>Add a lead</h2><p>This lead will be saved to your workspace.</p></div><button type="button" className="icon-btn" onClick={()=>setShowAdd(false)}><X size={18}/></button></div><label>Full name<input required autoFocus value={newLead.name} onChange={e=>setNewLead({...newLead,name:e.target.value})} placeholder="Alex Morgan"/></label><label>Company<input value={newLead.company} onChange={e=>setNewLead({...newLead,company:e.target.value})} placeholder="Company name"/></label><label>Email<input type="email" value={newLead.email} onChange={e=>setNewLead({...newLead,email:e.target.value})} placeholder="alex@company.com"/></label><label>Phone<input value={newLead.phone} onChange={e=>setNewLead({...newLead,phone:e.target.value})} placeholder="+91..."/></label><label>Website <span className="optional-field">(optional)</span><input type="url" value={newLead.website} onChange={e=>setNewLead({...newLead,website:e.target.value})} placeholder="https://example.com"/></label><label>Estimated deal value (INR)<input type="number" min="0" value={newLead.value} onChange={e=>setNewLead({...newLead,value:e.target.value})} placeholder="5000"/></label><label>Lead source<select value={newLead.source} onChange={e=>setNewLead({...newLead,source:e.target.value})}><option>Manual</option><option>Website</option><option>Referral</option><option>Social media</option><option>Advertisement</option><option>Other</option></select></label><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setShowAdd(false)}>Cancel</button><button className="button primary" disabled={busy}>{busy?"Saving…":"Create lead"}</button></div></form></div>}
 {showFollowUp&&<div className="modal-backdrop"><form className="modal" onSubmit={addFollowUp}><div className="modal-head"><div><span className="eyebrow">REMINDER</span><h2>Schedule follow-up</h2></div><button type="button" className="icon-btn" onClick={()=>setShowFollowUp(false)}><X size={18}/></button></div><label>Lead<select required value={followForm.lead_id} onChange={e=>setFollowForm({...followForm,lead_id:e.target.value})}>{leads.map(l=><option key={l.id} value={l.id}>{l.name} — {l.company}</option>)}</select></label><label>Task<input required value={followForm.title} onChange={e=>setFollowForm({...followForm,title:e.target.value})} placeholder="Call to discuss proposal"/></label><label>Due date and time<input type="datetime-local" required value={followForm.due_at} onChange={e=>setFollowForm({...followForm,due_at:e.target.value})}/></label><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setShowFollowUp(false)}>Cancel</button><button className="button primary" disabled={busy}>Save reminder</button></div></form></div>}
 {selected&&<LeadProfile lead={selected} activities={activities} busy={busy} workspaceId={workspaceId} supabase={supabase} onClose={()=>{setSelected(null);setNote("");}} onSave={updateLead} note={note} setNote={setNote} onAddNote={async()=>{if(!note.trim())return;try{await logActivity(selected.id,"note",note.trim());setNote("");}catch(e:any){setError(e.message);}}}/>}
 </div>;
}


type FlowNodeType="trigger"|"condition"|"action"|"data";
type FlowNode={id:string;type:FlowNodeType;title:string;detail:string;x:number;y:number;config:string;presetKey?:string;emailSubject?:string;emailBody?:string};
type FlowEdge={id:string;from:string;to:string};
type FlowPreset={key:string;type:FlowNodeType;title:string;detail:string;config:string;group:string;emailSubject?:string;emailBody?:string};
const flowPresets:FlowPreset[]=[
 {key:"lead-context",type:"data",group:"Lead data",title:"Lead profile data",detail:"Make the current lead's saved details available to later blocks",config:"Available fields: name, company, email, phone, website, source, status, value, notes, created date. Add this near the start of the flow."},
 {key:"lead-created",type:"trigger",group:"Triggers",title:"New lead created",detail:"A lead is added to the workspace",config:"Event: Lead created"},
 {key:"stage-change",type:"trigger",group:"Triggers",title:"Lead stage changed",detail:"A lead moves to another pipeline stage",config:"Event: Stage changed · Choose stages"},
 {key:"form-submit",type:"trigger",group:"Triggers",title:"Form submitted",detail:"A public lead form receives a response",config:"Form: Select a form"},
 {key:"email-received",type:"trigger",group:"Triggers",title:"Email received",detail:"A matching email arrives in Gmail",config:"Mailbox: Connected Gmail · Match: Configure"},
 {key:"task-due",type:"trigger",group:"Triggers",title:"Task due",detail:"A follow-up reaches its due date",config:"Timing: At due time"},
 {key:"lead-inactive",type:"trigger",group:"Triggers",title:"Lead inactive",detail:"No activity has been recorded for a period",config:"Inactivity: 3 days"},
 {key:"field-match",type:"condition",group:"Conditions",title:"Field matches",detail:"Compare a lead field with a value",config:"Field: Source · Operator: Equals · Value: Website"},
 {key:"deal-value",type:"condition",group:"Conditions",title:"Deal value",detail:"Check the estimated deal amount",config:"Field: Deal value · Operator: Greater than · Value: 0"},
 {key:"stage-is",type:"condition",group:"Conditions",title:"Pipeline stage check",detail:"Continue only for selected stages",config:"Stage: Qualified"},
 {key:"has-email",type:"condition",group:"Conditions",title:"Email address exists",detail:"Check whether an email is available",config:"Field: Email · Is not empty"},
 {key:"missing-email",type:"condition",group:"Conditions",title:"Lead has no email address",detail:"Take this path when the lead email field is empty",config:"Check: Email address · Condition: Is empty"},
 {key:"missing-website",type:"condition",group:"Conditions",title:"Lead has no website",detail:"Take this path when no website has been saved",config:"Check: Website · Condition: Is empty"},
 {key:"missing-phone",type:"condition",group:"Conditions",title:"Lead has no phone number",detail:"Take this path when the phone field is empty",config:"Check: Phone number · Condition: Is empty"},
 {key:"missing-company",type:"condition",group:"Conditions",title:"Lead has no company name",detail:"Take this path when the company field is empty",config:"Check: Company name · Condition: Is empty"},
 {key:"missing-notes",type:"condition",group:"Conditions",title:"Lead has no notes",detail:"Take this path when the lead has no notes yet",config:"Check: Notes · Condition: Is empty"},
 {key:"missing-source",type:"condition",group:"Conditions",title:"Lead has no source",detail:"Take this path when the lead source is blank",config:"Check: Lead source · Condition: Is empty"},
 {key:"no-deal-value",type:"condition",group:"Conditions",title:"Lead has no deal value",detail:"Take this path when the estimated value is zero or blank",config:"Check: Deal value · Condition: Is zero or empty"},
 {key:"no-owner",type:"condition",group:"Conditions",title:"Lead has no assigned teammate",detail:"Take this path when nobody owns the lead",config:"Check: Assigned teammate · Condition: Is empty"},
 {key:"owner-is",type:"condition",group:"Conditions",title:"Assigned teammate check",detail:"Check the assigned teammate",config:"Owner: Select teammate"},
 {key:"contains-text",type:"condition",group:"Conditions",title:"Text contains",detail:"Match words in a field or message",config:"Field: Notes · Contains: Configure phrase"},
 {key:"create-task",type:"action",group:"Actions",title:"Create follow-up task",detail:"Add a task with an owner and due date",config:"Task: Follow up · Due: 1 day · Owner: Lead owner"},
 {key:"assign-owner",type:"action",group:"Actions",title:"Assign lead owner",detail:"Assign the lead to a teammate",config:"Assignee: Select teammate"},
 {key:"change-stage",type:"action",group:"Actions",title:"Move lead to pipeline stage",detail:"Move the lead to another stage",config:"Stage: Contacted"},
 {key:"send-email",type:"action",group:"Actions",title:"Send personalized email",detail:"Compose an email using details from the lead profile",config:"To: /email · Subject: Hello /name · Body: Write your message",emailSubject:"Hello /name",emailBody:"Hi /name,\n\nI noticed /nameofbusiness and wanted to reach out.\n\nYou can learn more here: /website\n\nBest regards"},
 {key:"whatsapp-draft",type:"action",group:"Actions",title:"Prepare WhatsApp message",detail:"Create a message draft for the lead",config:"Recipient: /phone · Message: Configure · Review before sending"},
 {key:"add-note",type:"action",group:"Actions",title:"Add note to lead profile",detail:"Append a note to the lead timeline",config:"Note: Configure note text"},
 {key:"notify-team",type:"action",group:"Actions",title:"Notify workspace teammate",detail:"Create an in-app team notification",config:"Recipient: Lead owner · Message: Configure"},
 {key:"wait",type:"action",group:"Actions",title:"Wait before next step",detail:"Pause the workflow for a set duration",config:"Delay: 1 day"},
 {key:"webhook",type:"action",group:"Actions",title:"Send data to webhook",detail:"Send an event to an external service",config:"URL: Configure securely · Method: POST"}
];
const starterNodes:FlowNode[]=[
 {id:"start",type:"trigger",title:"New lead created",detail:"When a lead enters your workspace",x:420,y:70,config:"Trigger: New lead created"},
 {id:"check",type:"condition",title:"Lead source is website",detail:"Check the lead source",x:420,y:260,config:"Field: Source · Equals: Website"},
 {id:"follow",type:"action",title:"Create follow-up task",detail:"Schedule a first response",x:420,y:470,config:"Task: Contact new website lead · Due: 1 day"}
];
type FlowPage={id:number;name:string;nodes:FlowNode[];edges:FlowEdge[]};
const makeStarterNodes=():FlowNode[]=>[
 {id:"start",type:"trigger",title:"New lead created",detail:"When a lead enters your workspace",x:420,y:70,config:"Event: Lead created",presetKey:"lead-created"},
 {id:"lead-data",type:"data",title:"Lead profile data",detail:"Expose saved lead details to this workflow",x:420,y:250,config:"Available fields: name, company, email, phone, website, source, status, value, notes, created date",presetKey:"lead-context"},
 {id:"check",type:"condition",title:"Website lead check",detail:"Only continue for website enquiries",x:420,y:430,config:"Field: Source · Operator: Equals · Value: Website",presetKey:"field-match"},
 {id:"follow",type:"action",title:"Create follow-up task",detail:"Schedule a first response",x:420,y:620,config:"Task: Contact new website lead · Due: 1 day",presetKey:"create-task"}
];
const makePages=():FlowPage[]=>Array.from({length:10},(_,i)=>({id:i+1,name:"Flow "+(i+1),nodes:i===0?makeStarterNodes():[],edges:i===0?[{id:"e1",from:"start",to:"lead-data"},{id:"e2",from:"lead-data",to:"check"},{id:"e3",from:"check",to:"follow"}]:[]}));
const mergeFields=[
 {token:"/name",desc:"Lead's full name"},{token:"/nameofbusiness",desc:"Business or company name"},{token:"/email",desc:"Lead's email address"},{token:"/phone",desc:"Lead's phone number"},{token:"/website",desc:"Lead website (optional; blank if not provided)"},{token:"/source",desc:"Where the lead came from"},{token:"/status",desc:"Current pipeline stage"},{token:"/value",desc:"Estimated deal value"},{token:"/notes",desc:"Lead notes"}
];
function WorkflowEditor({leads,workspaceId,supabase,gmailConnected}:{leads:Lead[];workspaceId:string|null;supabase:SupabaseClient|null;gmailConnected:boolean}){
 const [pages,setPages]=useState<FlowPage[]>(makePages);
 const [activePage,setActivePage]=useState(1);
 const [selected,setSelected]=useState("start"),[zoom,setZoom]=useState(1),[connecting,setConnecting]=useState<string|null>(null),[message,setMessage]=useState(""),[dragging,setDragging]=useState<{id:string;dx:number;dy:number}|null>(null);
 const [pan,setPan]=useState({x:0,y:0});
 const pointers=useRef<Map<number,{x:number;y:number}>>(new Map());
 const gesture=useRef<{mode:"pan"|"pinch";startX:number;startY:number;panX:number;panY:number;distance:number;zoom:number;midX:number;midY:number}|null>(null);
 const [storageReady,setStorageReady]=useState(false),[blockSearch,setBlockSearch]=useState("");
 const [isFullscreen,setIsFullscreen]=useState(false);
 const workflowShellRef=useRef<HTMLElement|null>(null);
 function toggleWorkflowFullscreen(){
  if(isFullscreen){if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{});setIsFullscreen(false);return;}
  setIsFullscreen(true);
  const shell=workflowShellRef.current as (HTMLElement&{webkitRequestFullscreen?:()=>Promise<void>|void})|null;
  if(shell?.requestFullscreen){void shell.requestFullscreen().catch(()=>{});}
  else if(shell?.webkitRequestFullscreen){void Promise.resolve(shell.webkitRequestFullscreen()).catch(()=>{});}
 }
 useEffect(()=>{const sync=()=>{if(!document.fullscreenElement)setIsFullscreen(false);};document.addEventListener("fullscreenchange",sync);return()=>document.removeEventListener("fullscreenchange",sync);},[]);
 useEffect(()=>{if(!isFullscreen)return;const previous=document.body.style.overflow;document.body.style.overflow="hidden";return()=>{document.body.style.overflow=previous;};},[isFullscreen]);
  const [selectedLeadIds,setSelectedLeadIds]=useState<string[]>([]),[runBusy,setRunBusy]=useState(false),[runResults,setRunResults]=useState<any[]>([]);
 const page=pages.find(p=>p.id===activePage)||pages[0];
 const nodes=page.nodes,edges=page.edges;
 const selectedNode=nodes.find(n=>n.id===selected)||null;
 function updatePage(updater:(p:FlowPage)=>FlowPage){setPages(all=>all.map(p=>p.id===activePage?updater(p):p));}
 function setNodes(updater:FlowNode[]|((p:FlowNode[])=>FlowNode[])){updatePage(p=>({...p,nodes:typeof updater==="function"?updater(p.nodes):updater}));}
 function setEdges(updater:FlowEdge[]|((p:FlowEdge[])=>FlowEdge[])){updatePage(p=>({...p,edges:typeof updater==="function"?updater(p.edges):updater}));}
 useEffect(()=>{try{const saved=localStorage.getItem("lumvik-flow-pages-v2");if(saved){const parsed=JSON.parse(saved);if(Array.isArray(parsed)&&parsed.length===10)setPages(parsed);}else{const oldNodes=localStorage.getItem("lumvik-flow-nodes"),oldEdges=localStorage.getItem("lumvik-flow-edges");if(oldNodes){const migrated=makePages();migrated[0].nodes=JSON.parse(oldNodes);migrated[0].edges=oldEdges?JSON.parse(oldEdges):[];setPages(migrated);}}}catch{}setStorageReady(true);},[]);
 useEffect(()=>{if(storageReady)localStorage.setItem("lumvik-flow-pages-v2",JSON.stringify(pages));},[pages,storageReady]);
 useEffect(()=>{setSelected("");setConnecting(null);setZoom(1);setPan({x:0,y:0});},[activePage]);
 useEffect(()=>{if(!dragging)return;const move=(e:PointerEvent)=>setNodes(ns=>ns.map(n=>n.id===dragging.id?{...n,x:Math.max(0,(e.clientX-pan.x)/zoom-dragging.dx),y:Math.max(0,(e.clientY-pan.y)/zoom-dragging.dy)}:n));const up=()=>setDragging(null);window.addEventListener("pointermove",move);window.addEventListener("pointerup",up);return()=>{window.removeEventListener("pointermove",move);window.removeEventListener("pointerup",up);};},[dragging,zoom,pan,activePage]);
 function zoomAt(next:number,clientX:number,clientY:number){
  const bounded=Math.max(.35,Math.min(2.5,next));
  const el=document.querySelector(".workflow-canvas-scroll") as HTMLDivElement|null;
  if(!el)return;
  const rect=el.getBoundingClientRect();
  const localX=clientX-rect.left,localY=clientY-rect.top;
  const worldX=(localX-pan.x)/zoom,worldY=(localY-pan.y)/zoom;
  setPan({x:localX-worldX*bounded,y:localY-worldY*bounded});setZoom(bounded);
 }
 function handleCanvasPointerDown(e:React.PointerEvent<HTMLDivElement>){
  const isTouch=e.pointerType==="touch";
  const isBlank=!(e.target as HTMLElement).closest(".flow-node");
  if(!isTouch&&!isBlank)return;
  if(isTouch||isBlank){
   e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);
   pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
   const pts=[...pointers.current.values()];
   if(pts.length===1){gesture.current={mode:"pan",startX:e.clientX,startY:e.clientY,panX:pan.x,panY:pan.y,distance:0,zoom,midX:0,midY:0};}
   else if(pts.length===2){
    setDragging(null);
    const a=pts[0],b=pts[1],midX=(a.x+b.x)/2,midY=(a.y+b.y)/2;
    gesture.current={mode:"pinch",startX:0,startY:0,panX:pan.x,panY:pan.y,distance:Math.hypot(a.x-b.x,a.y-b.y),zoom,midX,midY};
   }
  }
 }
 function handleCanvasPointerMove(e:React.PointerEvent<HTMLDivElement>){
  if(!pointers.current.has(e.pointerId))return;
  pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
  const pts=[...pointers.current.values()],g=gesture.current;if(!g)return;
  if(pts.length>=2&&g.mode==="pinch"){
   const a=pts[0],b=pts[1],distance=Math.hypot(a.x-b.x,a.y-b.y),midX=(a.x+b.x)/2,midY=(a.y+b.y)/2;
   const el=e.currentTarget,rect=el.getBoundingClientRect(),localX=g.midX-rect.left,localY=g.midY-rect.top;
   const next=Math.max(.35,Math.min(2.5,g.zoom*(distance/Math.max(1,g.distance))));
   const worldX=(localX-g.panX)/g.zoom,worldY=(localY-g.panY)/g.zoom;
   setZoom(next);setPan({x:localX-worldX*next+(midX-g.midX),y:localY-worldY*next+(midY-g.midY)});
  }else if(pts.length===1&&g.mode==="pan"){
   setPan({x:g.panX+(e.clientX-g.startX),y:g.panY+(e.clientY-g.startY)});
  }
 }
 function handleCanvasPointerUp(e:React.PointerEvent<HTMLDivElement>){
  pointers.current.delete(e.pointerId);
  const remaining=[...pointers.current.values()];
  if(remaining.length===1){const p=remaining[0];gesture.current={mode:"pan",startX:p.x,startY:p.y,panX:pan.x,panY:pan.y,distance:0,zoom,midX:0,midY:0};}
  else gesture.current=null;
 }
 function handleCanvasWheel(e:React.WheelEvent<HTMLDivElement>){
  e.preventDefault();
  const factor=Math.exp(-e.deltaY*0.0015);
  zoomAt(zoom*factor,e.clientX,e.clientY);
 }
 function addNode(preset:FlowPreset){const n:FlowNode={id:"node-"+Date.now()+"-"+Math.floor(Math.random()*1000),type:preset.type,title:preset.title,detail:preset.detail,x:220+Math.random()*260,y:160+Math.random()*220,config:preset.config,presetKey:preset.key,emailSubject:preset.emailSubject,emailBody:preset.emailBody};setNodes(p=>[...p,n]);setSelected(n.id);setMessage(preset.title+" added to "+page.name+".");}
 function dropNode(e:React.DragEvent){e.preventDefault();const key=e.dataTransfer.getData("application/lumvik-preset");const preset=flowPresets.find(x=>x.key===key);if(!preset)return;const r=e.currentTarget.getBoundingClientRect();const n:FlowNode={id:"node-"+Date.now()+"-"+Math.floor(Math.random()*1000),type:preset.type,title:preset.title,detail:preset.detail,x:(e.clientX-r.left-pan.x)/zoom-105,y:(e.clientY-r.top-pan.y)/zoom-40,config:preset.config,presetKey:preset.key,emailSubject:preset.emailSubject,emailBody:preset.emailBody};setNodes(p=>[...p,n]);setSelected(n.id);}
 function connect(id:string){if(!connecting){setConnecting(id);setMessage("Now select the input port on another block.");return;}if(connecting===id){setConnecting(null);return;}if(edges.some(e=>e.from===connecting&&e.to===id)){setMessage("Those blocks are already connected.");setConnecting(null);return;}setEdges(p=>[...p,{id:"edge-"+Date.now(),from:connecting,to:id}]);setConnecting(null);setMessage("Connection added.");}
 function patchSelected(patch:Partial<FlowNode>){if(!selectedNode)return;setNodes(all=>all.map(n=>n.id===selectedNode.id?{...n,...patch}:n));}
 function testFlow(){const triggers=nodes.filter(n=>n.type==="trigger").length;const actions=nodes.filter(n=>n.type==="action").length;if(!triggers||!actions){setMessage("Add at least one trigger and one action before testing.");return;}setMessage("Visual check passed for "+page.name+": "+nodes.length+" blocks and "+edges.length+" connections. Live sending still requires the automation execution service.");}
  async function runEmailAutomation(){
   const emailNode=nodes.find(n=>n.presetKey==="send-email");
   if(!emailNode){setMessage("Add a Send personalized email block and configure its subject and message first.");return;}
   if(!gmailConnected){setMessage("Connect or reconnect Gmail with send permission in Integrations first.");return;}
   if(!workspaceId||!supabase||!selectedLeadIds.length){setMessage("Select at least one lead to run this email step.");return;}
   const targets=leads.filter(l=>selectedLeadIds.includes(l.id));
   const eligible=targets.filter(l=>l.email&&/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(l.email));
   if(!eligible.length){setMessage("No selected leads have a valid email address. Missing email leads will be skipped.");return;}
   if(!window.confirm("Send this personalized email to "+eligible.length+" lead(s) now? Leads without a valid email will be skipped. This cannot be undone."))return;
   setRunBusy(true);setRunResults([]);setMessage("Sending personalized emails…");
   try{
    const {data:{session}}=await supabase.auth.getSession();if(!session)throw new Error("Sign in again before running this automation.");
    const response=await fetch("/api/automations/run-email",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},body:JSON.stringify({workspaceId,leadIds:selectedLeadIds,subject:emailNode.emailSubject||"",message:emailNode.emailBody||"",confirmSend:true})});
    const result=await response.json();if(!response.ok)throw new Error(result.error||"Automation run failed.");
    setRunResults(result.results||[]);setMessage("Run complete: "+result.sent+" sent · "+result.skipped+" skipped · "+result.failed+" failed.");
   }catch(e:any){setMessage(e.message||"Could not run this automation.");}
   finally{setRunBusy(false);}
  }
 return <section ref={workflowShellRef} className={"workflow-shell"+(isFullscreen?" workflow-fullscreen":"")}>
 <div className="workflow-toolbar"><div><span className="workflow-kicker">WORKFLOW BUILDER · 10 INDEPENDENT FLOWS</span><h2>{page.name}</h2><p>Each page has its own blocks, connections and saved layout.</p></div><div className="workflow-actions"><span className="workflow-save"><i/> Saved on this device</span><button className="button secondary" onClick={()=>{setNodes(makeStarterNodes());setEdges([{id:"e1",from:"start",to:"lead-data"},{id:"e2",from:"lead-data",to:"check"},{id:"e3",from:"check",to:"follow"}]);setSelected("start");setMessage("Starter flow restored on this page.");}}>Reset page</button><button className="button secondary workflow-fullscreen-toggle" type="button" onClick={toggleWorkflowFullscreen} aria-label={isFullscreen?"Exit full screen":"Enter full screen"}>{isFullscreen?"Exit full screen":"Full screen"}</button><button className="button primary" onClick={testFlow}><Activity size={14}/> Check flow</button></div></div>
 <div className="automation-run-panel"><div className="automation-run-head"><div><strong>RUN EMAIL STEP</strong><p>Select the leads for this run. Personalization uses each lead's saved profile data.</p></div><span className={gmailConnected?"automation-connected":"automation-disconnected"}>{gmailConnected?"Gmail connected":"Reconnect Gmail for sending"}</span></div><div className="automation-run-controls"><button className="text-button" type="button" onClick={()=>setSelectedLeadIds(leads.filter(l=>l.email).map(l=>l.id))}>Select leads with email</button><button className="text-button" type="button" onClick={()=>setSelectedLeadIds([])}>Clear selection</button><span>{selectedLeadIds.length} selected · {selectedLeadIds.filter(id=>leads.some(l=>l.id===id&&l.email)).length} with email</span></div><div className="automation-lead-picker">{leads.map(l=><label key={l.id}><input type="checkbox" checked={selectedLeadIds.includes(l.id)} onChange={e=>setSelectedLeadIds(p=>e.target.checked?[...p,l.id]:p.filter(id=>id!==l.id))}/><span><strong>{l.name}</strong><small>{l.email||"No email — will be skipped"}</small></span></label>)}{leads.length===0&&<small>No leads in this workspace yet.</small>}</div><div className="automation-run-foot"><small>Emails are sent from the connected Gmail account. Each lead receives their own personalized message.</small><button className="button primary" type="button" disabled={runBusy||!selectedLeadIds.length||!gmailConnected} onClick={()=>void runEmailAutomation()}>{runBusy?"Sending…":"Send to selected leads"}</button></div>{runResults.length>0&&<div className="automation-run-results">{runResults.map(r=><div key={r.leadId}><strong>{r.name}</strong><span className={"run-"+r.status}>{r.status.toUpperCase()}</span><small>{r.reason||r.email}{r.missingFields?.length?" · Missing: "+r.missingFields.join(", "):""}</small></div>)}</div>}</div><div className="flow-page-tabs" role="tablist" aria-label="Automation pages">{pages.map(p=><button key={p.id} className={activePage===p.id?"active":""} onClick={()=>setActivePage(p.id)}>{String(p.id).padStart(2,"0")}</button>)}</div>
 <div className="workflow-workspace"><aside className="workflow-library"><div className="workflow-side-title">BLOCK LIBRARY</div><p>Build a flow in simple steps: choose when it starts, add checks, then choose what happens.</p><label className="block-search"><Search size={13}/><input placeholder={"Search "+flowPresets.length+" blocks..."} value={blockSearch} onChange={e=>setBlockSearch(e.target.value)}/></label>{(["Lead data","Triggers","Conditions","Actions"]).map(group=><div className="block-group" key={group}><div className="block-group-title">{group==="Conditions"?"IF / CHECK":group==="Triggers"?"START WHEN":group==="Actions"?"THEN DO THIS":group.toUpperCase()}<span>{flowPresets.filter(p=>p.group===group).length}</span></div>{group==="Conditions"&&<p className="block-group-help">Use these checks to split a flow depending on what information a lead has.</p>}{flowPresets.filter(p=>p.group===group&&(p.title+" "+p.detail).toLowerCase().includes(blockSearch.toLowerCase())).map(p=><button key={p.key} className={"library-block "+p.type} draggable onDragStart={e=>e.dataTransfer.setData("application/lumvik-preset",p.key)} onClick={()=>addNode(p)}><span className="library-symbol">{p.type==="trigger"?"⚡":p.type==="condition"?"◇":p.type==="data"?"▤":"↗"}</span><span><strong>{p.title}</strong><small>{p.detail}</small></span><Plus size={13}/></button>)}</div>)}<div className="workflow-side-title node-help-title">HOW TO CONNECT</div><p className="workflow-help">Select a block's right-hand port, then select another block's left-hand port. Add Lead profile data near the beginning so later steps can use merge fields.</p></aside>
 <div className="workflow-canvas-wrap"><div className="canvas-controls"><button onClick={()=>zoomAt(zoom-.1,window.innerWidth/2,window.innerHeight/2)} aria-label="Zoom out">−</button><span>{Math.round(zoom*100)}%</span><button onClick={()=>zoomAt(zoom+.1,window.innerWidth/2,window.innerHeight/2)} aria-label="Zoom in">+</button><button onClick={()=>{setZoom(1);setPan({x:0,y:0});}} title="Reset view">⌖</button></div><div className="workflow-canvas-scroll" onPointerDown={handleCanvasPointerDown} onPointerMove={handleCanvasPointerMove} onPointerUp={handleCanvasPointerUp} onPointerCancel={handleCanvasPointerUp} onWheel={handleCanvasWheel}><div className="workflow-canvas" onDragOver={e=>e.preventDefault()} onDrop={dropNode} style={{transform:"translate("+pan.x+"px, "+pan.y+"px) scale("+zoom+")",transformOrigin:"top left"}}><svg className="workflow-wires" width="1800" height="1200">{edges.map(edge=>{const a=nodes.find(n=>n.id===edge.from),b=nodes.find(n=>n.id===edge.to);if(!a||!b)return null;const x1=a.x+210,y1=a.y+82,x2=b.x,y2=b.y+82;return <path key={edge.id} d={"M "+x1+" "+y1+" C "+(x1+65)+" "+y1+", "+(x2-65)+" "+y2+", "+x2+" "+y2} fill="none" stroke="#777" strokeWidth="2.4" strokeLinecap="round"/>;})}</svg>{nodes.map(n=><article key={n.id} className={"flow-node "+n.type+(selected===n.id?" selected":"")} style={{left:n.x,top:n.y}} onClick={()=>setSelected(n.id)}><div className="flow-node-head" onPointerDown={e=>{if((e.target as HTMLElement).closest("button"))return;if(e.pointerType==="touch"&&pointers.current.size>1)return;e.stopPropagation();e.preventDefault();setDragging({id:n.id,dx:(e.clientX-pan.x)/zoom-n.x,dy:(e.clientY-pan.y)/zoom-n.y});}}><span className="flow-node-icon">{n.type==="trigger"?"⚡":n.type==="condition"?"◇":n.type==="data"?"▤":"↗"}</span><span>{n.type==="data"?"LEAD DATA":n.type.toUpperCase()}</span><button onClick={e=>{e.stopPropagation();setNodes(p=>p.filter(x=>x.id!==n.id));setEdges(p=>p.filter(x=>x.from!==n.id&&x.to!==n.id));if(selected===n.id)setSelected("");}}>×</button></div><strong>{n.title}</strong><p>{n.detail}</p><button className={"flow-port output-port "+(connecting===n.id?"port-active":"")} onClick={e=>{e.stopPropagation();connect(n.id);}} aria-label="Connect output"/><button className={"flow-port input-port "+(connecting?"port-ready":"")} onClick={e=>{e.stopPropagation();if(connecting)connect(n.id);else setMessage("Choose the output port on the previous block first.");}} aria-label="Connect input"/></article>)}</div></div><div className="canvas-hint">{connecting?"Select a destination block's input port":"Drag empty space to pan · Scroll to zoom · Pinch with two fingers"}</div></div>
 <aside className="workflow-inspector"><div className="workflow-side-title">BLOCK SETTINGS</div>{selectedNode?<><span className={"inspector-type "+selectedNode.type}>{selectedNode.type==="data"?"LEAD DATA":selectedNode.type.toUpperCase()}</span><label>Block name<input value={selectedNode.title} onChange={e=>patchSelected({title:e.target.value})}/></label><label>Description<input value={selectedNode.detail} onChange={e=>patchSelected({detail:e.target.value})}/></label>
 {selectedNode.presetKey==="send-email"?<><div className="email-block-config"><div className="email-recipient"><span>RECIPIENT</span><strong>/email</strong><small>Resolved from the lead profile when an automation run executes.</small></div><label>Email subject<input value={selectedNode.emailSubject||""} onChange={e=>patchSelected({emailSubject:e.target.value})}/></label><label>Email message<textarea rows={9} value={selectedNode.emailBody||""} onChange={e=>patchSelected({emailBody:e.target.value})} placeholder="Write the email that should be personalized for each lead..."/></label><div className="merge-help"><strong>PERSONALIZATION COMMANDS</strong><p>Type these exact tokens in the subject or message. They are replaced with the matching lead field when the workflow runs.</p>{mergeFields.map(f=><div className="merge-row" key={f.token}><code>{f.token}</code><span>{f.desc}</span><button onClick={()=>{void navigator.clipboard?.writeText(f.token);setMessage(f.token+" copied.");}}>Copy</button></div>)}<small>Website is optional. If a lead has no website saved, /website resolves to an empty value; the automation should still continue.</small></div></div></>:<><label>What should this block do?<textarea rows={5} value={selectedNode.config} onChange={e=>patchSelected({config:e.target.value})} placeholder="Choose the field and rule for this block..."/></label><p className="inspector-hint">Edit the settings above in plain language. For example: “Check Email address · Is empty”. These are saved as visual workflow settings; automatic execution is not active yet.</p></>}
 <button className="button secondary" onClick={()=>setEdges(p=>p.filter(e=>e.from!==selectedNode.id&&e.to!==selectedNode.id))}>Remove connections</button></>:<p>Select a block on the canvas to edit its settings.</p>}</aside></div>{message&&<div className="workflow-message"><span>{message}</span><button onClick={()=>setMessage("")}>Dismiss</button></div>}
 </section>;
}

function Metric({icon,label,value}:{icon:React.ReactNode;label:string;value:string}){return <div className="metric-card"><div className="metric-top"><span className="metric-icon">{icon}</span></div><div className="metric-label">{label}</div><div className="metric-value">{value}</div><div className="metric-foot"><span className="metric-note">Synced from your workspace</span></div></div>;}
function LeadTable({leads,onSelect}:{leads:Lead[];onSelect:(l:Lead)=>void}){return <div className="table-wrap"><table><thead><tr><th>LEAD</th><th>STATUS</th><th>SOURCE</th><th>EST. VALUE</th><th>DATE ADDED</th></tr></thead><tbody>{leads.map(l=><tr key={l.id} onClick={()=>onSelect(l)} className="clickable-row"><td><div className="lead-person"><div className="avatar avatar-violet">{l.name.split(" ").map(x=>x[0]).join("").slice(0,2).toUpperCase()}</div><div><strong>{l.name}</strong><span>{l.company||l.email||"—"}</span></div></div></td><td><span className={"status status-"+stageClass(l.status)}><i/>{l.status}</span></td><td className="muted-cell">{l.source}</td><td className="value-cell">{money(l.value)}</td><td className="muted-cell">{l.date}</td></tr>)}</tbody></table>{leads.length===0&&<div className="empty-state">No leads found.</div>}</div>;}
function LeadProfile({lead,activities,busy,onClose,onSave,note,setNote,onAddNote,workspaceId,supabase}:{lead:Lead;activities:ActivityItem[];busy:boolean;onClose:()=>void;onSave:(p:Partial<Lead>)=>void;note:string;setNote:(s:string)=>void;onAddNote:()=>void;workspaceId:string|null;supabase:SupabaseClient|null}){
 const [form,setForm]=useState(lead),[gmailMessages,setGmailMessages]=useState<any[]>([]),[whatsappMessages,setWhatsappMessages]=useState<any[]>([]);
 const [channels,setChannels]=useState({gmail:false,whatsapp:false}),[channelBusy,setChannelBusy]=useState(false),[channelError,setChannelError]=useState(""),[channelNotice,setChannelNotice]=useState("");
 const [waMessage,setWaMessage]=useState(""),[draftSubject,setDraftSubject]=useState(""),[draftBody,setDraftBody]=useState("");
 useEffect(()=>setForm(lead),[lead]);
 useEffect(()=>{
  let active=true;
  async function loadChannels(){
   if(!supabase||!workspaceId)return;
   try{
    const {data:{session}}=await supabase.auth.getSession();if(!session)return;
    const headers={Authorization:"Bearer "+session.access_token};
    const statusResponse=await fetch("/api/integrations/status?workspaceId="+encodeURIComponent(workspaceId),{headers,cache:"no-store"});
    const status=await statusResponse.json();if(!statusResponse.ok)throw new Error(status.error||"Could not load connected channels.");
    if(!active)return;
    setChannels({gmail:!!status.gmail?.connected,whatsapp:!!status.whatsapp?.connected});
    if(status.gmail?.connected&&lead.email){
     const response=await fetch("/api/integrations/gmail/messages?"+new URLSearchParams({workspaceId,leadEmail:lead.email}),{headers,cache:"no-store"});
     const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not load Gmail messages.");
     if(active)setGmailMessages(result.messages||[]);
    }else setGmailMessages([]);
    if(status.whatsapp?.connected&&lead.phone){
     const response=await fetch("/api/integrations/whatsapp/messages?"+new URLSearchParams({workspaceId,phone:lead.phone}),{headers,cache:"no-store"});
     const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not load WhatsApp messages.");
     if(active)setWhatsappMessages(result.messages||[]);
    }else setWhatsappMessages([]);
   }catch(e:any){if(active)setChannelError(e.message||"Could not load connected messages.");}
  }
  void loadChannels();return()=>{active=false;};
 },[lead.id,lead.email,lead.phone,workspaceId,supabase]);
 const copyTemplate=(text:string)=>{void navigator.clipboard?.writeText(text.replaceAll("{{name}}",lead.name));};
 async function authHeaders(){if(!supabase)throw new Error("Sign in again.");const {data:{session}}=await supabase.auth.getSession();if(!session)throw new Error("Sign in again.");return {Authorization:"Bearer "+session.access_token,"Content-Type":"application/json"};}
 async function sendWhatsApp(e:FormEvent){e.preventDefault();if(!workspaceId||!lead.phone||!waMessage.trim())return;setChannelBusy(true);setChannelError("");setChannelNotice("");try{const response=await fetch("/api/integrations/whatsapp/send",{method:"POST",headers:await authHeaders(),body:JSON.stringify({workspaceId,to:lead.phone,message:waMessage.trim()})});const result=await response.json();if(!response.ok)throw new Error(result.error||"WhatsApp message could not be sent.");setWhatsappMessages(p=>[...p,{id:result.messageId||String(Date.now()),direction:"outbound",message_text:waMessage.trim(),created_at:new Date().toISOString(),status:"sent"}]);setWaMessage("");setChannelNotice("WhatsApp message sent.");}catch(e:any){setChannelError(e.message);}finally{setChannelBusy(false);}}
 async function createGmailDraft(e:FormEvent){e.preventDefault();if(!workspaceId||!lead.email||!draftSubject.trim()||!draftBody.trim())return;setChannelBusy(true);setChannelError("");setChannelNotice("");try{const response=await fetch("/api/integrations/gmail/drafts",{method:"POST",headers:await authHeaders(),body:JSON.stringify({workspaceId,to:lead.email,subject:draftSubject,message:draftBody})});const result=await response.json();if(!response.ok)throw new Error(result.error||"Gmail draft could not be created.");setDraftSubject("");setDraftBody("");setChannelNotice("Draft saved in Gmail. It has not been sent.");}catch(e:any){setChannelError(e.message);}finally{setChannelBusy(false);}}
 return <div className="modal-backdrop profile-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div className="profile-modal"><div className="modal-head"><div><span className="eyebrow">LEAD PROFILE</span><h2>{lead.name}</h2><p>{lead.company||"Individual contact"}</p></div><button className="icon-btn" onClick={onClose}><X size={18}/></button></div><div className="profile-grid"><div className="profile-fields"><label>Name<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label><label>Company<input value={form.company} onChange={e=>setForm({...form,company:e.target.value})}/></label><label>Email<input value={form.email} onChange={e=>setForm({...form,email:e.target.value})}/></label><label>Phone<input value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></label><label>Website <span className="optional-field">(optional)</span><input type="url" value={form.website||""} onChange={e=>setForm({...form,website:e.target.value})} placeholder="https://example.com"/></label><label>Deal value (INR)<input type="number" min="0" value={form.value} onChange={e=>setForm({...form,value:Number(e.target.value)})}/></label><label>Stage<select value={form.status} onChange={e=>setForm({...form,status:e.target.value as Status})}>{stages.map(s=><option key={s}>{s}</option>)}</select></label><label className="full-field">Internal notes<textarea rows={3} value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})}/></label><button className="button primary" disabled={busy} onClick={()=>onSave(form)}>Save changes</button></div><div className="activity-column"><h3><Activity size={15}/> Activity history</h3><form className="note-form" onSubmit={e=>{e.preventDefault();onAddNote();}}><textarea rows={2} value={note} onChange={e=>setNote(e.target.value)} placeholder="Add an internal note..."/><button className="button secondary" disabled={!note.trim()}>Add note</button></form>
 <section className="channel-panel"><div className="channel-heading"><Mail size={15}/><strong>Gmail</strong><span>{channels.gmail?"Connected":"Not connected"}</span></div>{!channels.gmail?<p className="channel-muted">Connect Gmail from Integrations to view this lead's email history and create drafts.</p>:!lead.email?<p className="channel-muted">Add an email address to this lead to load messages.</p>:<><div className="channel-message-list">{gmailMessages.map(m=><article className="gmail-message" key={m.id}><strong>{m.subject}</strong><span>{m.from||m.to} · {m.date}</span><p>{m.snippet}</p></article>)}{gmailMessages.length===0&&<p className="channel-muted">No recent matching emails found.</p>}</div><form className="channel-compose" onSubmit={createGmailDraft}><input value={draftSubject} onChange={e=>setDraftSubject(e.target.value)} placeholder="Email subject" required/><textarea rows={3} value={draftBody} onChange={e=>setDraftBody(e.target.value)} placeholder={"Write a draft to "+lead.email} required/><button className="button secondary" disabled={channelBusy}>Save Gmail draft</button></form></>}</section>
 <section className="channel-panel"><div className="channel-heading"><MessageCircle size={15}/><strong>WhatsApp</strong><span>{channels.whatsapp?"Connected":"Not connected"}</span></div>{!channels.whatsapp?<p className="channel-muted">Connect WhatsApp Business from Integrations to enable messages.</p>:!lead.phone?<p className="channel-muted">Add a phone number with country code to this lead.</p>:<><div className="whatsapp-thread">{whatsappMessages.map(m=><article className={"whatsapp-bubble "+(m.direction==="outbound"?"outbound":"inbound")} key={m.id}><p>{m.message_text}</p><time>{new Date(m.created_at).toLocaleString("en-IN",{dateStyle:"short",timeStyle:"short"})}</time></article>)}{whatsappMessages.length===0&&<p className="channel-muted">No WhatsApp messages recorded for this number yet.</p>}</div><form className="channel-compose" onSubmit={sendWhatsApp}><textarea rows={2} maxLength={4096} value={waMessage} onChange={e=>setWaMessage(e.target.value)} placeholder="Write a WhatsApp message..." required/><button className="button primary" disabled={channelBusy||!waMessage.trim()}>Send WhatsApp message</button></form><p className="channel-muted">Outside WhatsApp's customer-service window, Meta may require an approved message template.</p></>}</section>
 {channelError&&<div className="error-banner">{channelError}</div>}{channelNotice&&<div className="success-banner">{channelNotice}</div>}
 <section className="quick-templates"><div className="quick-templates-head"><div><h4>Follow-up templates</h4><p>Copy a ready-to-edit message. No AI or API credits required.</p></div><span>FREE</span></div><div className="quick-template-actions"><button type="button" onClick={()=>copyTemplate("Hi {{name}}, just checking in on my previous message. Let me know if you had a chance to review it. Happy to answer any questions.")}>Gentle check-in</button><button type="button" onClick={()=>copyTemplate("Hi {{name}}, I wanted to follow up on the proposal I shared. Is there anything you would like me to clarify or adjust?")}>Proposal follow-up</button><button type="button" onClick={()=>copyTemplate("Hi {{name}}, thanks for your time. Would you be available for a short call this week to discuss the next steps?")}>Book a call</button></div></section><div className="activity-list">{activities.filter(a=>a.lead_id===lead.id&&a.body).map(a=><div className="activity-item" key={a.id}><span className="activity-dot"/><div><strong>{a.kind==="note"?"Note added":a.kind==="status"?"Stage updated":a.kind==="created"?"Lead created":a.kind==="follow_up"?"Follow-up scheduled":a.kind==="message"?"Message received":"Details updated"}</strong><p>{a.body}</p><time>{new Date(a.created_at).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"})}</time></div></div>)}</div></div></div></div></div>;
}