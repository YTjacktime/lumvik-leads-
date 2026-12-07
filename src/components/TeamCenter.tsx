"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SupabaseClient, User } from "@supabase/supabase-js";
import { Building2, MessageCircle, Send, Users, ClipboardCheck, ShieldCheck, RefreshCw, Plus, BarChart3, Clock3, Copy, X } from "lucide-react";

type Role = "founder"|"co_founder"|"manager"|"team_leader"|"assistant_team_leader"|"teammate";
type Department = {id:string;name:string;description:string|null;fortnightly_reports_required:boolean;report_frequency_days:number};
type CompanyMember = {user_id:string;email:string;display_name?:string|null;company_role:Role;department_id:string|null;department_name:string|null;joined_at:string};
type Report = {id:string;workspace_id:string;department_id:string|null;submitted_by:string;period_start:string;period_end:string;report_text:string;status:"pending"|"approved"|"denied";reviewed_by:string|null;reviewed_at:string|null;review_reason:string|null;remaining_work:string|null;created_at:string};
type TeamMessage = {id:string;workspace_id:string;department_id:string|null;channel_type:"global"|"department";sender_id:string;message:string;created_at:string};
type LeadSummary = {id:string;department_id:string|null;status:string;estimated_value:number};
type Activity = {id:string;lead_id:string;kind:string;body:string;created_at:string;actor_id:string|null};
type LeadTransfer = {id:string;workspace_id:string;lead_id:string;source_department_id:string;target_department_id:string;requested_by:string;status:"pending"|"accepted"|"declined";reviewed_by:string|null;reviewed_at:string|null;decision_note:string|null;created_at:string};
type Invitation = {id:string;email:string|null;company_role:Role;department_id:string|null;department_name:string|null;created_at:string;expires_at:string;status:"Pending"|"Awaiting approval"|"Approved"|"Rejected"|"Expired"|"Revoked";requested_email?:string|null;requested_at?:string|null;rejection_reason?:string|null};

const roleLabel:Record<Role,string>={founder:"Founder",co_founder:"Co-founder",manager:"Manager",team_leader:"Team Leader",assistant_team_leader:"Assistant Team Leader",teammate:"Teammate"};
const dateText=(value:string)=>new Date(value).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"});
const day=(d:Date)=>d.toISOString().slice(0,10);

export default function TeamCenter({workspaceId,user,supabase}:{workspaceId:string;user:User;supabase:SupabaseClient}){
 const [members,setMembers]=useState<CompanyMember[]>([]);
 const [departments,setDepartments]=useState<Department[]>([]);
 const [reports,setReports]=useState<Report[]>([]);
 const [messages,setMessages]=useState<TeamMessage[]>([]);
 const [typingUserIds,setTypingUserIds]=useState<string[]>([]);
 const presenceChannelRef=useRef<any>(null);
 const typingTimeoutRef=useRef<ReturnType<typeof setTimeout>|null>(null);
 const typingExpiryTimersRef=useRef<Map<string,ReturnType<typeof setTimeout>>>(new Map());
 const [leads,setLeads]=useState<LeadSummary[]>([]);
 const [activities,setActivities]=useState<Activity[]>([]);
 const [transfers,setTransfers]=useState<LeadTransfer[]>([]);
 const [transferLead,setTransferLead]=useState("");
 const [transferDepartment,setTransferDepartment]=useState("");
 const [transferNote,setTransferNote]=useState("");
 const [role,setRole]=useState<Role>("teammate");
 const [myDepartment,setMyDepartment]=useState<string|null>(null);
 const [selectedDepartment,setSelectedDepartment]=useState("");
 const [channel,setChannel]=useState<"global"|"department">("global");
 const [message,setMessage]=useState("");
 const [reportText,setReportText]=useState("");
 const [concernText,setConcernText]=useState("");
 const [departmentName,setDepartmentName]=useState("");
 const [departmentDescription,setDepartmentDescription]=useState("");
 const [assignUser,setAssignUser]=useState("");
 const [assignDepartment,setAssignDepartment]=useState("");
 const [assignRole,setAssignRole]=useState<Role>("teammate");
 const [pendingRoleChange,setPendingRoleChange]=useState<{userId:string;role:Role;departmentId:string}|null>(null);
 const [invitations,setInvitations]=useState<Invitation[]>([]);
 const [inviteEmail,setInviteEmail]=useState("");
 const [inviteRole,setInviteRole]=useState<Role>("teammate");
 const [inviteDepartment,setInviteDepartment]=useState("");
 const [inviteExpiry,setInviteExpiry]=useState(7);
 const [inviteLink,setInviteLink]=useState("");
 const [inviteReviewReason,setInviteReviewReason]=useState("");
 const [reviewDrafts,setReviewDrafts]=useState<Record<string,{reason:string;remaining:string}>>({});
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");

 const isFounder=role==="founder"||role==="co_founder";
 const isManager=isFounder||role==="manager";
 const currentDepartment=selectedDepartment||myDepartment||"";

 const load=useCallback(async()=>{
  setError("");
  const [mr,dr,rr,lr,ar,tr]=await Promise.all([
   supabase.rpc("list_company_members",{target_workspace:workspaceId}),
   supabase.from("departments").select("id,name,description,fortnightly_reports_required,report_frequency_days").eq("workspace_id",workspaceId).order("name"),
   supabase.from("department_reports").select("*").eq("workspace_id",workspaceId).order("created_at",{ascending:false}).limit(100),
   supabase.from("leads").select("id,department_id,status,estimated_value").eq("workspace_id",workspaceId),
   supabase.from("lead_activities").select("id,lead_id,kind,body,created_at,actor_id").eq("workspace_id",workspaceId).order("created_at",{ascending:false}).limit(100),
   supabase.from("department_lead_transfers").select("*").eq("workspace_id",workspaceId).order("created_at",{ascending:false}).limit(100)
  ]);
  if(mr.error)throw mr.error;
  if(dr.error)throw dr.error;
  if(rr.error)throw rr.error;
  if(lr.error)throw lr.error;
  setMembers((mr.data||[]) as CompanyMember[]);
  setDepartments((dr.data||[]) as Department[]);
  setReports((rr.data||[]) as Report[]);
  setLeads((lr.data||[]) as LeadSummary[]);
  setActivities((ar.data||[]) as Activity[]);
  if(tr.error)throw tr.error;
  setTransfers((tr.data||[]) as LeadTransfer[]);
  const mine=(mr.data||[]).find((m:any)=>m.user_id===user.id) as CompanyMember|undefined;
  if(mine){setRole(mine.company_role);setMyDepartment(mine.department_id);setSelectedDepartment(old=>old||mine.department_id||"");setInviteDepartment(old=>old||mine.department_id||"");}
  else {setInvitations([]);setError("Your company role could not be loaded. Ask the Founder to check your workspace membership.");}
  if(mine&&["founder","co_founder","manager","team_leader","assistant_team_leader"].includes(mine.company_role)){
   const ir=await supabase.rpc("list_workspace_invitations",{target_workspace:workspaceId});
   if(ir.error)throw ir.error;
   setInvitations((ir.data||[]) as Invitation[]);
  }else setInvitations([]);
 },[supabase,workspaceId,user.id]);

 const loadMessages=useCallback(async()=>{
  let q=supabase.from("team_messages").select("*").eq("workspace_id",workspaceId).eq("channel_type",channel);
  if(channel==="department"){
   if(!currentDepartment){setMessages([]);return;}
   q=q.eq("department_id",currentDepartment);
  }
  const {data,error:e}=await q.order("created_at",{ascending:false}).limit(100);
  if(e){setError(e.message);return;}
  setMessages(((data||[]) as TeamMessage[]).reverse());
 },[supabase,workspaceId,channel,currentDepartment]);

 useEffect(()=>{void load().catch(e=>setError(e.message||"Could not load team data."));},[load]);
 useEffect(()=>{void loadMessages();},[loadMessages]);

 useEffect(()=>{
  const scope=channel==="department"?currentDepartment:"global";
  if(channel==="department"&&!currentDepartment){setTypingUserIds([]);return;}
  const chatChannel=supabase.channel("company-chat-live:"+workspaceId+":"+channel+":"+scope);
  presenceChannelRef.current=chatChannel;
  chatChannel
   .on("postgres_changes",{event:"INSERT",schema:"public",table:"team_messages",filter:"workspace_id=eq."+workspaceId},(payload:any)=>{
    const incoming=payload.new as TeamMessage;
    if(incoming.channel_type!==channel)return;
    if(channel==="department"&&incoming.department_id!==currentDepartment)return;
    setMessages(previous=>previous.some(item=>item.id===incoming.id)?previous:[...previous,incoming].sort((a,b)=>new Date(a.created_at).getTime()-new Date(b.created_at).getTime()));
   })
   .on("broadcast",{event:"typing"},({payload}:any)=>{
    const senderId=payload?.user_id;
    if(typeof senderId!=="string"||senderId===user.id)return;
    const previousTimer=typingExpiryTimersRef.current.get(senderId);
    if(previousTimer)clearTimeout(previousTimer);
    if(payload?.typing===true){
     setTypingUserIds(previous=>previous.includes(senderId)?previous:[...previous,senderId]);
     const timer=setTimeout(()=>{
      setTypingExpiryTimersRef.current.delete(senderId);
      setTypingUserIds(previous=>previous.filter(id=>id!==senderId));
     },5000);
     typingExpiryTimersRef.current.set(senderId,timer);
    }else if(payload?.typing===false){
     typingExpiryTimersRef.current.delete(senderId);
     setTypingUserIds(previous=>previous.filter(id=>id!==senderId));
    }
   })
   .subscribe();
  return ()=>{
   if(typingTimeoutRef.current)clearTimeout(typingTimeoutRef.current);
   void chatChannel.send({type:"broadcast",event:"typing",payload:{user_id:user.id,typing:false}});
   for(const timer of typingExpiryTimersRef.current.values())clearTimeout(timer);
   typingExpiryTimersRef.current.clear();
   setTypingUserIds([]);
   void supabase.removeChannel(chatChannel);
   if(presenceChannelRef.current===chatChannel)presenceChannelRef.current=null;
  };
 },[supabase,workspaceId,channel,currentDepartment,user.id]);

 const publishTyping=(typing:boolean)=>{
  const chatChannel=presenceChannelRef.current;
  if(typingTimeoutRef.current)clearTimeout(typingTimeoutRef.current);
  setTypingUserIds(previous=>typing?(previous.includes(user.id)?previous:[...previous,user.id]):previous.filter(id=>id!==user.id));
  if(chatChannel)void chatChannel.send({type:"broadcast",event:"typing",payload:{user_id:user.id,typing}}).catch(()=>undefined);
 };
 const updateTyping=(value:string)=>{
  setMessage(value);
  const hasText=value.trim().length>0;
  publishTyping(hasText);
  if(hasText)typingTimeoutRef.current=setTimeout(()=>publishTyping(false),1800);
 };
 const stopTyping=()=>{
  if(typingTimeoutRef.current)clearTimeout(typingTimeoutRef.current);
  publishTyping(false);
 };

 const peopleById=useMemo(()=>new Map(members.map(m=>[m.user_id,m])),[members]);
 const visibleActivities=useMemo(()=>{
  if(isManager)return activities;
  if(!myDepartment)return [];
  const ids=new Set(members.filter(m=>m.department_id===myDepartment).map(m=>m.user_id));
  return activities.filter(a=>a.actor_id&&ids.has(a.actor_id));
 },[activities,members,isManager,myDepartment]);
 const departmentLeads=useMemo(()=>leads.filter(l=>l.department_id===currentDepartment),[leads,currentDepartment]);
 const openPipeline=departmentLeads.filter(l=>!["Won","Lost"].includes(l.status)).reduce((s,l)=>s+Number(l.estimated_value||0),0);
 const pendingReports=reports.filter(r=>r.status==="pending");
 const pendingJoinRequests=invitations.filter(i=>i.status==="Awaiting approval");
 const myReports=reports.filter(r=>r.submitted_by===user.id);
 const selectedDept=departments.find(d=>d.id===currentDepartment);

 async function createDepartment(e:FormEvent){
  e.preventDefault();if(!departmentName.trim())return;
  setBusy(true);setError("");setNotice("");
  try{
   const {data,error:e}=await supabase.rpc("create_department",{target_workspace:workspaceId,department_name:departmentName.trim(),department_description:departmentDescription.trim()||null});
   if(e)throw e;
   setDepartmentName("");setDepartmentDescription("");await load();setSelectedDepartment(data);setNotice("Department created.");
  }catch(e:any){setError(e.message||"Could not create department.");}finally{setBusy(false);}
 }
 async function assignMember(e:FormEvent){
  e.preventDefault();if(!assignUser)return;
  setPendingRoleChange({userId:assignUser,role:assignRole,departmentId:assignDepartment||""});
 }
 async function confirmRoleChange(){
  if(!pendingRoleChange)return;
  setBusy(true);setError("");setNotice("");
  try{
   const {error:e}=await supabase.rpc("assign_department_member",{target_workspace:workspaceId,target_user:pendingRoleChange.userId,target_department:pendingRoleChange.departmentId||null,target_role:pendingRoleChange.role});
   if(e)throw e;
   setPendingRoleChange(null);await load();setNotice("Role change saved.");
  }catch(e:any){setError(e.message||"Could not update this member.");}finally{setBusy(false);}
 }
 async function createInvitation(e:FormEvent){
  e.preventDefault();setBusy(true);setError("");setNotice("");
  try{
   const configuredAppUrl=process.env.NEXT_PUBLIC_APP_URL?.trim();
   const isLocalhost=window.location.hostname==="localhost"||window.location.hostname==="127.0.0.1";
   if(!configuredAppUrl&&!isLocalhost)throw new Error("Set NEXT_PUBLIC_APP_URL in Vercel to your stable public production domain, then redeploy before creating invitation links. Do not use a deployment-specific preview URL.");
   const parsedAppUrl=configuredAppUrl?new URL(configuredAppUrl):null;
   if(parsedAppUrl&&parsedAppUrl.protocol!=="https:"&&!isLocalhost)throw new Error("NEXT_PUBLIC_APP_URL must use HTTPS.");
   const baseUrl=parsedAppUrl?parsedAppUrl.origin:window.location.origin;
   const {data,error:e}=await supabase.rpc("create_workspace_invitation",{target_workspace:workspaceId,target_email:inviteEmail.trim()||null,target_role:inviteRole,target_department:inviteDepartment||null,expiry_days:inviteExpiry});
   if(e)throw e;
   const link=baseUrl+"/?invite="+encodeURIComponent(String(data));
   setInviteLink(link);
   try{await navigator.clipboard.writeText(link);setNotice("Invitation link copied. Share it with the invited person.");}
   catch{setNotice("Invitation created. Copy the link below to share it.");}
   setInviteEmail("");
   const {data:rows,error:loadError}=await supabase.rpc("list_workspace_invitations",{target_workspace:workspaceId});
   if(loadError)throw loadError;setInvitations((rows||[]) as Invitation[]);
  }catch(e:any){setError(e.message||"Could not create an invitation.");}finally{setBusy(false);}
 }
 async function revokeInvitation(id:string){
  setBusy(true);setError("");setNotice("");
  try{
   const {error:e}=await supabase.rpc("revoke_workspace_invitation",{target_invitation:id});
   if(e)throw e;
   const {data:rows,error:loadError}=await supabase.rpc("list_workspace_invitations",{target_workspace:workspaceId});
   if(loadError)throw loadError;setInvitations((rows||[]) as Invitation[]);setNotice("Invitation revoked.");
  }catch(e:any){setError(e.message||"Could not revoke this invitation.");}finally{setBusy(false);}
 }
 async function removeMember(member:CompanyMember){
  if(!window.confirm("Remove "+(member.email||"this teammate")+" from the workspace? Their workspace access will end immediately."))return;
  setBusy(true);setError("");setNotice("");
  try{
   const {error:e}=await supabase.rpc("remove_workspace_member",{target_workspace:workspaceId,target_user:member.user_id});
   if(e)throw e;
   await load();
   setNotice("Workspace access removed.");
  }catch(e:any){setError(e.message||"Could not remove this workspace member.");}
  finally{setBusy(false);}
 }
 async function reviewInvitation(id:string,decision:"approved"|"rejected"){
  setBusy(true);setError("");setNotice("");
  try{
   const {error:e}=await supabase.rpc("review_workspace_invitation",{target_invitation:id,decision,reason:decision==="rejected"?inviteReviewReason.trim():null});
   if(e)throw e;
   setInviteReviewReason("");
   const {data:rows,error:loadError}=await supabase.rpc("list_workspace_invitations",{target_workspace:workspaceId});
   if(loadError)throw loadError;
   setInvitations((rows||[]) as Invitation[]);
   setNotice(decision==="approved"?"Join request approved. The teammate can now sign in to the workspace.":"Join request rejected.");
  }catch(e:any){setError(e.message||"Could not review this join request.");}
  finally{setBusy(false);}
 }
 async function requestLeadTransfer(e:FormEvent){
  e.preventDefault();if(!transferLead||!transferDepartment||!myDepartment){setError("Choose a lead and destination department.");return;}
  setBusy(true);setError("");setNotice("");
  try{
   const {error:e}=await supabase.rpc("request_department_lead_transfer",{target_workspace:workspaceId,target_lead:transferLead,target_department:transferDepartment,request_note:transferNote.trim()||null});
   if(e)throw e;setTransferLead("");setTransferNote("");await load();setNotice("Transfer request sent. The receiving Team Leader must accept it before the lead moves.");
  }catch(e:any){setError(e.message||"Could not request this transfer.");}finally{setBusy(false);}
 }
 async function decideLeadTransfer(item:LeadTransfer,decision:"accepted"|"declined"){
  setBusy(true);setError("");setNotice("");
  try{
   const {error:e}=await supabase.rpc("decide_department_lead_transfer",{target_transfer:item.id,decision});
   if(e)throw e;await load();setNotice(decision==="accepted"?"Lead transferred to your department.":"Transfer request declined.");
  }catch(e:any){setError(e.message||"Could not process this transfer.");}finally{setBusy(false);}
 }
 async function setReporting(dept:Department,required:boolean){
  setBusy(true);setError("");setNotice("");
  try{
   const {error:e}=await supabase.rpc("set_department_reporting",{target_workspace:workspaceId,target_department:dept.id,required,frequency_days:14});
   if(e)throw e;await load();setNotice(required?"Fortnightly reports enabled.":"Scheduled reports disabled.");  }catch(e:any){setError(e.message||"Could not update report settings.");}finally{setBusy(false);}
 }
 async function sendMessage(e:FormEvent){
  e.preventDefault();if(!message.trim())return;
  if(channel==="department"&&!currentDepartment){setError("Choose a department channel first.");return;}
  stopTyping();
  setBusy(true);setError("");
  try{
   const {error:e}=await supabase.from("team_messages").insert({workspace_id:workspaceId,department_id:channel==="department"?currentDepartment:null,channel_type:channel,sender_id:user.id,message:message.trim()});
   if(e)throw e;setMessage("");stopTyping();await loadMessages();
  }catch(e:any){setError(e.message||"Could not send message.");}finally{setBusy(false);}
 }
 async function submitReport(e:FormEvent){
  e.preventDefault();if(!reportText.trim()||!myDepartment){setError("You need to be assigned to a department before submitting a work report.");return;}
  setBusy(true);setError("");setNotice("");
  const end=new Date();const start=new Date();start.setDate(start.getDate()-13);
  try{
   const {error:e}=await supabase.from("department_reports").insert({workspace_id:workspaceId,department_id:myDepartment,submitted_by:user.id,period_start:day(start),period_end:day(end),report_text:reportText.trim(),status:"pending"});
   if(e)throw e;setReportText("");await load();setNotice("Work report submitted to management.");
  }catch(e:any){setError(e.message||"Could not submit report.");}finally{setBusy(false);}
 }
 async function raiseConcern(e:FormEvent){
  e.preventDefault();if(!concernText.trim()||!myDepartment)return;
  setBusy(true);setError("");setNotice("");
  const end=new Date();const start=new Date();start.setDate(start.getDate()-13);
  try{
   const {error:e}=await supabase.from("department_reports").insert({workspace_id:workspaceId,department_id:myDepartment,submitted_by:user.id,period_start:day(start),period_end:day(end),report_text:"TEAMMATE PERFORMANCE CONCERN\n"+concernText.trim(),status:"pending"});
   if(e)throw e;setConcernText("");await load();setNotice("Concern sent to management for review.");
  }catch(e:any){setError(e.message||"Could not submit concern.");}finally{setBusy(false);}
 }
 async function reviewReport(report:Report,decision:"approved"|"denied"){
  const draft=reviewDrafts[report.id]||{reason:"",remaining:""};
  setBusy(true);setError("");setNotice("");
  try{
   const {error:e}=await supabase.rpc("review_department_report",{target_report:report.id,decision,reason:draft.reason,remaining:draft.remaining});
   if(e)throw e;await load();setNotice(decision==="approved"?"Report approved.":"Report returned with feedback.");
  }catch(e:any){setError(e.message||"Could not review this report.");}finally{setBusy(false);}
 }

 useEffect(()=>{const timer=window.setInterval(()=>{void load().catch(()=>{});void loadMessages();},20000);return()=>window.clearInterval(timer);},[load,loadMessages]);
 const roleOptions:Role[]=role==="founder"?["co_founder","manager","team_leader","assistant_team_leader","teammate"]:["manager","team_leader","assistant_team_leader","teammate"];
 const invitationRoles:Role[]=role==="founder"||role==="co_founder"?["co_founder","manager","team_leader","assistant_team_leader","teammate"]:role==="manager"?["team_leader","assistant_team_leader","teammate"]:role==="team_leader"||role==="assistant_team_leader"?["teammate"]:[];
 const canInvite=invitationRoles.length>0;
 return <div className="team-center">
  <div className="team-hero"><div><span className="team-eyebrow">COMPANY WORKSPACE</span><h2>People, departments &amp; communication</h2><p>Signed in as <strong>{roleLabel[role]}</strong>{myDepartment?" · "+(members.find(m=>m.user_id===user.id)?.department_name||"Department member"):" · Not assigned to a department"}</p></div><div className="team-hero-actions">{canInvite&&<button className="button primary" onClick={()=>document.getElementById("workspace-invitations")?.scrollIntoView({behavior:"smooth",block:"start"})}><Plus size={14}/> Invite people</button>}<button className="button secondary" onClick={()=>void load()}><RefreshCw size={14}/> Refresh</button></div></div>
  {error&&<div className="error-banner">{error}</div>}{notice&&<div className="success-banner">{notice}</div>}
  <div className="team-stats">
   <div className="team-stat"><Users size={17}/><span>People</span><strong>{members.length}</strong></div>
   <div className="team-stat"><Building2 size={17}/><span>Departments</span><strong>{departments.length}</strong></div>
   <div className="team-stat"><BarChart3 size={17}/><span>{selectedDept?.name||"Selected department"} pipeline</span><strong>₹{Math.round(openPipeline).toLocaleString("en-IN")}</strong></div>
   <div className="team-stat"><ClipboardCheck size={17}/><span>Reports awaiting review</span><strong>{isManager?pendingReports.length:"—"}</strong></div>
   {canInvite&&<div className="team-stat"><Users size={17}/><span>Join requests</span><strong>{pendingJoinRequests.length}</strong></div>}
  </div>

  {canInvite&&<section className="team-card join-requests-card" id="join-requests"><div className="team-card-head"><div><span className="team-eyebrow">TEAM ACCESS</span><h3>Join requests <span className="team-count">{pendingJoinRequests.length}</span></h3><p>Review teammate access requests here. Approvals happen inside Lumvik Leads; no Vercel project access is required.</p></div><button className="button secondary" type="button" onClick={()=>void load()}><RefreshCw size={14}/> Refresh requests</button></div>
   {pendingJoinRequests.map(i=><article className="review-card join-request-card" key={i.id}><div className="review-card-head"><strong>{i.requested_email||i.email||"New teammate"}</strong><span>{roleLabel[i.company_role]} · {i.department_name||"No department"}</span></div><p>Requested {i.requested_at?dateText(i.requested_at):"recently"} · Invitation created {dateText(i.created_at)}</p><div className="invitation-review-actions"><button className="button primary" type="button" disabled={busy} onClick={()=>void reviewInvitation(i.id,"approved")}>Approve access</button><input aria-label={"Rejection reason for "+(i.requested_email||"request")} value={inviteReviewReason} onChange={e=>setInviteReviewReason(e.target.value)} placeholder="Reason for rejection"/><button className="button secondary" type="button" disabled={busy||inviteReviewReason.trim().length<3} onClick={()=>void reviewInvitation(i.id,"rejected")}>Reject</button></div></article>)}
   {pendingJoinRequests.length===0&&<p className="team-empty">No join requests are waiting for approval.</p>}
  </section>}

  <section className="team-card"><div className="team-card-head"><div><span className="team-eyebrow">ORGANISATION</span><h3>Company hierarchy</h3><p>Founder and Co-founder control departments and role assignments. Each department has one Team Leader and one Assistant Team Leader.</p></div></div>
   <div className="hierarchy-row">{(["founder","co_founder","manager","team_leader","assistant_team_leader","teammate"] as Role[]).map(r=><div className={"hierarchy-level "+(role===r?"current":"")} key={r}><span>{roleLabel[r]}</span><strong>{members.filter(m=>m.company_role===r).length}</strong></div>)}</div>
   <div className="team-member-list">{members.map(m=><div className="team-member" key={m.user_id}><div className="team-avatar">{(m.display_name||m.email||"U").split(/\s+/).map(part=>part[0]).join("").slice(0,2).toUpperCase()}</div><div className="team-member-main"><strong>{m.display_name||m.email||m.user_id}</strong><span>{m.department_name||"No department"} · Joined {new Date(m.joined_at).toLocaleDateString("en-IN")}</span></div><span className={"team-role role-"+m.company_role}>{roleLabel[m.company_role]}</span>{m.user_id!==user.id&&(role==="founder"&&m.company_role!=="founder"||(role==="co_founder"&&m.company_role!=="founder"&&m.company_role!=="co_founder")||(role==="manager"&&["team_leader","assistant_team_leader","teammate"].includes(m.company_role))||((role==="team_leader"||role==="assistant_team_leader")&&m.company_role==="teammate"&&m.department_id===myDepartment))&&<button className="button secondary member-remove-button" disabled={busy} onClick={()=>void removeMember(m)}>Remove access</button>}</div>)}</div>
  </section>

  {isFounder&&<section className="team-card"><div className="team-card-head"><div><span className="team-eyebrow">FOUNDER CONTROLS</span><h3>Departments &amp; assignments</h3><p>Create departments, then assign managers, leaders and teammates.</p></div></div>
   <form className="team-form-grid" onSubmit={createDepartment}><label>Department name<input value={departmentName} onChange={e=>setDepartmentName(e.target.value)} placeholder="e.g. Sales" required/></label><label>Description<input value={departmentDescription} onChange={e=>setDepartmentDescription(e.target.value)} placeholder="What this department handles"/></label><button className="button primary" disabled={busy}><Plus size={14}/> Create department</button></form>
   <form className="team-form-grid assignment-form" onSubmit={assignMember}><label>Workspace member<select value={assignUser} onChange={e=>setAssignUser(e.target.value)} required><option value="">Choose a person</option>{members.map(m=><option key={m.user_id} value={m.user_id}>{m.email} · {roleLabel[m.company_role]}</option>)}</select></label><label>Company role<select value={assignRole} onChange={e=>setAssignRole(e.target.value as Role)}>{roleOptions.map(r=><option key={r} value={r}>{roleLabel[r]}</option>)}</select></label><label>Department<select value={assignDepartment} onChange={e=>setAssignDepartment(e.target.value)}><option value="">No department</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label><button className="button secondary" disabled={busy||!assignUser}>Save assignment</button></form>
  </section>}

  {canInvite&&<section className="team-card" id="workspace-invitations"><div className="team-card-head"><div><span className="team-eyebrow">WORKSPACE INVITATIONS</span><h3>Invite people to the workspace</h3><p>Creating a link only creates the invitation; it does not email anyone or grant access. Share it with your teammate. They must open it, sign up or sign in, confirm their email if asked, and submit a join request. You approve or reject that request here in Team Center. No Vercel access is needed.</p></div></div>
   <form className="team-form-grid invitation-form" onSubmit={createInvitation}>
    <label>Email restriction (optional)<input type="email" value={inviteEmail} onChange={e=>setInviteEmail(e.target.value)} placeholder="Leave blank for a shareable link"/></label>
    <label>Eligible role<select value={inviteRole} onChange={e=>setInviteRole(e.target.value as Role)}>{invitationRoles.map(r=><option key={r} value={r}>{roleLabel[r]}</option>)}</select></label>
    <label>Department<select value={inviteDepartment} onChange={e=>setInviteDepartment(e.target.value)} required={inviteRole==="team_leader"||inviteRole==="assistant_team_leader"}><option value="">No department</option>{departments.filter(d=>role!=="team_leader"&&role!=="assistant_team_leader"||d.id===myDepartment).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
    <label>Expires after<select value={inviteExpiry} onChange={e=>setInviteExpiry(Number(e.target.value))}><option value={1}>1 day</option><option value={7}>7 days</option><option value={14}>14 days</option><option value={30}>30 days</option><option value={90}>90 days</option></select></label>
    <button className="button primary" disabled={busy}><Plus size={14}/> Create invitation link</button>
   </form>
   {inviteLink&&<div className="invite-link-result"><span>Copy or share this invitation link</span><code>{inviteLink}</code><button className="button secondary" type="button" onClick={async()=>{try{await navigator.clipboard.writeText(inviteLink);setNotice("Invitation link copied.");}catch{setError("Clipboard access is unavailable; select and copy the link.");}}}><Copy size={14}/> Copy link</button><button className="button primary" type="button" onClick={async()=>{try{if(navigator.share){await navigator.share({title:"Join our LUMVIK LEADS workspace",text:"You have been invited to join our team. Open this secure invitation link to request access.",url:inviteLink});}else{await navigator.clipboard.writeText(inviteLink);setNotice("Invitation link copied. Share it using your email or messaging app.");}}catch(e:any){if(e?.name!=="AbortError")setError("Could not open the share menu. Copy the link instead.");}}}><Send size={14}/> Share invitation</button></div>}
   <div className="invitation-list">{invitations.map(i=><article className="invitation-row" key={i.id}><div><strong>{i.email||"Anyone with this link"} · {roleLabel[i.company_role]}</strong><span>{i.department_name||"No department"} · {i.requested_email?("Requested by "+i.requested_email+" · "):""}{i.status==="Awaiting approval"&&i.requested_at?("Requested "+dateText(i.requested_at)):("Expires "+dateText(i.expires_at))}</span>{i.status==="Rejected"&&i.rejection_reason&&<small className="invitation-rejection">Reason: {i.rejection_reason}</small>}</div><span className={"invitation-status status-"+i.status.toLowerCase().replaceAll(" ","-")}>{i.status}</span>{i.status==="Pending"&&<button className="button secondary" disabled={busy} onClick={()=>void revokeInvitation(i.id)}>Revoke</button>}</article>)}{invitations.length===0&&<p className="team-empty">No invitations yet.</p>}</div>
  </section>}

  <section className="team-card"><div className="team-card-head"><div><span className="team-eyebrow">LEAD TRANSFERS</span><h3>Department transfer requests</h3><p>A lead remains in its current department until the receiving department's Team Leader accepts the request.</p></div></div>
   {(role==="team_leader"||role==="assistant_team_leader")&&myDepartment&&<form className="team-form-grid" onSubmit={requestLeadTransfer}>
    <label>Lead to transfer<select value={transferLead} onChange={e=>setTransferLead(e.target.value)} required><option value="">Choose a lead</option>{leads.filter(l=>l.department_id===myDepartment).map(l=><option key={l.id} value={l.id}>Lead · {l.id.slice(0,8)} · {l.status}</option>)}</select></label>
    <label>Destination department<select value={transferDepartment} onChange={e=>setTransferDepartment(e.target.value)} required><option value="">Choose department</option>{departments.filter(d=>d.id!==myDepartment).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
    <label>Note (optional)<input value={transferNote} onChange={e=>setTransferNote(e.target.value)} placeholder="Why does this lead need to move?"/></label>
    <button className="button primary" disabled={busy||!transferLead||!transferDepartment}>Request transfer</button>
   </form>}
   <div className="review-list">{transfers.map(t=>{const lead=leads.find(l=>l.id===t.lead_id);const source=departments.find(d=>d.id===t.source_department_id);const target=departments.find(d=>d.id===t.target_department_id);const canDecide=role==="team_leader"&&myDepartment===t.target_department_id&&t.status==="pending";const mine=t.source_department_id===myDepartment;return <article className="review-card" key={t.id}><div className="review-card-head"><strong>Lead {t.lead_id.slice(0,8)} · {source?.name||"Source"} → {target?.name||"Destination"}</strong><span className={"report-status "+(t.status==="declined"?"denied":t.status)}>{t.status}</span></div><p>{t.decision_note||"No note provided."}</p><small>{mine?"Requested by your department":"Incoming transfer request"} · {dateText(t.created_at)}</small>{canDecide&&<div className="review-actions"><button className="button primary" disabled={busy||!lead} onClick={()=>void decideLeadTransfer(t,"accepted")}>Accept &amp; transfer lead</button><button className="button secondary" disabled={busy} onClick={()=>void decideLeadTransfer(t,"declined")}>Decline</button></div>}</article>;})}{transfers.length===0&&<p className="team-empty">No lead transfer requests yet.</p>}</div>
  </section>

  <section className="team-card"><div className="team-card-head"><div><span className="team-eyebrow">DEPARTMENT VIEW</span><h3>Department performance</h3><p>{isManager?"Company-wide visibility across all departments.":"Your department's lead pipeline and activity."}</p></div><select className="team-select" value={currentDepartment} onChange={e=>setSelectedDepartment(e.target.value)}><option value="">Choose department</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
   {selectedDept?<><div className="department-metrics"><div><span>Department</span><strong>{selectedDept.name}</strong></div><div><span>Total leads</span><strong>{departmentLeads.length}</strong></div><div><span>Open pipeline</span><strong>₹{Math.round(openPipeline).toLocaleString("en-IN")}</strong></div><div><span>Team members</span><strong>{members.filter(m=>m.department_id===selectedDept.id).length}</strong></div></div>
   <div className="department-columns"><div><h4>Pipeline by stage</h4>{["New","Contacted","Qualified","Proposal Sent","Negotiation","Won","Lost"].map(stage=><div className="team-stage-row" key={stage}><span>{stage}</span><strong>{departmentLeads.filter(l=>l.status===stage).length}</strong><i><b style={{width:(departmentLeads.length?departmentLeads.filter(l=>l.status===stage).length/departmentLeads.length*100:0)+"%"}}/></i></div>)}</div><div><h4>Department members</h4>{members.filter(m=>m.department_id===selectedDept.id).map(m=><div className="compact-member" key={m.user_id}><span>{m.display_name||m.email}</span><strong>{roleLabel[m.company_role]}</strong></div>)}{isFounder&&<div className="report-setting"><label><input type="checkbox" checked={selectedDept.fortnightly_reports_required} onChange={e=>void setReporting(selectedDept,e.target.checked)}/> Require work reports every 14 days</label><small>Employees submit reports to management; managers can approve or return them with feedback.</small></div>}</div></div>
   </>:<p className="team-empty">Select a department to see its pipeline and team.</p>}
  </section>

  <div className="team-two-col">
   <section className="team-card"><div className="team-card-head"><div><span className="team-eyebrow">WORK REPORTS</span><h3>Fortnightly updates</h3><p>Submit the last 14 days of progress and remaining work.</p></div></div>
    {myDepartment?<form className="team-report-form" onSubmit={submitReport}><textarea rows={4} value={reportText} onChange={e=>setReportText(e.target.value)} placeholder="What did you complete? What is in progress? What is blocked? What will you do next?" required/><button className="button primary" disabled={busy||!reportText.trim()}><Send size={14}/> Submit report</button></form>:<p className="team-empty">You need a department assignment to submit a report.</p>}
    {myReports.slice(0,5).map(r=><div className="report-row" key={r.id}><div><strong>{r.period_start} – {r.period_end}</strong><p>{r.report_text}</p>{r.review_reason&&<small>Manager feedback: {r.review_reason}</small>}{r.remaining_work&&<small>Remaining work: {r.remaining_work}</small>}</div><span className={"report-status "+r.status}>{r.status}</span></div>)}
   </section>
   <section className="team-card"><div className="team-card-head"><div><span className="team-eyebrow">TEAM LEADER TO MANAGEMENT</span><h3>Raise a teammate concern</h3><p>Send a performance or support concern to the management review queue.</p></div></div>
    {role==="team_leader"||role==="assistant_team_leader"?<form className="team-report-form" onSubmit={raiseConcern}><textarea rows={4} value={concernText} onChange={e=>setConcernText(e.target.value)} placeholder="Describe the teammate, issue, impact and support needed. Avoid sharing unnecessary personal details." required/><button className="button secondary" disabled={busy||!concernText.trim()}><ShieldCheck size={14}/> Send to management</button></form>:<p className="team-empty">This reporting channel is available to department leaders.</p>}
   </section>
  </div>

  {isManager&&<section className="team-card"><div className="team-card-head"><div><span className="team-eyebrow">MANAGEMENT INBOX</span><h3>Reports requiring review <span className="team-count">{pendingReports.length}</span></h3><p>Founder, Co-founder and Managers can review. Decisions appear in the employee's report history.</p></div></div>
   {pendingReports.map(r=><div className="review-card" key={r.id}><div className="review-card-head"><strong>{peopleById.get(r.submitted_by)?.email||"Team member"}</strong><span>{departments.find(d=>d.id===r.department_id)?.name||"No department"} · {dateText(r.created_at)}</span></div><p>{r.report_text}</p><div className="review-inputs"><input placeholder="Reason / feedback (required when denying)" value={reviewDrafts[r.id]?.reason||""} onChange={e=>setReviewDrafts(p=>({...p,[r.id]:{...p[r.id],reason:e.target.value}}))}/><input placeholder="Remaining work / next steps" value={reviewDrafts[r.id]?.remaining||""} onChange={e=>setReviewDrafts(p=>({...p,[r.id]:{...p[r.id],remaining:e.target.value}}))}/></div><div className="review-actions"><button className="button primary" disabled={busy} onClick={()=>void reviewReport(r,"approved")}>Approve</button><button className="button secondary" disabled={busy||!(reviewDrafts[r.id]?.reason||"").trim()} onClick={()=>void reviewReport(r,"denied")}>Return with feedback</button></div></div>)}
   {pendingReports.length===0&&<p className="team-empty">No reports are waiting for review.</p>}
  </section>}

  {isManager&&<section className="team-card"><div className="team-card-head"><div><span className="team-eyebrow">MANAGEMENT NOTIFICATIONS</span><h3>Recently reviewed reports</h3><p>Approval and return decisions are visible to company leadership and the employee who submitted the report.</p></div></div>
   {reports.filter(r=>r.status!=="pending").slice(0,12).map(r=><div className="report-row" key={r.id}><div><strong>{peopleById.get(r.submitted_by)?.email||"Team member"} · {departments.find(d=>d.id===r.department_id)?.name||"Department"}</strong><p>{r.report_text}</p>{r.review_reason&&<small>Feedback: {r.review_reason}</small>}{r.remaining_work&&<small>Remaining work: {r.remaining_work}</small>}{r.reviewed_at&&<small>Reviewed {dateText(r.reviewed_at)}</small>}</div><span className={"report-status "+r.status}>{r.status}</span></div>)}
   {reports.every(r=>r.status==="pending")&&<p className="team-empty">No decisions have been recorded yet.</p>}
  </section>}

  <section className="team-card"><div className="team-card-head"><div><span className="team-eyebrow">TEAM COMMUNICATION</span><h3>Company chat</h3><p>Global conversation for everyone, plus private department channels.</p></div><div className="chat-tabs"><button className={channel==="global"?"active":""} onClick={()=>setChannel("global")}>Global</button><button className={channel==="department"?"active":""} onClick={()=>setChannel("department")} disabled={!myDepartment&&!isManager}>Department</button></div></div>
   {channel==="department"&&<div className="chat-department-select"><select className="team-select" value={currentDepartment} onChange={e=>setSelectedDepartment(e.target.value)}><option value="">Choose department</option>{departments.filter(d=>isManager||d.id===myDepartment).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select><span>Private to this department, with management visibility.</span></div>}
   <div className="team-chat-list">{messages.map(m=>{const person=peopleById.get(m.sender_id);return <article className={"team-chat-message "+(m.sender_id===user.id?"own":"")} key={m.id}><div className="team-chat-meta"><strong>{person?.display_name||person?.email||"Workspace member"}</strong><span>{person?roleLabel[person.company_role]:"Member"}{person?.department_name?" · "+person.department_name:""} · {dateText(m.created_at)}</span></div><p>{m.message}</p></article>;})}{messages.length===0&&<p className="team-empty">No messages yet. Start the conversation.</p>}</div>
   {typingUserIds.length>0&&<div className="team-chat-typing" aria-live="polite">{typingUserIds.length===1?((peopleById.get(typingUserIds[0])?.display_name)||"Someone")+" is typing…":typingUserIds.length===2?typingUserIds.map(id=>peopleById.get(id)?.display_name||"Someone").join(" and ")+" are typing…":"Several people are typing…"}</div>}
   <form className="team-chat-compose" onSubmit={sendMessage}><input value={message} onChange={e=>updateTyping(e.target.value)} onBlur={stopTyping} placeholder={channel==="global"?"Message everyone…":"Message this department…"} maxLength={5000} required/><button className="button primary" disabled={busy||!message.trim()}><Send size={14}/> Send</button></form>
  </section>

  <section className="team-card"><div className="team-card-head"><div><span className="team-eyebrow">ACTIVITY</span><h3>{isManager?"Company activity":"Department activity"}</h3><p>Recent lead updates visible to your role.</p></div></div>
   {visibleActivities.slice(0,15).map(a=><div className="team-activity-row" key={a.id}><span className="activity-dot"/><div><strong>{peopleById.get(a.actor_id||"")?.email||"Team member"}</strong><p>{a.body}</p><small>{dateText(a.created_at)} · Lead {a.lead_id.slice(0,8)}</small></div></div>)}
   {visibleActivities.length===0&&<p className="team-empty">No activity is available for this view yet.</p>}
  </section>
  <p className="team-footnote"><Clock3 size={13}/> Report decisions are shown here when refreshed. Automatic scheduled reminders and instant push notifications are not configured in this release.</p>
  {pendingRoleChange&&<div className="modal-backdrop"><section className="modal role-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="role-confirm-title"><div className="modal-head"><div><span className="eyebrow">CONFIRM ROLE CHANGE</span><h2 id="role-confirm-title">Update workspace permissions?</h2></div><button className="icon-btn" type="button" onClick={()=>setPendingRoleChange(null)} aria-label="Close confirmation"><X size={18}/></button></div><dl className="role-change-summary"><div><dt>Member</dt><dd>{members.find(m=>m.user_id===pendingRoleChange.userId)?.email||"Workspace member"}</dd></div><div><dt>Current role</dt><dd>{roleLabel[members.find(m=>m.user_id===pendingRoleChange.userId)?.company_role||"teammate"]}</dd></div><div><dt>Proposed role</dt><dd>{roleLabel[pendingRoleChange.role]}</dd></div><div><dt>Current department</dt><dd>{members.find(m=>m.user_id===pendingRoleChange.userId)?.department_name||"No department"}</dd></div><div><dt>Proposed department</dt><dd>{departments.find(d=>d.id===pendingRoleChange.departmentId)?.name||"No department"}</dd></div></dl><p className="role-confirm-copy">This change updates access to workspace features and information based on the selected role. Confirm only if these permissions are intended.</p><div className="modal-actions"><button className="button secondary" type="button" onClick={()=>setPendingRoleChange(null)}>Cancel</button><button className="button primary" type="button" disabled={busy} onClick={()=>void confirmRoleChange()}>{busy?"Saving…":"Confirm Role Change"}</button></div></section></div>}
 </div>;
}