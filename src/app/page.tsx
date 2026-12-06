"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { createClient, SupabaseClient, User } from "@supabase/supabase-js";
import { ArrowDownToLine, ArrowUpRight, Bell, Plus, Search, Users, Target, TrendingUp, Zap, X, LogOut, LoaderCircle } from "lucide-react";

type Lead = { id:string; name:string; company:string; email:string; source:string; status:"New"|"Contacted"|"Qualified"|"Won"|"Lost"; value:number; date:string };
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const supabase: SupabaseClient | null = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;
const money = (n:number) => new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format(n);
const statuses = ["All leads","New","Contacted","Qualified","Won","Lost"] as const;

export default function Home() {
  const [user,setUser] = useState<User|null>(null);
  const [workspaceId,setWorkspaceId] = useState<string|null>(null);
  const [leads,setLeads] = useState<Lead[]>([]);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [mode,setMode] = useState<"signin"|"signup">("signin");
  const [email,setEmail] = useState("");
  const [password,setPassword] = useState("");
  const [filter,setFilter] = useState("All leads");
  const [query,setQuery] = useState("");
  const [showAdd,setShowAdd] = useState(false);
  const [newLead,setNewLead] = useState({name:"",company:"",email:"",value:""});

  async function loadWorkspace(currentUser:User) {
    if (!supabase) return;
    setLoading(true); setError("");
    try {
      const {data:members,error:memberError} = await supabase.from("workspace_members").select("workspace_id").eq("user_id",currentUser.id).limit(1);
      if (memberError) throw memberError;
      let id = members?.[0]?.workspace_id as string|undefined;
      if (!id) {
        const {data:workspace,error:createError} = await supabase.from("workspaces").insert({name:"My Workspace",owner_id:currentUser.id}).select("id").single();
        if (createError) throw createError;
        id = workspace.id;
        const {error:joinError} = await supabase.from("workspace_members").insert({workspace_id:id,user_id:currentUser.id,role:"owner"});
        if (joinError) throw joinError;
      }
      if (!id) throw new Error("Workspace could not be created or found.");
      setWorkspaceId(id);
      const {data:rows,error:leadsError} = await supabase.from("leads").select("id,name,company,email,source,status,estimated_value,created_at").eq("workspace_id",id).order("created_at",{ascending:false});
      if (leadsError) throw leadsError;
      setLeads((rows||[]).map((r:any)=>({id:r.id,name:r.name,company:r.company||"",email:r.email||"",source:r.source||"Manual",status:r.status,value:Number(r.estimated_value)||0,date:new Date(r.created_at).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"})})));
    } catch (e:any) { setError(e.message || "Could not load your workspace."); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    supabase.auth.getSession().then(({data}) => {
      if (data.session?.user) { setUser(data.session.user); void loadWorkspace(data.session.user); }
      else setLoading(false);
    });
    const {data:{subscription}} = supabase.auth.onAuthStateChange((_event,session) => {
      setUser(session?.user ?? null);
      if (session?.user) void loadWorkspace(session.user);
      else { setWorkspaceId(null); setLeads([]); setLoading(false); }
    });
    return () => subscription.unsubscribe();
  }, []);

  async function authenticate(e:FormEvent) {
    e.preventDefault(); if (!supabase) return;
    setBusy(true); setError(""); setNotice("");
    const result = mode==="signup"
      ? await supabase.auth.signUp({email,password})
      : await supabase.auth.signInWithPassword({email,password});
    if (result.error) setError(result.error.message);
    else if (mode==="signup" && !result.data.session) setNotice("Account created. Check your email to confirm your address, then sign in.");
    setBusy(false);
  }

  async function addLead(e:FormEvent) {
    e.preventDefault(); if (!supabase || !workspaceId || !user || !newLead.name.trim()) return;
    setBusy(true); setError("");
    const {data,error:insertError} = await supabase.from("leads").insert({
      workspace_id:workspaceId, created_by:user.id, name:newLead.name.trim(),
      company:newLead.company.trim()||null, email:newLead.email.trim()||null,
      source:"Manual", status:"New", estimated_value:Number(newLead.value)||0
    }).select("id,name,company,email,source,status,estimated_value,created_at").single();
    if (insertError) setError(insertError.message);
    else {
      setLeads(prev=>[{id:data.id,name:data.name,company:data.company||"",email:data.email||"",source:data.source,status:data.status,value:Number(data.estimated_value)||0,date:"Just now"},...prev]);
      setNewLead({name:"",company:"",email:"",value:""}); setShowAdd(false); setFilter("All leads");
    }
    setBusy(false);
  }

  const filtered = useMemo(()=>leads.filter(l=>(filter==="All leads"||l.status===filter)&&[l.name,l.company,l.email,l.source].join(" ").toLowerCase().includes(query.toLowerCase())),[leads,filter,query]);
  const total = leads.reduce((sum,l)=>sum+l.value,0);
  const won = leads.filter(l=>l.status==="Won").length;
  const conversion = leads.length ? Math.round(won/leads.length*100) : 0;

  function exportCsv() {
    const rows=[["Name","Company","Email","Source","Status","Value"],...leads.map(l=>[l.name,l.company,l.email,l.source,l.status,String(l.value)])];
    const csv=rows.map(r=>r.map(v=>'"'+v.replace(/"/g,'""')+'"').join(",")).join("\n");
    const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"})); a.download="lumvik-leads.csv"; a.click(); URL.revokeObjectURL(a.href);
  }

  if (!supabase) return <div className="auth-screen"><div className="auth-card"><div className="brand-mark">L</div><p className="eyebrow">LUMVIK LEADS</p><h1>Connect your workspace</h1><p className="auth-copy">Add your Supabase project URL and publishable key to your deployment environment to enable secure sign-in and database access.</p><div className="setup-steps"><strong>Vercel → Project → Settings → Environment Variables</strong><code>NEXT_PUBLIC_SUPABASE_URL</code><code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code><span>Then redeploy the project.</span></div></div></div>;

  if (!user) return <div className="auth-screen"><form className="auth-card" onSubmit={authenticate}><div className="brand-mark">L</div><p className="eyebrow">LUMVIK LEADS</p><h1>{mode==="signin"?"Welcome back.":"Create your workspace."}</h1><p className="auth-copy">A clearer way to manage every opportunity.</p>
    {error&&<div className="error-banner">{error}</div>}{notice&&<div className="success-banner">{notice}</div>}
    <label>Email address<input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@company.com"/></label>
    <label>Password<input type="password" required minLength={6} autoComplete={mode==="signup"?"new-password":"current-password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 6 characters"/></label>
    <button className="button primary auth-submit" disabled={busy}>{busy?<LoaderCircle className="spin" size={16}/>:null}{mode==="signin"?"Sign in":"Create account"}</button>
    <p className="auth-switch">{mode==="signin"?"New to LUMVIK LEADS?":"Already have an account?"} <button type="button" onClick={()=>{setMode(mode==="signin"?"signup":"signin");setError("");setNotice("");}}>{mode==="signin"?"Create an account":"Sign in"}</button></p>
  </form></div>;

  return <div className="app-shell"><aside className="sidebar"><div className="brand"><div className="brand-mark">L</div><div><div className="brand-name">LUMVIK<span>®</span></div><div className="brand-sub">LEADS WORKSPACE</div></div></div><div className="workspace"><div className="workspace-icon">L</div><div className="workspace-copy"><strong>My Workspace</strong><span>Connected</span></div></div><div className="nav-label">WORKSPACE</div><nav className="nav"><div className="nav-item active"><Target size={17}/>Overview</div><div className="nav-item"><Users size={17}/>Leads<span className="nav-count">{leads.length}</span></div></nav><div className="sidebar-bottom"><div className="profile"><div className="avatar user-avatar">{(user.email||"U").slice(0,1).toUpperCase()}</div><div className="profile-info"><strong>{user.email}</strong><span>Workspace owner</span></div><button className="signout" title="Sign out" onClick={()=>supabase.auth.signOut()}><LogOut size={16}/></button></div></div></aside>
    <main className="main"><header className="topbar"><div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><strong>Overview</strong></div><div className="top-actions"><span className="connected-label">● DATABASE CONNECTED</span><div className="avatar user-avatar small">{(user.email||"U").slice(0,1).toUpperCase()}</div></div></header>
    <div className="content"><div className="welcome-row"><div><div className="eyebrow"><span className="live-dot"/> YOUR BUSINESS AT A GLANCE</div><h1>Your leads, in one place. <span className="wave">✳</span></h1><p className="subheading">Track every enquiry and opportunity across your business.</p></div><div className="welcome-actions"><button className="button secondary" onClick={exportCsv}><ArrowDownToLine size={16}/> Export</button><button className="button primary" onClick={()=>setShowAdd(true)}><Plus size={17}/> Add lead</button></div></div>
      {error&&<div className="error-banner">{error}</div>}
      {loading?<div className="loading-panel"><LoaderCircle className="spin" size={20}/> Loading your workspace…</div>:<>
      <section className="metrics"><Metric icon={<Users size={17}/>} label="Total leads" value={String(leads.length)}/><Metric icon={<Target size={17}/>} label="Pipeline value" value={money(total)}/><Metric icon={<TrendingUp size={17}/>} label="Won deals" value={String(won)}/><Metric icon={<Zap size={17}/>} label="Conversion rate" value={conversion+"%"}/></section>
      <section className="panel leads-panel"><div className="panel-head leads-heading"><div><h2>All leads</h2><p>Your opportunities, synced securely with Supabase.</p></div><span className="sync-pill">Live database</span></div><div className="table-toolbar"><div className="tabs">{statuses.map(s=><button key={s} onClick={()=>setFilter(s)} className={filter===s?"tab active-tab":"tab"}>{s}{s==="All leads"&&<span>{leads.length}</span>}</button>)}</div><div className="table-tools"><label className="table-search"><Search size={15}/><input placeholder="Search leads..." value={query} onChange={e=>setQuery(e.target.value)}/></label></div></div><div className="table-wrap"><table><thead><tr><th>NAME</th><th>STATUS</th><th>SOURCE</th><th>EST. VALUE</th><th>DATE ADDED</th></tr></thead><tbody>{filtered.map(l=><tr key={l.id}><td><div className="lead-person"><div className="avatar avatar-violet">{l.name.split(" ").map(x=>x[0]).join("").slice(0,2).toUpperCase()}</div><div><strong>{l.name}</strong><span>{l.company||l.email||"—"}</span></div></div></td><td><span className={"status status-"+l.status.toLowerCase()}><i/>{l.status}</span></td><td className="muted-cell">{l.source}</td><td className="value-cell">{money(l.value)}</td><td className="muted-cell">{l.date}</td></tr>)}</tbody></table>{filtered.length===0&&<div className="empty-state">{leads.length===0?"No leads yet. Add your first lead to get started.":"No leads match your search."}</div>}</div><div className="table-footer"><span>Showing <strong>{filtered.length}</strong> of <strong>{leads.length}</strong> leads</span></div></section></>}
      <footer className="footer"><span>© 2026 LUMVIK LEADS</span><span>Built for businesses that move forward ✳</span><span>v0.2.0</span></footer>
    </div></main>
    {showAdd&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowAdd(false)}}><form className="modal" onSubmit={addLead}><div className="modal-head"><div><span className="eyebrow">NEW OPPORTUNITY</span><h2>Add a lead</h2><p>This lead will be saved to your workspace.</p></div><button type="button" className="icon-btn" onClick={()=>setShowAdd(false)}><X size={18}/></button></div><label>Full name<input required autoFocus placeholder="e.g. Alex Morgan" value={newLead.name} onChange={e=>setNewLead({...newLead,name:e.target.value})}/></label><label>Company<input placeholder="Company name" value={newLead.company} onChange={e=>setNewLead({...newLead,company:e.target.value})}/></label><label>Email address<input type="email" placeholder="alex@company.com" value={newLead.email} onChange={e=>setNewLead({...newLead,email:e.target.value})}/></label><label>Estimated deal value (INR)<input type="number" min="0" placeholder="5000" value={newLead.value} onChange={e=>setNewLead({...newLead,value:e.target.value})}/></label><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setShowAdd(false)}>Cancel</button><button type="submit" className="button primary" disabled={busy}>{busy?"Saving…":"Create lead"}</button></div></form></div>}
  </div>;
}

function Metric({icon,label,value}:{icon:React.ReactNode;label:string;value:string}) { return <div className="metric-card"><div className="metric-top"><span className="metric-icon">{icon}</span></div><div className="metric-label">{label}</div><div className="metric-value">{value}</div><div className="metric-foot"><span className="metric-note">Synced from your workspace</span></div></div>; }
