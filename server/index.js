import express from 'express';
import { createServer } from 'node:http';
import { randomUUID, randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { ZodError } from 'zod';
import { generateBreakdown, regenerateStory, clarifyProject, getGeminiProviderStatus } from './ai.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const uploads = path.join(path.dirname(fileURLToPath(import.meta.url)), 'uploads');
await mkdir(path.join(root, 'data'), { recursive: true });
await mkdir(uploads, { recursive: true });
const db = new DatabaseSync(path.join(root, 'data', 'agile.sqlite'));
db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
db.exec(`
  CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('mentor','intern')));
  CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')), weeks INTEGER NOT NULL DEFAULT 4, start_date TEXT NOT NULL, assigned_to TEXT REFERENCES users(id), sprint_goals TEXT NOT NULL DEFAULT '[]', definition_of_ready TEXT NOT NULL DEFAULT '[]', definition_of_done TEXT NOT NULL DEFAULT '[]', wip_limit INTEGER NOT NULL DEFAULT 2, completion_threshold INTEGER NOT NULL DEFAULT 80, on_time_threshold INTEGER NOT NULL DEFAULT 80, require_on_time INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS project_members (project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY(project_id,user_id));
  CREATE TABLE IF NOT EXISTS epics (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, title TEXT NOT NULL, goal TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS stories (id TEXT PRIMARY KEY, epic_id TEXT NOT NULL REFERENCES epics(id) ON DELETE CASCADE, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', acceptance_criteria TEXT NOT NULL DEFAULT '[]', invest_score INTEGER NOT NULL DEFAULT 0, invest_flags TEXT NOT NULL DEFAULT '[]', story_points INTEGER NOT NULL DEFAULT 3, sprint_week INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'todo' CHECK(status IN ('todo','progress','review','done')), sprint_week INTEGER NOT NULL DEFAULT 1, due_date TEXT, completed_at TEXT, position INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS task_assignees (task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY(task_id,user_id));
  CREATE TABLE IF NOT EXISTS proofs (id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id), note TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS evaluations (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, intern_id TEXT NOT NULL REFERENCES users(id), score INTEGER NOT NULL, summary TEXT NOT NULL, incentive_eligible INTEGER NOT NULL DEFAULT 0, incentive_amount INTEGER NOT NULL DEFAULT 0, completion_rate INTEGER NOT NULL DEFAULT 0, on_time_rate INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
`);

function ensureColumns(table, definitions) {
  const existing = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
  for (const [name, definition] of Object.entries(definitions)) {
    if (!existing.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  }
}

ensureColumns('projects', {
  context_json: "TEXT NOT NULL DEFAULT '{}'",
  sprint_goals: "TEXT NOT NULL DEFAULT '[]'",
  definition_of_ready: "TEXT NOT NULL DEFAULT '[]'",
  definition_of_done: "TEXT NOT NULL DEFAULT '[]'",
  wip_limit: 'INTEGER NOT NULL DEFAULT 2',
  completion_threshold: 'INTEGER NOT NULL DEFAULT 80',
  on_time_threshold: 'INTEGER NOT NULL DEFAULT 80',
  require_on_time: 'INTEGER NOT NULL DEFAULT 0',
});
ensureColumns('stories', { story_points: 'INTEGER NOT NULL DEFAULT 3' });
ensureColumns('tasks', { due_date: 'TEXT', completed_at: 'TEXT' });
ensureColumns('evaluations', { completion_rate: 'INTEGER NOT NULL DEFAULT 0', on_time_rate: 'INTEGER NOT NULL DEFAULT 0' });
db.exec("UPDATE tasks SET due_date=date((SELECT p.start_date FROM stories s JOIN epics e ON e.id=s.epic_id JOIN projects p ON p.id=e.project_id WHERE s.id=tasks.story_id), '+' || ((tasks.sprint_week * 7) - 1) || ' days') WHERE due_date IS NULL; UPDATE tasks SET completed_at=updated_at WHERE status='done' AND completed_at IS NULL;");

if (process.env.NODE_ENV === 'production' && !process.env.AGILE_SESSION_SECRET) {
  throw new Error('AGILE_SESSION_SECRET must be configured in production.');
}
const secret = process.env.AGILE_SESSION_SECRET || randomBytes(32).toString('hex');
const passwordHash = (password) => scryptSync(password, 'fieldwork-demo-salt', 64).toString('hex');
const tokenFor = (user) => {
  const payload = Buffer.from(JSON.stringify({ id: user.id, exp: Date.now() + 43200000 })).toString('base64url');
  return `${payload}.${createHmac('sha256', secret).update(payload).digest('base64url')}`;
};

function seed() {
  if (!db.prepare('SELECT COUNT(*) AS n FROM users').get().n) {
    const add = db.prepare('INSERT INTO users (id,name,email,password_hash,role) VALUES (?,?,?,?,?)');
    add.run('mentor-demo', 'Manoj', 'mentor@fieldwork.local', passwordHash('mentor123'), 'mentor');
    add.run('intern-demo', 'Siva', 'intern@fieldwork.local', passwordHash('intern123'), 'intern');
    add.run('intern-asha', 'Asha', 'asha@fieldwork.local', passwordHash('asha123'), 'intern');
  }
  if (db.prepare('SELECT COUNT(*) AS n FROM projects').get().n) return;
  db.prepare('INSERT INTO projects (id,title,description,status,weeks,start_date,assigned_to) VALUES (?,?,?,?,?,?,?)')
    .run('project-demo', 'Internship Agile workspace', 'Build a shared space for planning internship projects, delivering weekly work, and reviewing outcomes.', 'published', 4, new Date().toISOString().slice(0, 10), 'intern-demo');
  db.prepare('INSERT INTO epics (id,project_id,title,goal,position) VALUES (?,?,?,?,?)').run('epic-demo', 'project-demo', 'Plan and deliver a project', 'Turn a project brief into visible, testable work.', 0);
  db.prepare('INSERT INTO stories (id,epic_id,title,description,acceptance_criteria,invest_score,invest_flags,sprint_week,position) VALUES (?,?,?,?,?,?,?,?,?)')
    .run('story-demo', 'epic-demo', 'As an intern, I can share weekly progress with my mentor', 'Show a task status and attach proof so mentor feedback is grounded in delivered work.', JSON.stringify(['The intern can move a task into review.', 'The intern can attach a note or link as proof.', 'The mentor can approve reviewed work.']), 5, '[]', 1, 0);
  const addTask = db.prepare('INSERT INTO tasks (id,story_id,title,description,status,sprint_week,position) VALUES (?,?,?,?,?,?,?)');
  addTask.run('task-demo-1', 'story-demo', 'Review the project brief', 'Confirm the target user and first useful outcome.', 'done', 1, 0);
  addTask.run('task-demo-2', 'story-demo', 'Draft the weekly deliverables', 'Break the project into testable tasks for week one.', 'progress', 1, 1);
  addTask.run('task-demo-3', 'story-demo', 'Share the first proof of work', 'Attach a screenshot or working link for mentor review.', 'todo', 1, 2);
}
if (process.env.NODE_ENV !== 'production') seed();

db.prepare('INSERT OR IGNORE INTO project_members (project_id,user_id) SELECT id,assigned_to FROM projects WHERE assigned_to IS NOT NULL').run();
db.prepare(`INSERT OR IGNORE INTO task_assignees (task_id,user_id)
  SELECT t.id,pm.user_id FROM tasks t JOIN stories s ON s.id=t.story_id JOIN epics e ON e.id=s.epic_id
  JOIN project_members pm ON pm.project_id=e.project_id
  WHERE NOT EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id=t.id)`).run();

function authenticate(req, res, next) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'Sign in to continue.' });
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return res.status(401).json({ error: 'Session is invalid. Sign in again.' });
  const expected = createHmac('sha256', secret).update(payload).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return res.status(401).json({ error: 'Session is invalid.' });
  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (session.exp < Date.now()) return res.status(401).json({ error: 'Session expired. Sign in again.' });
    req.user = db.prepare('SELECT id,name,email,role FROM users WHERE id=?').get(session.id);
    return req.user ? next() : res.status(401).json({ error: 'Account no longer exists.' });
  } catch { return res.status(401).json({ error: 'Session is invalid.' }); }
}

const allow = (...roles) => (req, res, next) => roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'You do not have permission to do that.' });
const projectFor = (id, user) => {
  const project = db.prepare('SELECT * FROM projects WHERE id=?').get(id);
  if (!project || (user.role === 'intern' && (project.status !== 'published' || !db.prepare('SELECT 1 FROM project_members WHERE project_id=? AND user_id=?').get(id, user.id)))) return null;
  return project;
};

function quality(story) {
  const flags = [];
  const title = story.title || '';
  const criteria = story.acceptanceCriteria || [];
  if (!/^As a .+, I can .+/i.test(title)) flags.push('Independent: use a user-focused story statement.');
  if (title.length < 24) flags.push('Valuable: clarify who benefits and what changes.');
  if (criteria.length < 2 || criteria.some((item) => item.trim().length < 15)) flags.push('Testable: add observable acceptance criteria.');
  if ((story.description || '').length < 30) flags.push('Small: explain the expected outcome and keep scope focused.');
  return { score: Math.max(0, 5 - flags.length), flags };
}

function shapeProject(project, viewer = null) {
  const assigned = project.assigned_to ? db.prepare('SELECT id,name,email FROM users WHERE id=?').get(project.assigned_to) : null;
  const assignees = db.prepare('SELECT u.id,u.name,u.email FROM project_members pm JOIN users u ON u.id=pm.user_id WHERE pm.project_id=? ORDER BY u.name').all(project.id);
  const epics = db.prepare('SELECT * FROM epics WHERE project_id=? ORDER BY position').all(project.id).map((epic) => ({
    ...epic,
    stories: db.prepare('SELECT * FROM stories WHERE epic_id=? ORDER BY position').all(epic.id).map((story) => ({
      ...story,
      acceptanceCriteria: JSON.parse(story.acceptance_criteria),
      investFlags: JSON.parse(story.invest_flags),
      tasks: db.prepare('SELECT * FROM tasks WHERE story_id=? ORDER BY position').all(story.id)
        .filter((task) => viewer?.role !== 'intern' || db.prepare('SELECT 1 FROM task_assignees WHERE task_id=? AND user_id=?').get(task.id, viewer.id))
        .map((task) => ({
          ...task,
          assignees: db.prepare('SELECT u.id,u.name,email FROM task_assignees ta JOIN users u ON u.id=ta.user_id WHERE ta.task_id=? ORDER BY u.name').all(task.id),
          proofs: db.prepare('SELECT p.*,u.name AS user_name FROM proofs p JOIN users u ON u.id=p.user_id WHERE p.task_id=? ORDER BY p.created_at DESC').all(task.id),
        })),
    })),
  }));
  return { ...project, assigned, assignees, context: JSON.parse(project.context_json || '{}'), sprintGoals: JSON.parse(project.sprint_goals), definitionOfReady: JSON.parse(project.definition_of_ready), definitionOfDone: JSON.parse(project.definition_of_done), epics };
}

function insertBreakdown(projectId, epics) {
  const addEpic = db.prepare('INSERT INTO epics (id,project_id,title,goal,position) VALUES (?,?,?,?,?)');
  const addStory = db.prepare('INSERT INTO stories (id,epic_id,title,description,acceptance_criteria,invest_score,invest_flags,sprint_week,position) VALUES (?,?,?,?,?,?,?,?,?)');
  const addTask = db.prepare('INSERT INTO tasks (id,story_id,title,description,sprint_week,position) VALUES (?,?,?,?,?,?)');
  for (const [ei, epic] of epics.entries()) {
    const epicId = randomUUID();
    addEpic.run(epicId, projectId, String(epic.title || 'Untitled epic').slice(0, 160), String(epic.goal || ''), ei);
    for (const [si, story] of (epic.stories || []).entries()) {
      const criteria = Array.isArray(story.acceptanceCriteria) ? story.acceptanceCriteria.map(String).slice(0, 12) : [];
      const rating = quality({ ...story, acceptanceCriteria: criteria });
      const storyId = randomUUID();
      const week = Math.max(1, Math.min(4, Number(story.sprintWeek) || 1));
      addStory.run(storyId, epicId, String(story.title || 'Untitled story').slice(0, 240), String(story.description || ''), JSON.stringify(criteria), rating.score, JSON.stringify(rating.flags), week, si);
      for (const [ti, task] of (story.tasks || []).entries()) {
        const taskId = randomUUID();
        addTask.run(taskId, storyId, String(task.title || 'Untitled task').slice(0, 200), String(task.description || ''), Math.max(1, Math.min(4, Number(task.sprintWeek) || week)), ti);
        const addAssignee = db.prepare('INSERT OR IGNORE INTO task_assignees (task_id,user_id) VALUES (?,?)');
        for (const internId of (Array.isArray(task.assignedInternIds) ? task.assignedInternIds : [])) addAssignee.run(taskId, internId);
      }
    }
  }
}

function validTaskAssignees(epics) {
  for (const epic of epics) {
    for (const story of epic.stories || []) {
      for (const task of story.tasks || []) {
        const ids = [...new Set(Array.isArray(task.assignedInternIds) ? task.assignedInternIds : [])];
        if (!ids.length) continue;
        const placeholders = ids.map(() => '?').join(',');
        const found = db.prepare(`SELECT COUNT(*) AS n FROM users WHERE role='intern' AND id IN (${placeholders})`).get(...ids).n;
        if (found !== ids.length) return false;
      }
    }
  }
  return true;
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '5mb' }));
app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.post('/api/auth/login', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const user = db.prepare('SELECT id,name,email,role,password_hash FROM users WHERE email=?').get(email);
  if (!user || !timingSafeEqual(Buffer.from(user.password_hash), Buffer.from(passwordHash(password)))) return res.status(401).json({ error: 'Email or password is incorrect.' });
  const { password_hash: _hash, ...publicUser } = user;
  res.json({ token: tokenFor(user), user: publicUser });
});
app.get('/api/auth/me', authenticate, (req, res) => res.json({ user: req.user }));
app.get('/api/users', authenticate, allow('mentor'), (_req, res) => res.json({ users: db.prepare('SELECT id,name,email,role FROM users ORDER BY name').all().filter((user) => user.role === 'intern') }));
app.get('/api/ai/status', authenticate, allow('mentor'), (_req, res) => res.json({ provider: getGeminiProviderStatus() }));

app.get('/api/projects', authenticate, (req, res) => {
  const rows = req.user.role === 'mentor'
    ? db.prepare('SELECT * FROM projects ORDER BY updated_at DESC').all()
    : db.prepare("SELECT p.* FROM projects p JOIN project_members pm ON pm.project_id=p.id WHERE pm.user_id=? AND p.status='published' ORDER BY p.updated_at DESC").all(req.user.id);
  res.json({ projects: rows.map((project) => shapeProject(project, req.user)) });
});

function parseGitHubRepositoryUrl(value) {
  if (typeof value !== 'string' || value.length > 500) return null;
  let url;
  try { url = new URL(value.trim()); } catch { return null; }
  if (url.protocol !== 'https:' || !['github.com', 'www.github.com'].includes(url.hostname.toLowerCase()) || url.port || url.username || url.password) return null;
  let segments;
  try { segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent); } catch { return null; }
  if (segments.length !== 2) return null;
  const [owner, rawRepository] = segments;
  const repository = rawRepository.replace(/\.git$/i, '');
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner) || !/^[A-Za-z0-9_.-]{1,100}$/.test(repository)) return null;
  return { owner, repository };
}

app.post('/api/projects/readme', authenticate, allow('mentor'), async (req, res) => {
  const repository = parseGitHubRepositoryUrl(req.body?.url);
  if (!repository) return res.status(400).json({ error: 'Enter a GitHub repository link like https://github.com/owner/repository.' });

  try {
    const response = await fetch(`https://api.github.com/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.repository)}/readme`, {
      headers: {
        accept: 'application/vnd.github.raw+json',
        'user-agent': 'Fieldwork-Internship-Agile',
        'x-github-api-version': '2022-11-28',
        ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
      },
      signal: AbortSignal.timeout(10000),
    });

    if (response.status === 404) return res.status(404).json({ error: 'Repository or README was not found. Check the link and repository visibility.' });
    if (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0') return res.status(429).json({ error: 'GitHub API rate limit reached. Try again later or configure GITHUB_TOKEN.' });
    if (response.status === 403) return res.status(403).json({ error: 'GitHub denied access to this repository. Configure GITHUB_TOKEN for private repositories.' });
    if (!response.ok) return res.status(502).json({ error: 'GitHub could not provide this README. Try again later.' });

    const length = Number(response.headers.get('content-length') || 0);
    if (length > 100000) return res.status(413).json({ error: 'The README is larger than the 100 KB import limit.' });
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 100000) return res.status(413).json({ error: 'The README is larger than the 100 KB import limit.' });

    let readme = bytes.toString('utf8');
    if (response.headers.get('content-type')?.includes('application/json')) {
      const payload = JSON.parse(readme);
      if (payload.encoding === 'base64' && typeof payload.content === 'string') readme = Buffer.from(payload.content.replace(/\s/g, ''), 'base64').toString('utf8');
    }
    if (!readme.trim()) return res.status(422).json({ error: 'This repository README is empty.' });
    const heading = readme.match(/^\s{0,3}#\s+(.+?)\s*#*\s*$/m)?.[1]?.replace(/[`*_]/g, '').trim();
    res.json({ repository: `${repository.owner}/${repository.repository}`, title: heading || repository.repository, readme });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return res.status(504).json({ error: 'GitHub took too long to return the README. Try again.' });
    console.error('GitHub README import failed:', error);
    res.status(502).json({ error: 'Could not reach GitHub to load the README.' });
  }
});

app.post('/api/projects/clarify', authenticate, allow('mentor'), async (req, res, next) => {
  try {
    res.json(await clarifyProject(req.body));
  } catch (error) {
    if (error instanceof ZodError) return res.status(400).json({ error: 'Add a project brief before generating clarification questions.', details: error.issues });
    next(error);
  }
});

app.post('/api/projects/generate', authenticate, allow('mentor'), async (req, res, next) => {
  try {
    res.json({ ...await generateBreakdown(req.body), provider: process.env.AGILE_AI_ENDPOINT && process.env.AGILE_AI_API_KEY ? 'configured' : 'local fallback' });
  } catch (error) {
    if (error instanceof ZodError) return res.status(400).json({ error: 'Answer the required project questions before generating.', details: error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })) });
    next(error);
  }
});

app.post('/api/projects', authenticate, allow('mentor'), (req, res, next) => {
  try {
    const { title, description, epics = [], weeks = 4, startDate, context = {}, sprintGoals = [], definitionOfReady = [], definitionOfDone = [], wipLimit = 2, completionThreshold = 80, onTimeThreshold = 80, requireOnTime = false } = req.body || {};
    if (!String(title || '').trim() || !String(description || '').trim() || !Array.isArray(epics)) return res.status(400).json({ error: 'Project title, brief, and breakdown are required.' });
    if (!validTaskAssignees(epics)) return res.status(400).json({ error: 'Each task assignee must be a valid intern account.' });
    const id = randomUUID();
    db.exec('BEGIN IMMEDIATE');
    db.prepare('INSERT INTO projects (id,title,description,context_json,weeks,start_date,sprint_goals,definition_of_ready,definition_of_done,wip_limit,completion_threshold,on_time_threshold,require_on_time) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
      id, title.trim().slice(0, 160), description.trim(), JSON.stringify(context), Math.max(1, Math.min(4, Number(weeks) || 4)), startDate || new Date().toISOString().slice(0, 10),
      JSON.stringify(sprintGoals), JSON.stringify(definitionOfReady), JSON.stringify(definitionOfDone), Math.max(1, Math.min(10, Number(wipLimit) || 2)),
      Math.max(1, Math.min(100, Number(completionThreshold) || 80)), Math.max(1, Math.min(100, Number(onTimeThreshold) || 80)), requireOnTime ? 1 : 0,
    );
    insertBreakdown(id, epics);
    db.exec('COMMIT');
    res.status(201).json({ project: shapeProject(db.prepare('SELECT * FROM projects WHERE id=?').get(id)) });
  } catch (error) { try { db.exec('ROLLBACK'); } catch {} next(error); }
});

app.put('/api/projects/:id', authenticate, allow('mentor'), (req, res, next) => {
  try {
    const project = db.prepare('SELECT * FROM projects WHERE id=?').get(req.params.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    if (project.status !== 'draft') return res.status(409).json({ error: 'Published projects cannot be edited.' });
    const { title, description, epics = [], weeks = 4, startDate, context = JSON.parse(project.context_json || '{}'), sprintGoals = JSON.parse(project.sprint_goals), definitionOfReady = JSON.parse(project.definition_of_ready), definitionOfDone = JSON.parse(project.definition_of_done), wipLimit = project.wip_limit, completionThreshold = project.completion_threshold, onTimeThreshold = project.on_time_threshold, requireOnTime = project.require_on_time === 1 } = req.body || {};
    if (!String(title || '').trim() || !String(description || '').trim() || !Array.isArray(epics)) return res.status(400).json({ error: 'Project title, brief, and breakdown are required.' });
    if (!validTaskAssignees(epics)) return res.status(400).json({ error: 'Each task assignee must be a valid intern account.' });
    db.exec('BEGIN IMMEDIATE');
    db.prepare('UPDATE projects SET title=?,description=?,context_json=?,weeks=?,start_date=?,sprint_goals=?,definition_of_ready=?,definition_of_done=?,wip_limit=?,completion_threshold=?,on_time_threshold=?,require_on_time=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(
      title.trim().slice(0, 160), description.trim(), JSON.stringify(context), Math.max(1, Math.min(4, Number(weeks) || 4)), startDate || project.start_date,
      JSON.stringify(sprintGoals), JSON.stringify(definitionOfReady), JSON.stringify(definitionOfDone), Math.max(1, Math.min(10, Number(wipLimit) || 2)),
      Math.max(1, Math.min(100, Number(completionThreshold) || 80)), Math.max(1, Math.min(100, Number(onTimeThreshold) || 80)), requireOnTime ? 1 : 0, project.id,
    );
    db.prepare('DELETE FROM epics WHERE project_id=?').run(project.id);
    insertBreakdown(project.id, epics);
    db.exec('COMMIT');
    res.json({ project: shapeProject(db.prepare('SELECT * FROM projects WHERE id=?').get(project.id)) });
  } catch (error) { try { db.exec('ROLLBACK'); } catch {} next(error); }
});

app.post('/api/projects/:id/publish', authenticate, allow('mentor'), (req, res) => {
  const internIds = [...new Set(Array.isArray(req.body?.internIds) ? req.body.internIds : [req.body?.internId].filter(Boolean))];
  if (!internIds.length || internIds.length > 30) return res.status(400).json({ error: 'Choose between 1 and 30 interns to assign this project to.' });
  const placeholders = internIds.map(() => '?').join(',');
  const interns = db.prepare(`SELECT id FROM users WHERE role='intern' AND id IN (${placeholders})`).all(...internIds);
  if (interns.length !== internIds.length) return res.status(400).json({ error: 'One or more selected accounts are not interns.' });
  const project = db.prepare('SELECT * FROM projects WHERE id=?').get(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  if (project.status !== 'draft') return res.status(409).json({ error: 'This project is already published.' });
  const taskIds = db.prepare('SELECT t.id FROM tasks t JOIN stories s ON s.id=t.story_id JOIN epics e ON e.id=s.epic_id WHERE e.project_id=?').all(project.id).map((task) => task.id);
  const existingAssignees = taskIds.flatMap((taskId) => db.prepare('SELECT user_id FROM task_assignees WHERE task_id=?').all(taskId).map((row) => row.user_id));
  if (existingAssignees.some((userId) => !internIds.includes(userId))) return res.status(400).json({ error: 'Every task assignee must also be assigned to this project.' });
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare("UPDATE projects SET status='published',assigned_to=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(internIds[0], project.id);
    db.prepare('DELETE FROM project_members WHERE project_id=?').run(project.id);
    const addMember = db.prepare('INSERT INTO project_members (project_id,user_id) VALUES (?,?)');
    internIds.forEach((userId) => addMember.run(project.id, userId));
    const addTaskAssignee = db.prepare('INSERT OR IGNORE INTO task_assignees (task_id,user_id) VALUES (?,?)');
    for (const taskId of taskIds) {
      if (!db.prepare('SELECT 1 FROM task_assignees WHERE task_id=?').get(taskId)) internIds.forEach((userId) => addTaskAssignee.run(taskId, userId));
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  res.json({ project: shapeProject(db.prepare('SELECT * FROM projects WHERE id=?').get(project.id)) });
});

app.post('/api/stories/:id/regenerate', authenticate, allow('mentor'), async (req, res, next) => {
  const story = db.prepare('SELECT * FROM stories WHERE id=?').get(req.params.id);
  if (!story) return res.status(404).json({ error: 'Story not found.' });
  const project = db.prepare('SELECT p.* FROM projects p JOIN epics e ON e.project_id=p.id JOIN stories s ON s.epic_id=e.id WHERE s.id=?').get(story.id);
  if (project.status !== 'draft') return res.status(409).json({ error: 'Only draft stories can be regenerated.' });
  try {
    const improved = await regenerateStory(project.description, { ...story, acceptanceCriteria: JSON.parse(story.acceptance_criteria) }, JSON.parse(project.context_json || '{}'));
    const criteria = Array.isArray(improved.acceptanceCriteria) ? improved.acceptanceCriteria : [];
    const rating = quality({ ...improved, acceptanceCriteria: criteria });
    db.exec('BEGIN IMMEDIATE');
    db.prepare('UPDATE stories SET title=?,description=?,acceptance_criteria=?,invest_score=?,invest_flags=? WHERE id=?').run(String(improved.title).slice(0, 240), String(improved.description || ''), JSON.stringify(criteria), rating.score, JSON.stringify(rating.flags), story.id);
    db.prepare('DELETE FROM tasks WHERE story_id=?').run(story.id);
    const addTask = db.prepare('INSERT INTO tasks (id,story_id,title,description,sprint_week,position) VALUES (?,?,?,?,?,?)');
    (improved.tasks || []).forEach((task, index) => addTask.run(randomUUID(), story.id, String(task.title || 'Task').slice(0, 200), String(task.description || ''), story.sprint_week, index));
    db.exec('COMMIT');
    const updatedProject = db.prepare('SELECT * FROM projects WHERE id=?').get(project.id);
    res.json({ story: shapeProject(updatedProject).epics.flatMap((epic) => epic.stories).find((item) => item.id === story.id) });
  } catch (error) { try { db.exec('ROLLBACK'); } catch {} next(error); }
});

function taskProject(taskId) {
  return db.prepare('SELECT p.* FROM tasks t JOIN stories s ON s.id=t.story_id JOIN epics e ON e.id=s.epic_id JOIN projects p ON p.id=e.project_id WHERE t.id=?').get(taskId);
}

app.get('/api/dashboard', authenticate, (req, res) => {
  const projects = req.user.role === 'mentor'
    ? db.prepare("SELECT * FROM projects WHERE status='published' ORDER BY updated_at DESC").all()
    : db.prepare("SELECT p.* FROM projects p JOIN project_members pm ON pm.project_id=p.id WHERE p.status='published' AND pm.user_id=? ORDER BY p.updated_at DESC").all(req.user.id);
  const summaries = projects.map((project) => {
    const assignedFilter = req.user.role === 'intern' ? ' AND EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id=t.id AND ta.user_id=?)' : '';
    const queryParams = req.user.role === 'intern' ? [project.id, req.user.id] : [project.id];
    const counts = db.prepare(`SELECT COUNT(DISTINCT t.id) AS total,SUM(CASE WHEN t.status='done' THEN 1 ELSE 0 END) AS done,SUM(CASE WHEN t.status='review' THEN 1 ELSE 0 END) AS review FROM tasks t JOIN stories s ON s.id=t.story_id JOIN epics e ON e.id=s.epic_id WHERE e.project_id=?${assignedFilter}`).get(...queryParams);
    const overdue = db.prepare(`SELECT COUNT(DISTINCT t.id) AS n FROM tasks t JOIN stories s ON s.id=t.story_id JOIN epics e ON e.id=s.epic_id WHERE e.project_id=? AND t.status!='done' AND t.due_date < date('now')${assignedFilter}`).get(...queryParams).n;
    const total = counts.total || 0;
    const assignees = db.prepare('SELECT u.id,u.name FROM project_members pm JOIN users u ON u.id=pm.user_id WHERE pm.project_id=? ORDER BY u.name').all(project.id);
    return { ...project, assignees, intern: assignees.length ? { id: assignees[0].id, name: assignees.map((item) => item.name).join(', ') } : null, total, done: counts.done || 0, review: counts.review || 0, overdue, completion: total ? Math.round((counts.done / total) * 100) : 0 };
  });
  const tasks = req.user.role === 'intern'
    ? db.prepare("SELECT DISTINCT t.status FROM tasks t JOIN task_assignees ta ON ta.task_id=t.id JOIN stories s ON s.id=t.story_id JOIN epics e ON e.id=s.epic_id JOIN projects p ON p.id=e.project_id WHERE p.status='published' AND ta.user_id=?").all(req.user.id)
    : db.prepare("SELECT t.status FROM tasks t JOIN stories s ON s.id=t.story_id JOIN epics e ON e.id=s.epic_id JOIN projects p ON p.id=e.project_id WHERE p.status='published'").all();
  res.json({ projects: summaries, totals: { projects: summaries.length, tasks: tasks.length, done: tasks.filter((task) => task.status === 'done').length, review: tasks.filter((task) => task.status === 'review').length } });
});

app.patch('/api/tasks/:id', authenticate, (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found.' });
  const project = taskProject(task.id);
  if (!project || (req.user.role === 'intern' && (!projectFor(project.id, req.user) || !db.prepare('SELECT 1 FROM task_assignees WHERE task_id=? AND user_id=?').get(task.id, req.user.id)))) return res.status(403).json({ error: 'This task is not assigned to your account.' });
  if (req.user.role === 'intern' && task.status === 'done') return res.status(403).json({ error: 'This task has been signed off by a mentor.' });
  const status = String(req.body?.status || '');
  if (!['todo','progress','review','done'].includes(status)) return res.status(400).json({ error: 'Choose a valid task status.' });
  if (req.user.role === 'intern' && status === 'done') return res.status(403).json({ error: 'Only a mentor can sign off a task.' });
  if (req.user.role === 'intern' && status === 'progress' && task.status !== 'progress') {
    const activeCount = db.prepare("SELECT COUNT(DISTINCT t.id) AS n FROM tasks t JOIN stories s ON s.id=t.story_id JOIN epics e ON e.id=s.epic_id JOIN task_assignees ta ON ta.task_id=t.id WHERE e.project_id=? AND ta.user_id=? AND t.status='progress'").get(project.id, req.user.id).n;
    if (activeCount >= project.wip_limit) return res.status(409).json({ error: `Your work-in-progress limit is ${project.wip_limit}. Finish or request review on a task first.` });
  }
  if (req.user.role === 'intern' && status === 'review' && !db.prepare('SELECT 1 FROM proofs WHERE task_id=? AND user_id=?').get(task.id, req.user.id)) return res.status(400).json({ error: 'Attach proof before requesting review.' });
  db.prepare("UPDATE tasks SET status=?,completed_at=CASE WHEN ?='done' THEN CURRENT_TIMESTAMP ELSE NULL END,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(status, status, task.id);
  res.json({ task: db.prepare('SELECT * FROM tasks WHERE id=?').get(task.id) });
});

app.post('/api/tasks/:id/proofs', authenticate, allow('intern'), async (req, res, next) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found.' });
  const project = taskProject(task.id);
  if (!project || !projectFor(project.id, req.user) || !db.prepare('SELECT 1 FROM task_assignees WHERE task_id=? AND user_id=?').get(task.id, req.user.id)) return res.status(403).json({ error: 'This task is not assigned to your account.' });
  if (task.status === 'done') return res.status(403).json({ error: 'This task has been signed off by a mentor.' });
  const note = String(req.body?.note || '').trim().slice(0, 1000);
  let url = String(req.body?.url || '').trim().slice(0, 1000);
  if (url) {
    let parsedUrl;
    try { parsedUrl = new URL(url); } catch {}
    if (!parsedUrl || !['http:','https:'].includes(parsedUrl.protocol)) return res.status(400).json({ error: 'Proof links must use http or https.' });
  }
  const id = randomUUID();
  if (req.body?.upload) {
    const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body.upload));
    if (!match) return res.status(400).json({ error: 'Upload a PNG or JPEG screenshot.' });
    const bytes = Buffer.from(match[2], 'base64');
    if (bytes.length > 3 * 1024 * 1024) return res.status(413).json({ error: 'Screenshots must be smaller than 3 MB.' });
    const extension = match[1] === 'jpeg' ? 'jpg' : 'png';
    const filename = `${id}.${extension}`;
    try { await writeFile(path.join(uploads, filename), bytes, { flag: 'wx' }); } catch (error) { return next(error); }
    url = `/api/proofs/${id}/file?type=${extension}`;
  }
  if (!note && !url) return res.status(400).json({ error: 'Add a note, link, or screenshot as proof.' });
  db.prepare('INSERT INTO proofs (id,task_id,user_id,note,url) VALUES (?,?,?,?,?)').run(id, task.id, req.user.id, note, url);
  res.status(201).json({ proof: db.prepare('SELECT * FROM proofs WHERE id=?').get(id) });
});

app.get('/api/proofs/:id/file', authenticate, (req, res) => {
  const proof = db.prepare(`SELECT pr.id,pr.url,p.id AS project_id,p.status AS project_status,t.id AS task_id
    FROM proofs pr JOIN tasks t ON t.id=pr.task_id JOIN stories s ON s.id=t.story_id
    JOIN epics e ON e.id=s.epic_id JOIN projects p ON p.id=e.project_id WHERE pr.id=?`).get(req.params.id);
  if (!proof) return res.status(404).json({ error: 'Screenshot not found.' });
  if (req.user.role === 'intern' && (!projectFor(proof.project_id, req.user) || !db.prepare('SELECT 1 FROM task_assignees WHERE task_id=? AND user_id=?').get(proof.task_id, req.user.id))) return res.status(403).json({ error: 'This screenshot is not assigned to your account.' });
  const extension = String(req.query.type || '');
  if (!['png','jpg'].includes(extension) || proof.url !== `/api/proofs/${proof.id}/file?type=${extension}`) return res.status(404).json({ error: 'Screenshot not found.' });
  res.sendFile(path.join(uploads, `${proof.id}.${extension}`), (error) => {
    if (error && !res.headersSent) res.status(error.statusCode || 404).json({ error: 'Screenshot not found.' });
  });
});

app.get('/api/evaluations', authenticate, (req, res) => {
  const rows = req.user.role === 'mentor'
    ? db.prepare('SELECT e.*,p.title AS project_title,u.name AS intern_name FROM evaluations e JOIN projects p ON p.id=e.project_id JOIN users u ON u.id=e.intern_id ORDER BY e.created_at DESC').all()
    : db.prepare('SELECT e.*,p.title AS project_title,u.name AS intern_name FROM evaluations e JOIN projects p ON p.id=e.project_id JOIN users u ON u.id=e.intern_id WHERE e.intern_id=? ORDER BY e.created_at DESC').all(req.user.id);
  res.json({ evaluations: rows });
});

app.post('/api/projects/:id/evaluations', authenticate, allow('mentor'), (req, res) => {
  const project = db.prepare("SELECT * FROM projects WHERE id=? AND status='published'").get(req.params.id);
  if (!project) return res.status(404).json({ error: 'Published project not found.' });
  const internId = String(req.body?.internId || project.assigned_to || '');
  if (!db.prepare('SELECT 1 FROM project_members WHERE project_id=? AND user_id=?').get(project.id, internId)) return res.status(400).json({ error: 'Choose an intern assigned to this project.' });
  const score = Math.max(1, Math.min(5, Number(req.body?.score) || 3));
  const summary = String(req.body?.summary || '').trim();
  if (!summary) return res.status(400).json({ error: 'Add a short evaluation summary.' });
  const counts = db.prepare("SELECT COUNT(DISTINCT t.id) AS total,SUM(CASE WHEN t.status='done' THEN 1 ELSE 0 END) AS done,SUM(CASE WHEN t.status='done' AND t.completed_at IS NOT NULL AND t.completed_at<=datetime(t.due_date,'+1 day') THEN 1 ELSE 0 END) AS on_time FROM tasks t JOIN stories s ON s.id=t.story_id JOIN epics e ON e.id=s.epic_id JOIN task_assignees ta ON ta.task_id=t.id WHERE e.project_id=? AND ta.user_id=?").get(project.id, internId);
  const completion = counts.total ? Math.round((counts.done / counts.total) * 100) : 0;
  const onTimeRate = counts.done ? Math.round(((counts.on_time || 0) / counts.done) * 100) : 0;
  const meetsCompletion = completion >= project.completion_threshold;
  const meetsOnTime = !project.require_on_time || onTimeRate >= project.on_time_threshold;
  const eligible = meetsCompletion && meetsOnTime;
  const id = randomUUID();
  db.prepare('INSERT INTO evaluations (id,project_id,intern_id,score,summary,incentive_eligible,incentive_amount,completion_rate,on_time_rate) VALUES (?,?,?,?,?,?,?,?,?)').run(id, project.id, internId, score, summary, eligible ? 1 : 0, eligible ? 800 : 0, completion, onTimeRate);
  const evaluation = db.prepare('SELECT e.*,p.title AS project_title,u.name AS intern_name FROM evaluations e JOIN projects p ON p.id=e.project_id JOIN users u ON u.id=e.intern_id WHERE e.id=?').get(id);
  res.status(201).json({ evaluation: { ...evaluation, completion, onTimeRate } });
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: error.message || 'Something went wrong.' });
});

const port = Number(process.env.PORT) || 3001;
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(root, 'dist')));
  app.get('*splat', (_req, res) => res.sendFile(path.join(root, 'dist', 'index.html')));
}
createServer(app).listen(port, '0.0.0.0', () => console.log(`Fieldwork API listening on http://localhost:${port}`));