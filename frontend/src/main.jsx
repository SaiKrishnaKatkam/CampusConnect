import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CalendarDays, MapPin, Users, Search, ChevronDown, School, Clock3, Plus, Pencil, Trash2, X, Check, ArrowRight, RefreshCw, UserRound, CircleAlert, CheckCircle2, Filter, TicketCheck, LayoutDashboard } from 'lucide-react';
import './style.css';

const configuredApiUrl = import.meta.env.VITE_API_URL?.trim();
const API = (configuredApiUrl || (import.meta.env.DEV ? 'http://localhost:5000' : ''))
  .replace(/\/+$/, '').replace(/\/api$/i, '');
async function call(path, options = {}) {
  if (!API) throw new Error('VITE_API_URL is missing. Set it to your HTTPS Render backend URL in Vercel.');
  if (import.meta.env.PROD && new URL(API).protocol !== 'https:') {
    throw new Error('VITE_API_URL must use HTTPS in production.');
  }
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* show a useful HTTP error below */ }
  if (!response.ok) {
    const detail = data?.error || data?.message || (text && text.length < 240 ? text : '');
    throw new Error(detail || `Request failed (${response.status})`);
  }
  if (data === null) throw new Error('The backend returned an empty or non-JSON response.');
  return data;
}
const idOf = x => String(x?.id ?? '');
const titleOf = e => e?.title || e?.event_name || e?.event_title || e?.name || 'Untitled event';
const eventDate = e => e?.date || e?.event_date || e?.starts_at || '';
const capacityOf = e => Number(e?.capacity ?? e?.seat_capacity ?? 0);
const statusOf = e => String(e?.status || 'Open').toLowerCase();
const userName = u => u?.full_name || u?.name || u?.display_name || u?.email || 'Campus member';
const userEmail = u => u?.email || 'Email unavailable';
const roleName = u => ['attendee', 'student'].includes(String(u?.role || '').toLowerCase()) ? 'Student' : String(u?.role || 'Campus member').replace(/^./, x => x.toUpperCase());
function prettyDate(value) { if (!value) return 'Date to be announced'; const d = new Date(value); return Number.isNaN(d.valueOf()) ? value : d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }); }
function prettyTime(e) { const start = e?.start_time || e?.startTime; const end = e?.end_time || e?.endTime; if (start && end) return `${start} – ${end}`; if (e?.time) return e.time; if (e?.starts_at) return new Date(e.starts_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return 'Time to be announced'; }
function initials(s) { return (s || 'CC').split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map(x => x[0]).join('').toUpperCase(); }

function App() {
  const [role, setRole] = useState(localStorage.getItem('cc-role') || 'Student');
  const [users, setUsers] = useState([]), [events, setEvents] = useState([]), [mine, setMine] = useState([]), [counts, setCounts] = useState({}), [roster, setRoster] = useState([]);
  const [selectedUser, setSelectedUser] = useState(localStorage.getItem('cc-user') || '');
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [search, setSearch] = useState(''), [category, setCategory] = useState('All categories'), [tab, setTab] = useState('Discover');
  const [dialog, setDialog] = useState(null), [busy, setBusy] = useState(false), [openMenu, setOpenMenu] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState('');
  const user = users.find(u => idOf(u) === selectedUser) || null;
  const usersForRole = useMemo(() => users.filter(u => role === 'Student'
    ? ['attendee', 'student'].includes(String(u.role || '').toLowerCase())
    : String(u.role || '').toLowerCase() === 'organizer'), [users, role]);

  const refresh = useCallback(async (initial = false) => {
    if (initial) setLoading(true);
    try {
      const [nextEvents, nextUsers] = await Promise.all([call('/api/events'), call('/api/users')]);
      const ev = Array.isArray(nextEvents) ? nextEvents : [];
      const us = Array.isArray(nextUsers) ? nextUsers : [];
      setEvents(ev); setUsers(us); setError('');
      const saved = localStorage.getItem('cc-user');
      if ((!selectedUser || !us.some(u => idOf(u) === selectedUser)) && saved && us.some(u => idOf(u) === saved)) setSelectedUser(saved);
      if (!selectedUser && us.length) setSelectedUser(idOf(us[0]));
      const rosterEntries = await Promise.all(ev.map(async e => {
        try { return [idOf(e), await call(`/api/events/${encodeURIComponent(idOf(e))}/registrations`)]; }
        catch { return [idOf(e), []]; }
      }));
      const nextCounts = Object.fromEntries(rosterEntries.map(([id, rows]) => [id, Array.isArray(rows) ? rows.length : 0]));
      setCounts(nextCounts);
      if (selectedUser) {
        try { const mineRows = await call(`/api/me/registrations?user_id=${encodeURIComponent(selectedUser)}`); setMine(Array.isArray(mineRows) ? mineRows : []); }
        catch (e) { setMine([]); setError(e.message); }
      } else setMine([]);
      if (selectedEvent) {
        try { const rows = await call(`/api/events/${encodeURIComponent(selectedEvent)}/registrations`); setRoster(Array.isArray(rows) ? rows : []); }
        catch (e) { setError(e.message); }
      }
    } catch (e) { setError(e.message); }
    finally { if (initial) setLoading(false); }
  }, [selectedUser, selectedEvent]);

  useEffect(() => { refresh(true); }, []); // initial fetch
  useEffect(() => { const timer = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 12000); const onFocus = () => refresh(); window.addEventListener('focus', onFocus); return () => { clearInterval(timer); window.removeEventListener('focus', onFocus); }; }, [refresh]);
  useEffect(() => { localStorage.setItem('cc-role', role); setTab(role === 'Student' ? 'Discover' : 'My events'); setSelectedEvent(''); }, [role]);
  useEffect(() => {
    if (usersForRole.length && !usersForRole.some(u => idOf(u) === selectedUser)) setSelectedUser(idOf(usersForRole[0]));
  }, [usersForRole, selectedUser]);
  useEffect(() => { if (selectedUser) { localStorage.setItem('cc-user', selectedUser); refresh(); } }, [selectedUser]);

  const registrations = useMemo(() => new Set(mine.map(r => String(r.event_id ?? r.events?.id))), [mine]);
  const categories = useMemo(() => ['All categories', ...new Set(events.map(e => e.category).filter(Boolean))], [events]);
  const visibleEvents = useMemo(() => events.filter(e => {
    const matchesText = `${titleOf(e)} ${e.organizer_name || e.organizer || ''} ${e.location || ''} ${e.description || ''}`.toLowerCase().includes(search.toLowerCase());
    const matchesCategory = category === 'All categories' || e.category === category;
    return matchesText && matchesCategory;
  }), [events, search, category]);
  const organizerEvents = role === 'Organizer' && selectedUser
    ? events.filter(e => !e.organizer_id || String(e.organizer_id) === selectedUser)
    : events;
  const registeredCount = id => counts[id] ?? 0;

  async function act(fn, success) {
    setBusy(true); setError(''); setNotice('');
    try { await fn(); setNotice(success); await refresh(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function register(e) {
    if (!user) { setError('Choose a student in the user switcher first.'); return; }
    await act(() => call('/api/registrations', { method: 'POST', body: JSON.stringify({ user_id: selectedUser, event_id: idOf(e) }) }), `Registered for ${titleOf(e)}.`);
  }
  async function deregister(reg) {
    const rid = reg.id;
    if (!rid) { setError('This registration does not include its registration ID.'); return; }
    await act(() => call(`/api/registrations/${encodeURIComponent(rid)}`, { method: 'DELETE' }), 'Registration cancelled.');
  }
  async function saveEvent(payload, existing) {
    const method = existing ? 'PUT' : 'POST'; const path = existing ? `/api/events/${encodeURIComponent(idOf(existing))}` : '/api/events';
    await act(() => call(path, { method, body: JSON.stringify({ ...payload, organizer_id: selectedUser }) }), existing ? 'Event updated.' : 'Event created.'); setDialog(null);
  }
  async function closeEvent(e) { await act(() => call(`/api/events/${encodeURIComponent(idOf(e))}`, { method: 'PATCH', body: JSON.stringify({ status: statusOf(e) === 'closed' ? 'Open' : 'Closed' }) }), statusOf(e) === 'closed' ? 'Registration reopened.' : 'Event registration closed.'); }
  async function deleteEvent(e) { if (!window.confirm(`Delete “${titleOf(e)}” and its registrations?`)) return; await act(() => call(`/api/events/${encodeURIComponent(idOf(e))}`, { method: 'DELETE' }), 'Event deleted.'); if (selectedEvent === idOf(e)) setSelectedEvent(''); }
  async function showRoster(e) { setSelectedEvent(idOf(e)); try { const rows = await call(`/api/events/${encodeURIComponent(idOf(e))}/registrations`); setRoster(Array.isArray(rows) ? rows : []); } catch (x) { setError(x.message); } }

  const myEvents = mine.map(r => ({ ...r.events, id: r.event_id || r.events?.id, registration: r })).filter(e => e.id);
  const openEvents = events.filter(e => statusOf(e) !== 'closed' && statusOf(e) !== 'cancelled' && registeredCount(idOf(e)) < capacityOf(e)).length;
  return <div className="app-shell">
    <header className="topbar"><div className="topbar-inner"><a className="brand" href="#top"><span className="brand-icon"><School size={20}/></span><span>CampusConnect</span></a><nav className="desktop-nav"><button className={tab === (role === 'Student' ? 'Discover' : 'My events') ? 'nav-link active' : 'nav-link'} onClick={() => setTab(role === 'Student' ? 'Discover' : 'My events')}><LayoutDashboard size={15}/>{role === 'Student' ? 'Discover' : 'My events'}</button>{role === 'Student' && <button className={tab === 'My registrations' ? 'nav-link active' : 'nav-link'} onClick={() => setTab('My registrations')}><TicketCheck size={15}/>My registrations</button>}</nav>
      <div className="user-tools"><span className="role-tag">{role} portal</span><div className="switch-wrap"><button className="switcher" onClick={() => setOpenMenu(!openMenu)}><UserRound size={16}/><span>{user ? userName(user) : `Choose ${role.toLowerCase()}`}</span><ChevronDown size={15}/></button>{openMenu && <div className="switch-menu"><div className="menu-heading">Switch role</div>{['Student','Organizer'].map(r => <button key={r} onClick={() => { setRole(r); setOpenMenu(false); }} className={role === r ? 'menu-option chosen' : 'menu-option'}>{r}{role === r && <Check size={15}/>}</button>)}<div className="menu-heading">Select {role.toLowerCase()}</div><div className="user-options">{usersForRole.map(u => <button key={idOf(u)} className={selectedUser === idOf(u) ? 'menu-option chosen' : 'menu-option'} onClick={() => { setSelectedUser(idOf(u)); setOpenMenu(false); }}>{userName(u)}<small>{roleName(u)} · {userEmail(u)}</small>{selectedUser === idOf(u) && <Check size={15}/>}</button>)}</div>{usersForRole.length === 0 && <p className="menu-empty">No {role.toLowerCase()} accounts returned by the API.</p>}</div>}</div></div>
    </div></header>
    <main id="top" className="main-wrap">
      <section className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-dot"/>{role} Portal</div><h1>{role === 'Student' ? 'Find your next campus moment.' : 'Bring your campus ideas to life.'}</h1><p className="lede">{role === 'Student' ? 'Explore what’s happening around campus and save your spot.' : 'Manage your events, track signups, and keep your community in the loop.'}</p></div>{role === 'Organizer' && <button className="button primary" onClick={() => setDialog({ type: 'event' })}><Plus size={17}/>Create event</button>}</section>
      {error && <div className="alert error-alert"><CircleAlert size={18}/><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss"><X size={16}/></button></div>}
      {notice && <div className="alert success-alert"><CheckCircle2 size={18}/><span>{notice}</span><button onClick={() => setNotice('')} aria-label="Dismiss"><X size={16}/></button></div>}
      {!user && !loading && <div className="alert info-alert"><UserRound size={18}/>Choose a user from the switcher to see their registrations and manage events.</div>}
      {role === 'Student' ? <>
        <section className="stats-grid"><Stat icon={<CalendarDays/>} label="Open events" value={openEvents}/><Stat icon={<TicketCheck/>} label="Your registrations" value={mine.length}/><Stat icon={<MapPin/>} label="Categories" value={Math.max(0, categories.length - 1)}/></section>
        <div className="section-head"><div><h2>{tab === 'My registrations' ? 'Your registrations' : 'Explore events'}</h2><p>{tab === 'My registrations' ? 'Your upcoming campus plans, all in one place.' : 'Find an event that fits your interests.'}</p></div><span className="live-label"><i/>Live updates</span></div>
        {tab !== 'My registrations' && <div className="filterbar"><label className="searchbox"><Search size={18}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search events, places, or organizers"/></label><label className="category-select"><Filter size={16}/><select value={category} onChange={e => setCategory(e.target.value)}>{categories.map(c => <option key={c}>{c}</option>)}</select></label></div>}
        <div className="event-grid">{(tab === 'My registrations' ? myEvents : visibleEvents).map(e => <EventCard key={idOf(e)} event={e} count={registeredCount(idOf(e))} registered={tab === 'My registrations' || registrations.has(idOf(e))} busy={busy} onRegister={() => register(e)} onCancel={() => deregister(e.registration || mine.find(r => String(r.event_id) === idOf(e)))}/>)}</div>
        {!loading && (tab === 'My registrations' ? myEvents : visibleEvents).length === 0 && <Empty icon={<CalendarDays/>} title={tab === 'My registrations' ? 'No registrations yet' : 'No events match your search'} detail={tab === 'My registrations' ? 'Browse campus events and register to see them here.' : 'Try another search or clear your category filter.'} action={tab === 'My registrations' && <button className="button primary" onClick={() => setTab('Discover')}>Explore events<ArrowRight size={16}/></button>}/>}
      </> : <>
        <section className="stats-grid"><Stat icon={<CalendarDays/>} label="Your events" value={organizerEvents.length}/><Stat icon={<Users/>} label="Total applicants" value={organizerEvents.reduce((s,e) => s + registeredCount(idOf(e)), 0)}/><Stat icon={<TicketCheck/>} label="Open registration" value={organizerEvents.filter(e => statusOf(e) !== 'closed').length}/></section>
        <div className="section-head"><div><h2>Event management</h2><p>Create events and keep an eye on registrations.</p></div><span className="live-label"><i/>Live updates</span></div>
        <div className="organizer-list">{organizerEvents.map(e => <OrganizerRow key={idOf(e)} event={e} count={registeredCount(idOf(e))} onEdit={() => setDialog({ type: 'event', event: e })} onDelete={() => deleteEvent(e)} onClose={() => closeEvent(e)} onRoster={() => showRoster(e)}/>)}</div>
        {!loading && organizerEvents.length === 0 && <Empty icon={<CalendarDays/>} title="No events created yet" detail="Start with an event your campus community will love." action={<button className="button primary" onClick={() => setDialog({ type: 'event' })}><Plus size={16}/>Create event</button>}/>}
        {selectedEvent && <section className="roster-panel"><div className="roster-top"><div><div className="eyebrow">PARTICIPANTS</div><h2>{titleOf(events.find(e => idOf(e) === selectedEvent) || {})}</h2><p>{roster.length} registered student{roster.length === 1 ? '' : 's'}</p></div><button className="icon-button" onClick={() => setSelectedEvent('')} aria-label="Close participants"><X size={18}/></button></div>{roster.length ? <div className="participant-list">{roster.map((r,i) => { const u = r.users || r.user || {}; return <div className="participant" key={r.id || i}><div className="avatar">{initials(userName(u))}</div><div className="participant-info"><strong>{u.full_name || u.name || 'Student attendee'}</strong><span>{roleName(u)} · {userEmail(u)}</span></div><span className="registration-date">{r.created_at ? prettyDate(r.created_at) : 'Registered'}</span></div>; })}</div> : <p className="empty-roster">No students registered yet. Applicant count: 0.</p>}</section>}
      </>}
      {loading && <div className="loading-row"><span className="spinner"/>Loading live campus data…</div>}
      <footer><span>CampusConnect · Made for campus communities</span><button onClick={() => refresh()}><RefreshCw size={14}/>Refresh data</button></footer>
    </main>
    {dialog?.type === 'event' && <EventDialog event={dialog.event} busy={busy} onClose={() => setDialog(null)} onSave={payload => saveEvent(payload, dialog.event)}/>}
  </div>;
}

function Stat({icon,label,value}) { return <article className="stat-card"><div className="stat-top"><span>{label}</span><span className="stat-icon">{icon}</span></div><strong>{value}</strong></article>; }
function EventCard({event:e,count,registered,busy,onRegister,onCancel}) {
  const capacity = capacityOf(e), closed = ['closed','cancelled','canceled'].includes(statusOf(e)), full = capacity > 0 && count >= capacity;
  const remaining = capacity > 0 ? Math.max(0, capacity-count) : null;
  return <article className="event-card"><div className="card-banner"><div className="banner-pattern"/><span className="category-pill">{e.category || 'Campus'}</span><div className="date-tile"><b>{eventDate(e) ? new Date(eventDate(e)).getDate() || '—' : '—'}</b><span>{eventDate(e) ? new Date(eventDate(e)).toLocaleString(undefined,{month:'short'}) : 'DATE'}</span></div><span className={'event-state '+(closed?'closed':full?'full':'open')}>{closed?'Closed':full?'Full':'Open'}</span></div><div className="event-content"><h3>{titleOf(e)}</h3><p className="event-description">{e.description || 'Join your campus community for this upcoming event.'}</p><div className="event-meta"><span><CalendarDays size={15}/>{prettyDate(eventDate(e))}</span><span><Clock3 size={15}/>{prettyTime(e)}</span><span><MapPin size={15}/>{e.location || 'Location to be announced'}</span></div><div className="capacity-row"><div><span className="capacity-label">Seats filled</span><b>{count}{capacity > 0 ? ` / ${capacity}` : ''}</b></div><span className="remaining">{remaining === null ? `${count} registered` : `${remaining} ${remaining === 1 ? 'seat' : 'seats'} left`}</span></div>{capacity > 0 && <div className="progress"><i style={{width:`${Math.min(100,count/capacity*100)}%`}}/></div>}<div className="card-actions">{registered ? <><span className="registered-label"><CheckCircle2 size={16}/>Registered</span><button className="button subtle" disabled={busy} onClick={onCancel}>Cancel registration</button></> : <button className="button primary wide" disabled={busy || closed || full} onClick={onRegister}>{closed?'Registration closed':full?'Event is full':'Register now'}<ArrowRight size={16}/></button>}</div></div></article>;
}
function OrganizerRow({event:e,count,onEdit,onDelete,onClose,onRoster}) { const cap=capacityOf(e); const closed=statusOf(e)==='closed'; return <article className="org-row"><div className="org-main"><div className="org-icon"><CalendarDays size={20}/></div><div className="org-details"><div className="org-heading"><h3>{titleOf(e)}</h3><span className={'event-state '+(closed?'closed':'open')}>{closed?'Closed':'Open'}</span></div><p>{e.category || 'Campus event'} <span>·</span> {prettyDate(eventDate(e))} <span>·</span> {e.location || 'Location pending'}</p><div className="org-capacity"><span>{count}{cap ? ` / ${cap}` : ''} applicants</span>{cap > 0 && <div className="progress"><i style={{width:`${Math.min(100,count/cap*100)}%`}}/></div>}</div></div></div><div className="org-actions"><button className="button outline" onClick={onRoster}><Users size={15}/>Participants <b>{count}</b></button><button className="icon-button" title="Edit event" onClick={onEdit}><Pencil size={16}/></button><button className="icon-button" title={closed?'Reopen registration':'Close registration'} onClick={onClose}><X size={17}/></button><button className="icon-button danger-icon" title="Delete event" onClick={onDelete}><Trash2 size={16}/></button></div></article>; }
function Empty({icon,title,detail,action}) { return <div className="empty-state"><span className="empty-icon">{icon}</span><h3>{title}</h3><p>{detail}</p>{action}</div>; }
function EventDialog({event:e,busy,onClose,onSave}) {
  const [form,setForm]=useState({title:e?.title||'',description:e?.description||'',category:e?.category||'Technology',date:String(e?.date||e?.event_date||'').slice(0,10),start_time:e?.start_time||e?.startTime||'',end_time:e?.end_time||e?.endTime||'',location:e?.location||'',capacity:e?.capacity??''});
  const change = ev => setForm({...form,[ev.target.name]:ev.target.value});
  function submit(ev) { ev.preventDefault(); const { date, ...rest } = form; const payload={...rest,event_date:date,capacity:Number(form.capacity)}; if (e?.status) payload.status=e.status; onSave(payload); }
  return <div className="modal-backdrop" onMouseDown={ev => ev.target===ev.currentTarget && onClose()}><form className="event-modal" onSubmit={submit}><div className="modal-head"><div><div className="eyebrow">EVENT DETAILS</div><h2>{e?'Edit event':'Create an event'}</h2><p>Share the details so students can plan to join.</p></div><button type="button" className="icon-button" onClick={onClose}><X size={18}/></button></div><div className="form-grid"><label className="span-two">Event title<input name="title" required maxLength="120" value={form.title} onChange={change} placeholder="e.g. Campus innovation showcase"/></label><label>Category<select name="category" value={form.category} onChange={change}>{['Technology','Design','Career','Cultural','Research','Workshop','Sports','Other'].map(x=><option key={x}>{x}</option>)}</select></label><label>Capacity<input type="number" name="capacity" min="1" required value={form.capacity} onChange={change}/></label><label>Date<input type="date" name="date" required value={form.date} onChange={change}/></label><label>Location<input name="location" required value={form.location} onChange={change} placeholder="Building or online"/></label><label>Start time<input type="time" name="start_time" value={form.start_time} onChange={change}/></label><label>End time<input type="time" name="end_time" value={form.end_time} onChange={change}/></label><label className="span-two">Description<textarea name="description" rows="4" value={form.description} onChange={change} placeholder="What can attendees expect?"/></label></div><div className="modal-footer"><button className="button subtle" type="button" onClick={onClose}>Cancel</button><button className="button primary" disabled={busy}>{busy?'Saving…':e?'Save changes':'Create event'}<ArrowRight size={16}/></button></div></form></div>;
}

createRoot(document.getElementById('root')).render(<App/>);
