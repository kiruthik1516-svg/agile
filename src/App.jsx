import { useEffect, useState } from 'react';

const api = async (path, token, options = {}) => {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...options.headers },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'Request failed.');
  return body;
};

const iconPaths = {
  grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
  board: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/></>,
  stack: <><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/></>,
  report: <><path d="M4 19V5M4 19h17"/><path d="m7 15 4-4 3 2 6-7"/></>,
  plus: <><path d="M12 5v14M5 12h14"/></>,
  arrow: <><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></>,
  spark: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/></>,
  download: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/></>,
  logout: <><path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/></>,
  check: <path d="m5 12 4 4L19 6"/>,
  refresh: <><path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M5.6 9a7 7 0 0 1 11.6-2L20 12M4 12l2.8 5a7 7 0 0 0 11.6-2"/></>,
  clip: <><path d="m21.4 11.2-8.5 8.5a5 5 0 0 1-7.1-7.1l9.2-9.2a3.3 3.3 0 0 1 4.7 4.7L10.5 18a1.7 1.7 0 0 1-2.4-2.4l8.5-8.5"/></>,
  menu: <><path d="M4 6h16M4 12h16M4 18h16"/></>,
};

function Icon({ name, size = 17 }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{iconPaths[name]}</svg>;
}

const statuses = ['todo', 'progress', 'review', 'done'];
const statusNames = { todo: 'To do', progress: 'In progress', review: 'In review', done: 'Done' };
const allTasks = (project) => (project?.epics || []).flatMap((epic) => epic.stories.flatMap((story) => story.tasks.map((task) => ({ ...task, epic, story }))));

function download(name, text, type = 'text/markdown') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

function investQuality(story) {
  const flags = [];
  const criteria = story.acceptanceCriteria || [];
  if (!/^As a .+, I can .+/i.test(story.title || '')) flags.push('Use a user-focused story statement.');
  if ((story.title || '').length < 24) flags.push('Clarify who benefits and what changes.');
  if (criteria.length < 2 || criteria.some((item) => String(item).trim().length < 15)) flags.push('Add observable acceptance criteria.');
  if ((story.description || '').length < 30) flags.push('Explain the expected outcome and keep scope focused.');
  return { investScore: Math.max(0, 5 - flags.length), investFlags: flags };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

async function downloadProtectedFile(token, url) {
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error('You do not have access to this screenshot.');
  const objectUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = 'proof-of-work';
  link.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
}

function exportProject(project) {
  const lines = [`# ${project.title}`, '', project.description, '', `Duration: ${project.weeks} weeks`, ''];
  project.epics.forEach((epic) => {
    lines.push(`## Epic: ${epic.title}`, '', epic.goal, '');
    epic.stories.forEach((story) => {
      lines.push(`### ${story.title}`, '', story.description, '', `Sprint week: ${story.sprint_week}`, '', 'Acceptance criteria:');
      story.acceptanceCriteria.forEach((item) => lines.push(`- [ ] ${item}`));
      lines.push('', 'Tasks:');
      story.tasks.forEach((task) => lines.push(`- [ ] ${task.title}`));
      lines.push('');
    });
  });
  download(`${project.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-agile-plan.md`, lines.join('\n'));
}

function Login({ onLogin }) {
  const [email, setEmail] = useState('mentor@fieldwork.local');
  const [password, setPassword] = useState('mentor123');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try { await onLogin(email, password); } catch (issue) { setError(issue.message); } finally { setBusy(false); }
  };
  return <main className="login-screen">
    <section className="login-art"><div className="art-mark">f.</div><div className="art-copy"><span className="art-kicker">FIELDWORK / INTERNSHIP AGILE</span><h1>Make good work<br/>visible.</h1><p>One place for the brief, the build, and the proof.</p></div><div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/><div className="art-footer">A month of work. A clear line of sight.</div></section>
    <section className="login-form-area"><div className="login-form-wrap"><span className="eyebrow">WELCOME BACK</span><h2>Sign in to Fieldwork</h2><p className="muted">Pick up where your team left off.</p>
      <form className="form-stack" onSubmit={submit}><label>Email address<input type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required/></label><label>Password<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required/></label>{error && <div className="error-message">{error}</div>}<button className="button primary full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}<Icon name="arrow"/></button></form>
      <div className="demo-access"><span className="eyebrow">DEMO ACCOUNTS</span><div className="demo-buttons"><button type="button" onClick={() => { setEmail('mentor@fieldwork.local'); setPassword('mentor123'); }}>Manoj · Mentor</button><button type="button" onClick={() => { setEmail('intern@fieldwork.local'); setPassword('intern123'); }}>Siva · Intern</button></div><small>Asha’s intern account: asha@fieldwork.local / asha123</small></div>
    </div></section>
  </main>;
}

export default function App() {
  const [token, setToken] = useState(localStorage.getItem('fieldwork-token') || '');
  const [user, setUser] = useState(null);
  const [tab, setTab] = useState('overview');
  const [projects, setProjects] = useState([]);
  const [interns, setInterns] = useState([]);
  const [dashboard, setDashboard] = useState(null);
  const [evaluations, setEvaluations] = useState([]);
  const [activeProject, setActiveProject] = useState(null);
  const [notice, setNotice] = useState('');
  const [mobileNav, setMobileNav] = useState(false);
  const [workspaceReady, setWorkspaceReady] = useState(false);

  const loadWorkspace = async (currentToken, currentUser = user) => {
    const [projectData, dashboardData, evaluationData] = await Promise.all([
      api('/projects', currentToken), api('/dashboard', currentToken), api('/evaluations', currentToken),
    ]);
    setProjects(projectData.projects); setDashboard(dashboardData); setEvaluations(evaluationData.evaluations);
    if (currentUser?.role === 'mentor') setInterns((await api('/users', currentToken)).users);
  };

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    setWorkspaceReady(false);
    api('/auth/me', token).then(async ({ user: current }) => {
      if (!active) return;
      setUser(current);
      if (!localStorage.getItem('fieldwork-user')) localStorage.setItem('fieldwork-user', JSON.stringify(current));
      await loadWorkspace(token, current);
      if (active) {
        setWorkspaceReady(true);
        if (current.role === 'intern') setTab('board');
      }
    }).catch(() => {
      localStorage.removeItem('fieldwork-token'); localStorage.removeItem('fieldwork-user'); setToken(''); setUser(null); setWorkspaceReady(false);
    });
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    if (!token || !user || !workspaceReady) return undefined;
    const interval = setInterval(() => {
      loadWorkspace(token, user).catch((error) => console.error('Workspace refresh failed:', error));
    }, 15000);
    return () => clearInterval(interval);
  }, [token, user, workspaceReady]);

  useEffect(() => {
    if (!notice) return undefined;
    const timeout = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(timeout);
  }, [notice]);

  const signIn = async (email, password) => {
    const result = await api('/auth/login', '', { method: 'POST', body: JSON.stringify({ email, password }) });
    localStorage.setItem('fieldwork-token', result.token); localStorage.setItem('fieldwork-user', JSON.stringify(result.user));
    setUser(result.user); setToken(result.token); setTab(result.user.role === 'intern' ? 'board' : 'overview');
  };
  const signOut = () => { localStorage.removeItem('fieldwork-token'); localStorage.removeItem('fieldwork-user'); setToken(''); setUser(null); setProjects([]); setWorkspaceReady(false); };
  const refresh = async () => loadWorkspace(token, user);
  const notify = (message) => setNotice(message);

  if (!token) return <Login onLogin={signIn}/>;
  if (!user) return <main className="session-loading" role="status">Restoring your Fieldwork session…</main>;
  const nav = user.role === 'mentor'
    ? [{ id: 'overview', name: 'Overview', icon: 'grid' }, { id: 'projects', name: 'Projects', icon: 'stack' }, { id: 'board', name: 'Sprint board', icon: 'board' }, { id: 'evaluations', name: 'Evaluations', icon: 'report' }]
    : [{ id: 'board', name: 'My sprint', icon: 'board' }, { id: 'evaluations', name: 'My evaluations', icon: 'report' }];
  const openProject = (project) => { setActiveProject(project); setTab('projects'); };

  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav ? 'is-open' : ''}`}><div className="brand"><div className="brand-mark">f.</div><div><strong>fieldwork</strong><span>INTERNSHIP AGILE</span></div><button className="icon-button mobile-close" aria-label="Close navigation" onClick={() => setMobileNav(false)}>×</button></div><div className="workspace-label">WORKSPACE</div><nav>{nav.map((item) => <button key={item.id} className={`nav-link ${tab === item.id ? 'active' : ''}`} onClick={() => { setTab(item.id); setActiveProject(null); setMobileNav(false); }}><Icon name={item.icon}/><span>{item.name}</span>{item.id === 'board' && user.role === 'mentor' && dashboard?.totals.review > 0 && <span className="nav-count">{dashboard.totals.review}</span>}</button>)}</nav><div className="sidebar-bottom"><div className="sidebar-rule"/><div className="user-card"><div className="avatar">{user.name.slice(0, 1)}</div><div className="user-identity"><strong>{user.name}</strong><span>{user.role === 'mentor' ? 'Mentor' : 'Intern'}</span></div><button className="icon-button logout-button" aria-label="Sign out" title="Sign out" onClick={signOut}><Icon name="logout"/></button></div></div></aside>
    {mobileNav && <button className="nav-scrim" aria-label="Close navigation" onClick={() => setMobileNav(false)}/>}
    <main className="main-area"><header className="topbar"><button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobileNav(true)}><Icon name="menu"/></button><div className="breadcrumb">Workspace <span>›</span><strong>{tab === 'overview' ? 'Overview' : tab === 'projects' ? 'Projects' : tab === 'board' ? (user.role === 'intern' ? 'My sprint' : 'Sprint board') : 'Evaluations'}</strong></div><div className="topbar-right"><i className="live-dot"/><span>Workspace live</span><div className="topbar-avatar">{user.name.slice(0, 1)}</div></div></header>
      {workspaceReady ? <div className="page-content">
        {tab === 'overview' && <Overview user={user} dashboard={dashboard} projects={projects} evaluations={evaluations} onNew={() => { setActiveProject(null); setTab('projects'); }} onOpen={openProject} onBoard={() => setTab('board')}/>}
        {tab === 'projects' && <ProjectArea projects={projects} interns={interns} token={token} project={activeProject} setProject={setActiveProject} refresh={refresh} notify={notify} onPublished={async () => { await refresh(); setActiveProject(null); setTab('overview'); notify('Project published and assigned.'); }}/ >}
        {tab === 'board' && <Board user={user} projects={projects} token={token} refresh={refresh} notify={notify}/>}
        {tab === 'evaluations' && <Evaluations user={user} projects={projects} evaluations={evaluations} token={token} refresh={refresh} notify={notify}/>}
      </div> : <div className="workspace-loading" role="status"><span className="loading-mark"/>Loading your workspace…</div>}
    </main>
    {notice && <div className="toast" role="status">{notice}</div>}
  </div>;
}

function Overview({ user, dashboard, projects, evaluations, onNew, onOpen, onBoard }) {
  const totals = dashboard?.totals || { projects: 0, tasks: 0, done: 0, review: 0 };
  const review = projects.flatMap(allTasks).filter((task) => task.status === 'review').slice(0, 4);
  return <div className="page-wrap"><div className="page-heading"><div><span className="eyebrow">TEAM PULSE</span><h1>Good morning, {user.name}.</h1><p>Here’s where the internship work stands today.</p></div><button className="button primary" onClick={onNew}><Icon name="plus"/> Build a project</button></div>
    <div className="metric-row"><Metric label="Active projects" value={totals.projects} note="Across the intern cohort" tone="green"/><Metric label="Tasks in motion" value={totals.tasks - totals.done} note={`${totals.review} waiting for review`} tone="blue"/><Metric label="Completed tasks" value={totals.done} note={`${totals.tasks ? Math.round(totals.done / totals.tasks * 100) : 0}% of all deliverables`} tone="coral"/></div>
    <section className="content-section"><div className="section-heading"><div><h2>Project pulse</h2><p>Progress, review queue, and upcoming work.</p></div><button className="text-button" onClick={onNew}>All projects <Icon name="arrow" size={14}/></button></div>
      <div className="project-table-wrap"><table className="project-table"><thead><tr><th>PROJECT</th><th>INTERN</th><th>COMPLETION</th><th>IN REVIEW</th><th>OVERDUE</th><th/></tr></thead><tbody>{(dashboard?.projects || []).map((item) => <tr key={item.id} onClick={() => onOpen(projects.find((project) => project.id === item.id))}><td><div className="project-cell"><span className="project-symbol">{item.title.slice(0, 1)}</span><div><strong>{item.title}</strong><small>{item.weeks} week internship</small></div></div></td><td>{item.intern?.name || 'Unassigned'}</td><td><div className="progress-cell"><div className="progress-track"><span style={{ width: `${item.completion}%` }}/></div><small>{item.completion}%</small></div></td><td><span className={`status-pill ${item.review ? 'review' : 'quiet'}`}>{item.review || 'Clear'}</span></td><td>{item.overdue ? <span className="overdue-text">{item.overdue} overdue</span> : <span className="muted">On track</span>}</td><td><Icon name="arrow" size={15}/></td></tr>)}</tbody></table>{!dashboard?.projects?.length && <Empty title="No published projects yet" action="Build the first project" onClick={onNew}/>}</div>
    </section><div className="lower-grid"><section className="content-section"><div className="section-heading"><div><h2>Review queue</h2><p>Work ready for mentor sign-off.</p></div><button className="text-button" onClick={onBoard}>Open board <Icon name="arrow" size={14}/></button></div><div className="queue-list">{review.map((task) => <div className="queue-item" key={task.id}><span className="queue-icon"><Icon name="check" size={15}/></span><div><strong>{task.title}</strong><small>{task.story.title}</small></div><span className="status-pill review">Review</span></div>)}{!review.length && <div className="quiet-empty">Nothing waiting on you. The review queue is clear.</div>}</div></section><div className="incentive-panel"><span className="eyebrow">MILESTONE INCENTIVE</span><div className="incentive-value">₹800</div><p>Eligibility follows each project’s configured completion and on-time policy.</p><div className="incentive-footer"><span><i/>Rule is active</span><span>{evaluations.length} evaluation{evaluations.length === 1 ? '' : 's'}</span></div></div></div>
  </div>;
}

function Metric({ label, value, note, tone }) { return <div className={`metric-card tone-${tone}`}><div className="metric-top"><span>{label}</span><i className="metric-indicator"/></div><strong>{value}</strong><small>{note}</small></div>; }
function Empty({ title, action, onClick }) { return <div className="empty-state"><span className="empty-symbol">＋</span><strong>{title}</strong>{action && <button className="text-button" onClick={onClick}>{action} <Icon name="arrow" size={14}/></button>}</div>; }

function ProjectArea({ projects, interns, token, project, setProject, refresh, notify, onPublished }) {
  const [editing, setEditing] = useState(false);
  if (editing) return <ProjectEditor project={project} interns={interns} token={token} onCancel={() => setEditing(false)} onSaved={async (saved) => { await refresh(); setProject(saved); setEditing(false); notify('Draft saved.'); }} onPublished={onPublished}/>;
  if (project) return <ProjectDetail project={projects.find((item) => item.id === project.id) || project} onBack={() => setProject(null)} onEdit={() => setEditing(true)}/>;
  return <div className="page-wrap"><div className="page-heading"><div><span className="eyebrow">PROJECT STUDIO</span><h1>Projects</h1><p>Plan a focused month of work, then put it in motion.</p></div><button className="button primary" onClick={() => { setProject(null); setEditing(true); }}><Icon name="plus"/> Build a project</button></div><div className="projects-grid">{projects.map((item) => <button className="project-card" key={item.id} onClick={() => setProject(item)}><div className="project-card-top"><span className={`project-state ${item.status}`}>{item.status}</span><span className="project-card-arrow"><Icon name="arrow" size={15}/></span></div><h3>{item.title}</h3><p>{item.description}</p><div className="project-card-meta"><span>{item.epics.length} epics</span><span>{allTasks(item).length} tasks</span><span>{item.assigned?.name || 'No intern assigned'}</span></div></button>)}<button className="project-card new-project-card" onClick={() => { setProject(null); setEditing(true); }}><span className="new-project-icon"><Icon name="plus"/></span><strong>Start from a brief</strong><span>Generate a one-month plan</span></button></div></div>;
}

function ProjectDetail({ project, onBack, onEdit }) {
  return <div className="page-wrap"><button className="back-link" onClick={onBack}>‹ Projects</button><div className="page-heading detail-heading"><div><span className={`project-state ${project.status}`}>{project.status}</span><h1>{project.title}</h1><p>{project.description}</p></div><div className="heading-actions"><button className="button secondary" onClick={() => exportProject(project)}><Icon name="download"/> Export template</button>{project.status === 'draft' && <button className="button primary" onClick={onEdit}>Edit draft</button>}</div></div><div className="detail-summary"><span>{project.weeks} weeks</span><span>{project.assigned?.name || 'Awaiting assignment'}</span><span>{project.epics.length} epics · {project.epics.reduce((count, epic) => count + epic.stories.length, 0)} stories · {allTasks(project).length} tasks</span></div><div className="tree-list">{project.epics.map((epic) => <div className="tree-epic" key={epic.id}><div className="tree-epic-title"><i className="tree-dot epic-dot"/><div><strong>{epic.title}</strong><p>{epic.goal}</p></div></div>{epic.stories.map((story) => <div className="tree-story" key={story.id}><div className="tree-story-heading"><i className="tree-dot story-dot"/><div><strong>{story.title}</strong><p>{story.description}</p></div><span className={`invest-score ${story.investFlags.length ? 'flagged' : ''}`}>INVEST {story.invest_score}/5</span></div><div className="tree-criteria"><strong>Acceptance criteria</strong>{story.acceptanceCriteria.map((criterion, index) => <span key={index}><Icon name="check" size={13}/>{criterion}</span>)}{story.investFlags.map((flag) => <span className="invest-flag" key={flag}>{flag}</span>)}</div><div className="tree-tasks">{story.tasks.map((task) => <div className="tree-task" key={task.id}><i className={`task-status-mark ${task.status}`}/><span>{task.title}</span><small>Week {task.sprint_week}</small></div>)}</div></div>)}</div>)}</div></div>;
}

function ProjectEditor({ project, interns, token, onCancel, onSaved, onPublished }) {
  const [title, setTitle] = useState(project?.title || '');
  const [brief, setBrief] = useState(project?.description || '');
  const [epics, setEpics] = useState(project?.epics?.map((epic) => ({ title: epic.title, goal: epic.goal, stories: epic.stories.map((story) => ({ id: story.id, title: story.title, description: story.description, acceptanceCriteria: story.acceptanceCriteria, sprintWeek: story.sprint_week, investScore: story.invest_score, investFlags: story.investFlags || [], tasks: story.tasks.map((task) => ({ title: task.title, description: task.description, sprintWeek: task.sprint_week })) })) })) || []);
  const [internIds, setInternIds] = useState(project?.assignees?.map((intern) => intern.id) || (interns[0] ? [interns[0].id] : []));
  const context = project?.context || {};
  const [projectType, setProjectType] = useState(context.projectType || '');
  const [primaryUserRole, setPrimaryUserRole] = useState(context.primaryUserRole || '');
  const [otherUserRole, setOtherUserRole] = useState(context.primaryUserRole === 'other' ? context.primaryUser : '');
  const [desiredOutcome, setDesiredOutcome] = useState(context.desiredOutcome || '');
  const [successMeasure, setSuccessMeasure] = useState(context.successMeasure || '');
  const [durationWeeks, setDurationWeeks] = useState(project?.weeks || 4);
  const [skillLevel, setSkillLevel] = useState(context.skillLevel || '');
  const [techStackText, setTechStackText] = useState((context.techStack || []).join(', '));
  const [mustHaveText, setMustHaveText] = useState((context.mustHave || []).join('\n'));
  const [outOfScopeText, setOutOfScopeText] = useState((context.outOfScope || []).join('\n'));
  const [assumptions, setAssumptions] = useState(context.assumptions || []);
  const [openQuestions, setOpenQuestions] = useState(context.openQuestions || []);
  const [questionAnswers, setQuestionAnswers] = useState(context.clarifications || []);
  const [wipLimit, setWipLimit] = useState(project?.wip_limit || 2);
  const [completionThreshold, setCompletionThreshold] = useState(project?.completion_threshold || 80);
  const [onTimeThreshold, setOnTimeThreshold] = useState(project?.on_time_threshold || 80);
  const [requireOnTime, setRequireOnTime] = useState(Boolean(project?.require_on_time));
  const [sprintGoalsText, setSprintGoalsText] = useState((project?.sprintGoals || []).join('\n'));
  const [readyText, setReadyText] = useState((project?.definitionOfReady || []).join('\n'));
  const [doneText, setDoneText] = useState((project?.definitionOfDone || []).join('\n'));
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [provider, setProvider] = useState('');
  const [saving, setSaving] = useState(false);
  const [githubUrl, setGithubUrl] = useState('');
  const [importingReadme, setImportingReadme] = useState(false);
  const [importedRepository, setImportedRepository] = useState('');
  const [clarificationQuestions, setClarificationQuestions] = useState([]);
  const [clarificationAnswers, setClarificationAnswers] = useState({});
  const [clarificationIndex, setClarificationIndex] = useState(0);
  const [clarificationModalOpen, setClarificationModalOpen] = useState(false);
  const [clarifying, setClarifying] = useState(false);
  const primaryUser = primaryUserRole === 'other' ? otherUserRole.trim() : primaryUserRole;
  const listFromLines = (value) => value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
  const changeInternIds = (nextIds) => {
    setInternIds(nextIds);
    setEpics((items) => items.map((epic) => ({ ...epic, stories: epic.stories.map((story) => ({ ...story, tasks: story.tasks.map((task) => {
      const retained = (task.assignedInternIds || []).filter((id) => nextIds.includes(id));
      return { ...task, assignedInternIds: retained.length ? retained : nextIds };
    }) })) })));
  };
  const changeEpic = (ei, field, value) => setEpics((items) => items.map((item, index) => index === ei ? { ...item, [field]: value } : item));
  const changeStory = (ei, si, field, value) => setEpics((items) => items.map((item, index) => index === ei ? { ...item, stories: item.stories.map((story, child) => {
    if (child !== si) return story;
    const updated = { ...story, [field]: value };
    return { ...updated, ...investQuality(updated) };
  }) } : item));
  const changeTask = (ei, si, ti, field, value) => setEpics((items) => items.map((item, index) => index === ei ? { ...item, stories: item.stories.map((story, child) => child === si ? { ...story, tasks: story.tasks.map((task, position) => position === ti ? { ...task, [field]: value } : task) } : story) } : item));
  const generate = async (clarifications = []) => {
    if (brief.trim().length < 20) {
      setError('Import a README or add a project brief first.');
      return;
    }
    if (!clarificationQuestions.length) {
      setClarifying(true);
      try {
        const clarified = await api('/projects/clarify', token, { method: 'POST', body: JSON.stringify({ projectTitle: title, brief, existingAnswers: [] }) });
        setClarificationQuestions(clarified.questions || []);
        setClarificationAnswers({});
        setClarificationIndex(0);
        setClarificationModalOpen(true);
        setError('');
      } catch (issue) { setError(issue.message); }
      finally { setClarifying(false); }
      return;
    }
    if (!requiredClarificationsAnswered) {
      setError('Answer every required clarification question before generating.');
      return;
    }
    setGenerating(true); setError('');
    try {
      const answersByCategory = Object.values(clarificationAnswers).reduce((mapped, answer) => {
        const selectedAnswer = answer.value === 'other' ? answer.other : answer.value;
        mapped[answer.category] = selectedAnswer;
        return mapped;
      }, {});
      const answeredClarifications = clarifications.length ? clarifications : clarificationList;
      const selectedProjectTypeValue = answersByCategory.projectType || projectType;
      const validProjectTypes = ['web-app','api-service','data-automation','mobile-app','internal-tool','other'];
      const selectedProjectType = validProjectTypes.includes(selectedProjectTypeValue) ? selectedProjectTypeValue : 'other';
      const selectedPrimaryUser = answersByCategory.primaryUser || primaryUser;
      const selectedDesiredOutcome = answersByCategory.desiredOutcome || desiredOutcome;
      const selectedSuccessMeasure = answersByCategory.successMeasure || successMeasure;
      const selectedDuration = answersByCategory.durationWeeks ? Number(answersByCategory.durationWeeks) : Number(durationWeeks);
      const selectedSkillLevel = answersByCategory.skillLevel || skillLevel;
      const result = await api('/projects/generate', token, { method: 'POST', body: JSON.stringify({
        projectTitle: title,
        brief,
        projectType: selectedProjectType || 'other',
        primaryUser: selectedPrimaryUser || 'intern',
        desiredOutcome: selectedDesiredOutcome || 'Deliver the repository project outcome',
        successMeasure: selectedSuccessMeasure || 'The mentor confirms an accepted working result',
        durationWeeks: selectedDuration,
        skillLevel: selectedSkillLevel || 'beginner',
        techStack: answersByCategory.techStack ? String(answersByCategory.techStack).split(',').map((item) => item.trim()).filter(Boolean) : techStackText.split(',').map((item) => item.trim()).filter(Boolean),
        mustHave: answersByCategory.mustHave ? [String(answersByCategory.mustHave)] : listFromLines(mustHaveText),
        outOfScope: answersByCategory.outOfScope ? [String(answersByCategory.outOfScope)] : listFromLines(outOfScopeText),
        clarifications: answeredClarifications,
      }) });
      setEpics(result.epics.map((epic) => ({ ...epic, stories: epic.stories.map((story) => ({ ...story, ...investQuality(story), tasks: story.tasks.map((task) => ({ ...task, assignedInternIds: internIds })) })) })));
      setAssumptions(result.assumptions || []);
      setOpenQuestions(result.openQuestions || []);
      setQuestionAnswers((result.openQuestions || []).map((question) => ({ question, answer: '' })));
      setProvider(result.provider);
      if (!title) setTitle(result.projectName || brief.split(/[.!?]/)[0].slice(0, 80));
    }
    catch (issue) { setError(issue.message); } finally { setGenerating(false); }
  };
  const importReadme = async () => {
    setError(''); setImportingReadme(true); setClarifying(true); setImportedRepository('');
    try {
      const result = await api('/projects/readme', token, { method: 'POST', body: JSON.stringify({ url: githubUrl }) });
      const repositoryBrief = `Project repository: ${result.repository}\n\nRepository README (reference material):\n${result.readme}`;
      setBrief(repositoryBrief);
      setTitle((current) => current.trim() ? current : result.title);
      setImportedRepository(result.repository);
      const clarified = await api('/projects/clarify', token, { method: 'POST', body: JSON.stringify({ projectTitle: title || result.title, brief: repositoryBrief, existingAnswers: [] }) });
      setClarificationQuestions(clarified.questions || []);
      setClarificationAnswers({});
      setClarificationIndex(0);
      setClarificationModalOpen(true);
    } catch (issue) { setError(issue.message); }
    finally { setImportingReadme(false); setClarifying(false); }
  };

  const requiredClarificationsAnswered = !clarificationQuestions.filter((question) => question.required).some((question) => {
    const answer = clarificationAnswers[question.id];
    return !answer?.value || (answer.value === 'other' && !answer.other?.trim());
  });

  const setClarificationAnswer = (question, value, other = '') => setClarificationAnswers((current) => ({
    ...current,
    [question.id]: { category: question.category, value, other, question: question.question },
  }));

  const clarificationList = Object.values(clarificationAnswers).map((answer) => ({
    question: answer.question,
    answer: answer.value === 'other' ? answer.other : answer.value,
  }));
  const save = async (publish = false) => {
    setError('');
    if (!title.trim() || !brief.trim() || !epics.length) return setError('Add a title, brief, and generate the breakdown before saving.');
    if (publish && questionAnswers.some((item) => !item.answer.trim())) return setError('Answer or remove every open question before publishing.');
    if (publish && !internIds.length) return setError('Choose at least one intern to publish this project.');
    setSaving(true);
    try {
      const persistedEpics = epics.map((epic) => ({ ...epic, stories: epic.stories.map((story) => ({ ...story, tasks: story.tasks.map((task) => ({ ...task, assignedInternIds: task.assignedInternIds?.length ? task.assignedInternIds : internIds })) })) }));
      const clarificationContext = Object.values(clarificationAnswers).reduce((mapped, answer) => {
        const selectedAnswer = answer.value === 'other' ? answer.other : answer.value;
        mapped[answer.category] = selectedAnswer;
        return mapped;
      }, {});
      const data = {
        title, description: brief, epics: persistedEpics, weeks: Number(clarificationContext.durationWeeks || durationWeeks), startDate: project?.start_date || new Date().toISOString().slice(0, 10),
        context: { projectType: clarificationContext.projectType || projectType, primaryUserRole, primaryUser: clarificationContext.primaryUser || primaryUser, desiredOutcome: clarificationContext.desiredOutcome || desiredOutcome, successMeasure: clarificationContext.successMeasure || successMeasure, skillLevel: clarificationContext.skillLevel || skillLevel, techStack: clarificationContext.techStack ? String(clarificationContext.techStack).split(',').map((item) => item.trim()).filter(Boolean) : techStackText.split(',').map((item) => item.trim()).filter(Boolean), mustHave: clarificationContext.mustHave ? [String(clarificationContext.mustHave)] : listFromLines(mustHaveText), outOfScope: clarificationContext.outOfScope ? [String(clarificationContext.outOfScope)] : listFromLines(outOfScopeText), assumptions, openQuestions, clarifications: clarificationList },
        sprintGoals: listFromLines(sprintGoalsText), definitionOfReady: listFromLines(readyText), definitionOfDone: listFromLines(doneText),
        wipLimit: Number(wipLimit), completionThreshold: Number(completionThreshold), onTimeThreshold: Number(onTimeThreshold), requireOnTime,
      };
      const result = project ? await api(`/projects/${project.id}`, token, { method: 'PUT', body: JSON.stringify(data) }) : await api('/projects', token, { method: 'POST', body: JSON.stringify(data) });
      if (publish) {
        await api(`/projects/${result.project.id}/publish`, token, { method: 'POST', body: JSON.stringify({ internIds }) });
        await onPublished();
      } else await onSaved(result.project);
    } catch (issue) { setError(issue.message); } finally { setSaving(false); }
  };
  const regenerate = async (ei, si, story) => {
    if (!story.id) return;
    try { const result = await api(`/stories/${story.id}/regenerate`, token, { method: 'POST', body: '{}' });
      changeStory(ei, si, 'title', result.story.title); changeStory(ei, si, 'description', result.story.description);
      changeStory(ei, si, 'acceptanceCriteria', result.story.acceptanceCriteria);
      changeStory(ei, si, 'tasks', result.story.tasks.map((task) => ({ title: task.title, description: task.description, sprintWeek: task.sprint_week })));
    } catch (issue) { setError(issue.message); }
  };
  const addStory = (ei) => changeEpic(ei, 'stories', [...epics[ei].stories, { title: 'As a user, I can…', description: '', acceptanceCriteria: [''], sprintWeek: 1, tasks: [] }]);
  const exportDraft = () => exportProject({ title, description: brief, weeks: 4, epics: epics.map((epic) => ({ ...epic, stories: epic.stories.map((story) => ({ ...story, sprint_week: story.sprintWeek, tasks: story.tasks.map((task) => ({ ...task, sprint_week: task.sprintWeek || story.sprintWeek })) })) })) });
  return <div className="page-wrap editor-wrap"><div className="editor-topline"><button className="back-link" onClick={onCancel}>‹ Projects</button><span>MENTOR PROJECT BUILDER</span><button className="text-button" disabled={!epics.length} onClick={exportDraft}><Icon name="download"/> Export</button></div><div className="page-heading editor-heading"><div><h1>{project ? 'Refine project' : 'Build a project'}</h1><p>Start with the problem. Shape the month around outcomes.</p></div><div className="heading-actions"><button className="button secondary" disabled={saving} onClick={() => save(false)}>Save draft</button><button className="button primary" disabled={saving} onClick={() => save(true)}>Publish &amp; assign</button></div></div>
    <div className="builder-layout"><section className="brief-panel">
      <div className="panel-heading"><div><span className="step-marker">01</span><div><h2>Project brief</h2><p>Describe the challenge and who it serves.</p></div></div></div>
      <label>Project title<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Intern onboarding portal"/></label>
      {questionAnswers.length > 0 && <div className="open-questions"><div className="criteria-label">OPEN QUESTIONS · ANSWER BEFORE PUBLISHING</div>{questionAnswers.map((item, index) => <label key={`${item.question}-${index}`}><span>{item.question}</span><textarea value={item.answer} onChange={(event) => setQuestionAnswers((current) => current.map((answer, answerIndex) => answerIndex === index ? { ...answer, answer: event.target.value } : answer))} rows="2" placeholder="Answer this only when confirmed by the mentor or stakeholder."/></label>)}</div>}
      {assumptions.length > 0 && <div className="assumption-list"><strong>Assumptions to review</strong>{assumptions.map((item) => <span key={item}>{item}</span>)}</div>}
      <div className="github-import">
        <label htmlFor="github-repository-url">GitHub repository URL</label>
        <div className="github-import-row">
          <input id="github-repository-url" type="url" value={githubUrl} onChange={(event) => setGithubUrl(event.target.value)} placeholder="https://github.com/owner/repository"/>
          <button className="button secondary" type="button" onClick={importReadme} disabled={importingReadme || !githubUrl.trim()}>{importingReadme ? 'Loading README…' : 'Import README'}</button>
        </div>
        {importedRepository && <p className="github-import-success">README imported from {importedRepository}. Review it below before generating.</p>}
      </div>
      <label>Problem and desired outcome<textarea value={brief} onChange={(event) => setBrief(event.target.value)} placeholder="What should the intern build? Who will use it? What would a successful first month look like?" rows="8"/></label>
      <button className="button primary full" onClick={generate} disabled={generating || brief.trim().length < 20 || (clarificationQuestions.length > 0 && !requiredClarificationsAnswered)}><Icon name="spark"/>{generating ? 'Building your plan…' : clarificationQuestions.length ? 'Generate breakdown' : 'Ask clarifying questions'}</button>
      {provider && <div className="provider-note"><i className="live-dot"/> Generated with {provider}</div>}
      <div className="quality-note"><strong>INVEST check included</strong><p>Stories are checked for clarity and testable acceptance criteria. Edit anything that doesn’t fit the internship.</p></div>
    </section>
      <section className="tree-panel"><div className="tree-panel-heading"><div><span className="step-marker">02</span><div><h2>Project breakdown</h2><p>{epics.length ? `${epics.length} epics · ${epics.reduce((sum, item) => sum + item.stories.length, 0)} stories` : 'Your structured plan will appear here.'}</p></div></div><button className="icon-button" title="Add epic" aria-label="Add epic" onClick={() => setEpics([...epics, { title: 'New epic', goal: '', stories: [] }])}><Icon name="plus"/></button></div>
        {!epics.length ? <div className="tree-empty"><div className="tree-empty-mark"><Icon name="stack" size={24}/></div><strong>The plan takes shape here</strong><span>Add a brief to see four weeks of focused work.</span></div> : <div className="editable-tree">{epics.map((epic, ei) => <div className="edit-epic" key={ei}><div className="edit-epic-row"><i className="tree-dot epic-dot"/><div className="edit-fields"><input className="title-input epic-input" value={epic.title} onChange={(event) => changeEpic(ei, 'title', event.target.value)}/><input className="description-input" value={epic.goal} placeholder="Epic goal" onChange={(event) => changeEpic(ei, 'goal', event.target.value)}/></div><button className="icon-button subtle" title="Add story" aria-label="Add story" onClick={() => addStory(ei)}><Icon name="plus" size={15}/></button></div>
          {epic.stories.map((story, si) => <div className="edit-story" key={si}><div className="edit-story-title"><i className="tree-dot story-dot"/><input className="title-input" value={story.title} onChange={(event) => changeStory(ei, si, 'title', event.target.value)}/><span className={`invest-score ${story.investFlags?.length ? 'flagged' : ''}`}>INVEST {story.investScore ?? 'check'}/5</span>{story.id && <button className="icon-button subtle" title="Regenerate this story" aria-label="Regenerate this story" onClick={() => regenerate(ei, si, story)}><Icon name="refresh" size={14}/></button>}</div><textarea className="story-description" value={story.description} placeholder="Describe the user outcome" onChange={(event) => changeStory(ei, si, 'description', event.target.value)}/><div className="criteria-editor"><div className="criteria-label">ACCEPTANCE CRITERIA</div>{story.acceptanceCriteria.map((criterion, ci) => <div className="criterion-input" key={ci}><span>✓</span><input value={criterion} onChange={(event) => changeStory(ei, si, 'acceptanceCriteria', story.acceptanceCriteria.map((value, index) => index === ci ? event.target.value : value))}/><button className="remove-button" title="Remove criterion" onClick={() => changeStory(ei, si, 'acceptanceCriteria', story.acceptanceCriteria.filter((_value, index) => index !== ci))}>×</button></div>)}<button className="inline-add" onClick={() => changeStory(ei, si, 'acceptanceCriteria', [...story.acceptanceCriteria, ''])}>+ Add criterion</button></div><div className="task-editor-label">TASKS<button className="inline-add" onClick={() => changeStory(ei, si, 'tasks', [...story.tasks, { title: '', description: '', sprintWeek: story.sprintWeek || 1 }])}>+ Add task</button></div>{story.tasks.map((task, ti) => <div className="task-input-row" key={ti}><i className="task-status-mark todo"/><input value={task.title} placeholder="Task title" onChange={(event) => changeTask(ei, si, ti, 'title', event.target.value)}/><select aria-label="Task owner" value={(task.assignedInternIds || [])[0] || ''} onChange={(event) => changeTask(ei, si, ti, 'assignedInternIds', event.target.value ? [event.target.value] : [])}><option value="">Project cohort</option>{interns.filter((intern) => internIds.includes(intern.id)).map((intern) => <option value={intern.id} key={intern.id}>{intern.name}</option>)}</select><select aria-label="Sprint week" value={task.sprintWeek || story.sprintWeek || 1} onChange={(event) => changeTask(ei, si, ti, 'sprintWeek', Number(event.target.value))}>{[1,2,3,4].map((week) => <option value={week} key={week}>W{week}</option>)}</select></div>)}</div>)}<button className="inline-add add-story" onClick={() => addStory(ei)}>+ Add story</button></div>)}</div>}
        <div className="publish-controls"><div className="publish-cohort"><strong>Assign cohort</strong><div className="intern-checklist">{interns.map((intern) => <label key={intern.id}><input type="checkbox" checked={internIds.includes(intern.id)} onChange={(event) => changeInternIds(event.target.checked ? [...internIds, intern.id] : internIds.filter((id) => id !== intern.id))}/><span>{intern.name}</span></label>)}</div></div><div className="policy-grid"><label>Sprint goals<textarea value={sprintGoalsText} onChange={(event) => setSprintGoalsText(event.target.value)} rows="2" placeholder="One sprint goal per line"/></label><label>Definition of Ready<textarea value={readyText} onChange={(event) => setReadyText(event.target.value)} rows="2" placeholder="One ready rule per line"/></label><label>Definition of Done<textarea value={doneText} onChange={(event) => setDoneText(event.target.value)} rows="2" placeholder="One done rule per line"/></label><label>WIP limit in progress<input type="number" min="1" max="10" value={wipLimit} onChange={(event) => setWipLimit(Number(event.target.value))}/></label><label>Completion threshold (%)<input type="number" min="1" max="100" value={completionThreshold} onChange={(event) => setCompletionThreshold(Number(event.target.value))}/></label><label>On-time threshold (%)<input type="number" min="1" max="100" value={onTimeThreshold} onChange={(event) => setOnTimeThreshold(Number(event.target.value))}/></label><label className="policy-toggle"><input type="checkbox" checked={requireOnTime} onChange={(event) => setRequireOnTime(event.target.checked)}/><span>Require on-time delivery for ₹800 eligibility</span></label></div><div className="publish-actions"><button className="button secondary" disabled={saving} onClick={() => save(false)}>Save draft</button><button className="button primary" disabled={saving} onClick={() => save(true)}>Publish &amp; assign <Icon name="arrow" size={14}/></button></div></div>
      </section></div>{error && <div className="editor-error" role="alert">{error}</div>}
    {clarificationModalOpen && clarificationQuestions.length > 0 && (() => {
      const question = clarificationQuestions[clarificationIndex];
      const answer = clarificationAnswers[question.id];
      const currentAnswered = Boolean(answer?.value) && (answer.value !== 'other' || Boolean(answer.other?.trim()));
      return <div className="clarification-backdrop" role="dialog" aria-modal="true" aria-label="Confirm project details" onMouseDown={(event) => event.target === event.currentTarget && setClarificationModalOpen(false)}>
        <div className="clarification-modal"><div className="clarification-modal-header"><div><span>PROJECT CHECK</span><strong>{clarificationIndex + 1} of {clarificationQuestions.length}</strong></div><button type="button" className="modal-close" aria-label="Close" onClick={() => setClarificationModalOpen(false)}>×</button></div><div className="clarification-progress">{clarificationQuestions.map((item, index) => <span key={item.id} className={`${index === clarificationIndex ? 'current' : ''} ${clarificationAnswers[item.id] ? 'answered' : ''}`}/>)}</div><div className="clarification-modal-body"><p className="clarification-step-label">Please confirm</p><h2>{question.question}</h2><div className="clarification-options">{question.options.map((option) => <label className={answer?.value === option.value ? 'selected' : ''} key={option.value}><input type="radio" name={`modal-${question.id}`} checked={answer?.value === option.value} onChange={() => setClarificationAnswer(question, option.value)}/><span>{option.label}</span></label>)}</div>{question.allowOther && <label className={`other-answer ${answer?.value === 'other' ? 'selected' : ''}`}><input type="radio" name={`modal-${question.id}`} checked={answer?.value === 'other'} onChange={() => setClarificationAnswer(question, 'other', '')}/><span>Other</span>{answer?.value === 'other' && <input type="text" value={answer.other || ''} onChange={(event) => setClarificationAnswer(question, 'other', event.target.value)} placeholder="Type a specific answer"/>}</label>}</div><div className="clarification-modal-footer"><button type="button" className="button secondary" disabled={clarificationIndex === 0} onClick={() => setClarificationIndex((index) => Math.max(0, index - 1))}>Back</button>{clarificationIndex === clarificationQuestions.length - 1 ? <button type="button" className="button primary" disabled={!requiredClarificationsAnswered} onClick={() => setClarificationModalOpen(false)}>Confirm all answers<Icon name="arrow" size={14}/></button> : <button type="button" className="button primary" disabled={!currentAnswered} onClick={() => setClarificationIndex((index) => Math.min(clarificationQuestions.length - 1, index + 1))}>Next<Icon name="arrow" size={14}/></button>}</div></div>
      </div>;
    })()}
  </div>;
}

function Board({ user, projects, token, refresh, notify }) {
  const [week, setWeek] = useState(1);
  const [proofTask, setProofTask] = useState(null);
  const [working, setWorking] = useState(false);
  const project = projects[0];
  const tasks = allTasks(project).filter((task) => task.sprint_week === week);
  const updateStatus = async (task, status) => {
    try { await api(`/tasks/${task.id}`, token, { method: 'PATCH', body: JSON.stringify({ status }) }); await refresh(); }
    catch (issue) { notify(issue.message); }
  };
  if (!project) return <div className="page-wrap"><div className="page-heading"><div><span className="eyebrow">SPRINT BOARD</span><h1>{user.role === 'intern' ? 'My sprint' : 'Sprint board'}</h1><p>{user.role === 'intern' ? 'Your assigned work appears when a mentor publishes a project.' : 'Publish a project and assign it to an intern to get started.'}</p></div></div><Empty title="No active sprint"/></div>;
  const exportCsv = () => download('sprint-board.csv', ['Task,Story,Week,Status', ...allTasks(project).map((task) => `"${task.title.replaceAll('"','""')}","${task.story.title.replaceAll('"','""')}",${task.sprint_week},${statusNames[task.status]}`)].join('\n'), 'text/csv');
  return <div className="page-wrap"><div className="page-heading board-heading"><div><span className="eyebrow">{user.role === 'intern' ? 'YOUR DELIVERY' : 'MENTOR REVIEW'}</span><h1>{user.role === 'intern' ? 'My sprint' : 'Sprint board'}</h1><p>{project.title} <span className="muted">·</span> {user.role === 'intern' ? 'Move work forward and attach proof before review.' : `${project.assigned?.name || 'Intern'}’s weekly deliverables.`}</p></div><button className="button secondary" onClick={exportCsv}><Icon name="download"/> Export board</button></div>
    <div className="board-project-strip"><div><span className="project-symbol">{project.title.slice(0,1)}</span><div><strong>{project.title}</strong><span>{project.assigned?.name || 'Assigned project'} · {project.weeks} weeks</span></div></div><span className="project-state published">PUBLISHED</span></div><div className="week-tabs">{[1,2,3,4].map((item) => <button className={week === item ? 'active' : ''} key={item} onClick={() => setWeek(item)}>Week {item}<span>{allTasks(project).filter((task) => task.sprint_week === item).length}</span></button>)}</div>
    <div className="kanban-board">
      {statuses.map((status) => <section key={status} className={`kanban-column column-${status}`} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { const task = tasks.find((item) => item.id === event.dataTransfer.getData('text/plain')); if (task && user.role === 'mentor') updateStatus(task, status); }}>
        <div className="column-heading"><i className={`column-dot ${status}`}/><h3>{statusNames[status]}</h3><span className="column-count">{tasks.filter((task) => task.status === status).length}</span></div>
        <div className="kanban-cards">{tasks.filter((task) => task.status === status).map((task) => <article className="task-card" key={task.id} draggable={user.role === 'mentor'} onDragStart={(event) => event.dataTransfer.setData('text/plain', task.id)}>
          <div className="task-card-meta"><span>{task.epic.title}</span><span>W{task.sprint_week}</span></div><h4>{task.title}</h4><p className="task-story-ref">{task.story.title}</p>
          <div className="task-criteria"><strong>Acceptance criteria</strong>{task.story.acceptanceCriteria.map((item, index) => <span key={index}><i/>{item}</span>)}</div>
          {task.proofs?.length > 0 && <div className="proof-preview"><Icon name="clip" size={13}/><div>{task.proofs.map((proof) => <div key={proof.id}><span>{proof.note || 'Proof attached'}</span>{proof.url && (proof.url.startsWith('/api/proofs/') ? <button className="proof-open" onClick={() => downloadProtectedFile(token, proof.url).catch((issue) => notify(issue.message))}>Download</button> : <a href={proof.url} target="_blank" rel="noreferrer">Open</a>)}</div>)}</div></div>}
          {user.role === 'intern' ? task.status === 'done' ? <div className="signed-off-state"><Icon name="check" size={14}/> Mentor signed off</div> : <div className="task-card-actions"><button className="button tiny secondary" onClick={() => setProofTask(task)}><Icon name="clip" size={13}/> Add proof</button><select aria-label={`Set status for ${task.title}`} value={task.status} onChange={(event) => event.target.value === 'review' ? setProofTask({ ...task, requestReview: true }) : updateStatus(task, event.target.value)}>{statuses.filter((item) => item !== 'done').map((item) => <option key={item} value={item}>{statusNames[item]}</option>)}</select></div> : task.status === 'review' ? <button className="button tiny approve-button" onClick={() => updateStatus(task, 'done')}><Icon name="check" size={13}/> Sign off</button> : null}
        </article>)}{!tasks.some((task) => task.status === status) && <div className="column-empty">No tasks here</div>}</div>
      </section>)}
    </div>
    {proofTask && <ProofModal task={proofTask} requestReview={proofTask.requestReview} token={token} close={() => setProofTask(null)} saved={async () => { setProofTask(null); await refresh(); notify(proofTask.requestReview ? 'Proof submitted for mentor review.' : 'Proof added.'); }} working={working} setWorking={setWorking}/>}
  </div>;
}

function ProofModal({ task, requestReview, token, close, saved, working, setWorking }) {
  const [note, setNote] = useState(''); const [url, setUrl] = useState(''); const [upload, setUpload] = useState(''); const [error, setError] = useState('');
  const submit = async (event) => {
    event.preventDefault(); setWorking(true); setError('');
    try {
      await api(`/tasks/${task.id}/proofs`, token, { method: 'POST', body: JSON.stringify({ note, url, upload }) });
      if (requestReview) await api(`/tasks/${task.id}`, token, { method: 'PATCH', body: JSON.stringify({ status: 'review' }) });
      await saved();
    }
    catch (issue) { setError(issue.message); } finally { setWorking(false); }
  };
  return <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && close()}><form className="proof-modal" onSubmit={submit}><button type="button" className="modal-close" aria-label="Close" onClick={close}>×</button><span className="eyebrow">SHOW YOUR WORK</span><h2>{requestReview ? 'Submit for review' : 'Add proof of work'}</h2><p>{task.title}</p><label>What changed?<textarea value={note} onChange={(event) => setNote(event.target.value)} rows="3" placeholder="Briefly describe what you completed…"/></label><label>Link to a PR or preview<input type="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://…"/></label><label className="upload-field"><Icon name="clip" size={15}/><span>{upload ? 'Screenshot attached' : 'Attach screenshot (PNG or JPEG, max 3 MB)'}</span><input type="file" accept="image/png,image/jpeg" onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; if (file.size > 3 * 1024 * 1024) return setError('Screenshots must be smaller than 3 MB.'); const reader = new FileReader(); reader.onload = () => setUpload(reader.result); reader.readAsDataURL(file); }}/></label>{error && <div className="error-message">{error}</div>}<div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Cancel</button><button className="button primary" disabled={working}>{working ? 'Saving…' : requestReview ? 'Submit for review' : 'Save proof'}</button></div></form></div>;
}

function Evaluations({ user, projects, evaluations, token, refresh, notify }) {
  const [projectId, setProjectId] = useState(projects.find((item) => item.status === 'published')?.id || '');
  const [internId, setInternId] = useState(projects.find((item) => item.status === 'published')?.assignees?.[0]?.id || projects.find((item) => item.status === 'published')?.assigned?.id || '');
  const [score, setScore] = useState('4'); const [summary, setSummary] = useState(''); const [working, setWorking] = useState(false);
  const selectedProject = projects.find((item) => item.id === projectId);
  const tasks = allTasks(selectedProject).filter((task) => !internId || (task.assignees || []).some((intern) => intern.id === internId));
  const completion = tasks.length ? Math.round(tasks.filter((task) => task.status === 'done').length / tasks.length * 100) : 0;
  const completedTasks = tasks.filter((task) => task.status === 'done');
  const onTime = completedTasks.length ? Math.round(tasks.filter((task) => task.status === 'done' && task.completed_at && task.due_date && new Date(task.completed_at) <= new Date(`${task.due_date}T23:59:59`)).length / completedTasks.length * 100) : 0;
  const submit = async (event) => {
    event.preventDefault(); setWorking(true);
    try { const result = await api(`/projects/${projectId}/evaluations`, token, { method: 'POST', body: JSON.stringify({ internId, score: Number(score), summary }) }); await refresh(); notify(result.evaluation.incentive_eligible ? 'Evaluation saved. ₹800 milestone reached.' : 'Evaluation saved.'); setSummary(''); }
    catch (issue) { notify(issue.message); } finally { setWorking(false); }
  };
  const downloadCard = (evaluation) => {
    const date = new Date(evaluation.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
    const milestone = evaluation.incentive_eligible ? 'Milestone achieved · ₹800 fee-return eligible' : 'Project completion and on-time milestones not reached';
    const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Internship evaluation</title><style>body{margin:0;padding:40px;background:#f4f7f6;color:#21312e;font:16px 'DM Sans',Arial,sans-serif}.card{max-width:680px;margin:6vh auto;background:white;border:1px solid #e4eae7;border-radius:8px;padding:42px}.brand{color:#16745f;font-weight:700;letter-spacing:1px}.label{margin-top:8px;color:#75827f;font-size:12px}.title{margin:42px 0 5px;font-size:28px}.intern{color:#75827f}.score{margin:32px 0 15px;color:#16745f;font-size:48px;font-weight:700}.summary{line-height:1.7}.milestone{margin:28px 0;padding:14px;background:#e6f2ed;color:#286c4e;font-size:13px}.date{color:#75827f;font-size:12px}@media print{body{padding:0;background:#fff}.card{margin:0 auto;border:0}}</style><main class="card"><div class="brand">FIELDWORK</div><div class="label">INTERNSHIP EVALUATION</div><h1 class="title">${escapeHtml(evaluation.project_title)}</h1><div class="intern">${escapeHtml(evaluation.intern_name)}</div><div class="score">${escapeHtml(evaluation.score)} <small>/ 5</small></div><p class="summary">${escapeHtml(evaluation.summary)}</p><div class="milestone">${escapeHtml(milestone)}</div><div class="date">${escapeHtml(date)}</div></main></html>`;
    const filename = `${evaluation.intern_name}-${evaluation.project_title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-evaluation.html';
    download(filename, html, 'text/html');
  };
  return <div className="page-wrap"><div className="page-heading"><div><span className="eyebrow">{user.role === 'mentor' ? 'MENTOR REVIEW' : 'YOUR MILESTONES'}</span><h1>{user.role === 'mentor' ? 'Evaluations' : 'My evaluations'}</h1><p>{user.role === 'mentor' ? 'A grounded view of delivery and the final internship outcome.' : 'Your progress and mentor feedback, in one place.'}</p></div></div>
    {user.role === 'mentor' && <div className="evaluation-layout"><form className="evaluation-form" onSubmit={submit}><div className="section-heading"><div><h2>Write an evaluation</h2><p>Progress is calculated from the selected intern's signed-off tasks.</p></div></div><label>Project<select value={projectId} onChange={(event) => { setProjectId(event.target.value); const nextProject = projects.find((item) => item.id === event.target.value); setInternId(nextProject?.assignees?.[0]?.id || nextProject?.assigned?.id || ''); }}>{projects.filter((item) => item.status === 'published').map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label><label>Intern<select value={internId} onChange={(event) => setInternId(event.target.value)}>{(selectedProject?.assignees?.length ? selectedProject.assignees : (selectedProject?.assigned ? [selectedProject.assigned] : [])).map((intern) => <option value={intern.id} key={intern.id}>{intern.name}</option>)}</select></label><div className="completion-readout"><span>Current completion</span><strong>{completion}%</strong><div className="progress-track"><span style={{ width: `${completion}%` }}/></div><small>Project threshold: {selectedProject?.completion_threshold || 80}%</small><span>On-time sign-off</span><strong>{tasks.filter((task) => task.status === 'done').length ? onTime : 0}%</strong><div className="progress-track"><span style={{ width: `${tasks.filter((task) => task.status === 'done').length ? onTime : 0}%` }}/></div><small>{selectedProject?.require_on_time ? `Required on-time threshold: ${selectedProject.on_time_threshold || 80}%` : 'On-time delivery is informative only'}</small></div><label>Mentor rating<select value={score} onChange={(event) => setScore(event.target.value)}>{[5,4,3,2,1].map((value) => <option value={value} key={value}>{value} / 5{value === 5 ? ' · Exceptional' : value === 4 ? ' · Strong' : value === 3 ? ' · Meets expectations' : ''}</option>)}</select></label><label>Final feedback<textarea value={summary} onChange={(event) => setSummary(event.target.value)} rows="4" placeholder="Describe outcomes, strengths, and a useful next step…" required/></label><button className="button primary" disabled={!projectId || !internId || working}>{working ? 'Saving…' : 'Save evaluation'}</button></form><div className="incentive-explainer"><span className="eyebrow">INCENTIVE RULE</span><strong>₹800</strong><p>Eligibility follows the project completion threshold and, when enabled, the on-time threshold.</p><div className="rule-line"><span/><span>{selectedProject?.completion_threshold || 80}% completion</span></div><small>The backend recalculates eligibility from tasks assigned to the selected intern. Mentor sign-off determines completion.</small></div></div>}
    <section className="content-section evaluation-list-section"><div className="section-heading"><div><h2>Final evaluation cards</h2><p>{evaluations.length} saved review{evaluations.length === 1 ? '' : 's'}</p></div></div>{evaluations.length ? <div className="evaluation-list">{evaluations.map((evaluation) => <article className="evaluation-card" key={evaluation.id}><div className="evaluation-grade">{evaluation.score}<small>/5</small></div><div className="evaluation-copy"><div className="evaluation-card-meta"><strong>{evaluation.project_title}</strong><span>{evaluation.intern_name}</span></div><p>{evaluation.summary}</p><small>{new Date(evaluation.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}</small></div><div className="evaluation-outcome"><span className={`incentive-badge ${evaluation.incentive_eligible ? 'eligible' : ''}`}>{evaluation.incentive_eligible ? '₹800 eligible' : 'Milestone not reached'}</span><button className="button tiny secondary" onClick={() => downloadCard(evaluation)}><Icon name="download" size={13}/> Download card</button></div></article>)}</div> : <Empty title="No evaluations yet"/>}</section>
  </div>;
}