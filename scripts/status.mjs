// Where is the work? The first command of every session, for a person or an agent who wasn't here: the branch, its work
// item with Progress and Next, the last commits, the pull request, and what isn't saved. It fetches, and changes nothing.
import { execFileSync } from 'node:child_process';
import { existsSync, globSync, readFileSync } from 'node:fs';

const ITEMS = 'docs/delivery/work-items';
const SPEC = 'docs/mvp-spec';

const run = (command, args, timeout = 15_000) => {
  try {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1' };
    return execFileSync(command, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout,
      env,
    }).trimEnd();
  } catch {
    return '';
  }
};
const git = (...args) => run('git', args);
const show = (title, text) => console.log(`\n${title}:\n${text || 'nothing'}`);

const field = (text, name) => new RegExp(`^${name}: (.*)$`, 'm').exec(text)?.[1]?.replaceAll('`', '').trim() ?? '';
const next = (text) => /^\*\*Next:\*\* (.*)$/m.exec(text)?.[1] ?? 'not written down';
const id = (file) => /M\d+\.\d+[a-z]?/.exec(file)?.[0] ?? file;

const items = globSync(`${ITEMS}/m*/*.md`)
  .map((file) => ({ file, text: readFileSync(file, 'utf8') }))
  .map((item) => ({
    ...item,
    id: id(item.file),
    status: field(item.text, 'Status'),
    branch: field(item.text, 'Branch'),
  }))
  .sort((a, b) => a.file.localeCompare(b.file, 'en', { numeric: true }));
const progress = (item) => /^## Progress[\s\S]*$/m.exec(item.text)?.[0].trim() ?? 'It has no Progress section.';

// The prefix is empty at the top of a repository. Inside another repository it isn't.
const isRepository = git('rev-parse', '--show-prefix', '--is-inside-work-tree') === '\ntrue';
if (isRepository) git('fetch', '--quiet', '--prune');

const branch = isRepository
  ? git('branch', '--show-current') || '(no branch)'
  : '(this folder is not a Git repository yet)';
console.log(`Branch: ${branch}`);

const current = items.find((item) => item.branch === branch);
// Finished, or it waits for Gordon: either way there is nothing to do for an agent.
const resting = (item) => ['DONE', 'BLOCKED'].includes(item?.status);
const running = items.filter(({ status }) => status === 'IN PROGRESS');
if (current && !resting(current)) {
  console.log(`Go on with: ${current.file} (${current.status})\n\n${progress(current)}`);
} else {
  // Another agent's branch that isn't in develop yet. What it was doing stands in its own copy of the work item.
  const base = git('rev-parse', '--verify', '--quiet', 'origin/develop') ? 'origin/develop' : 'develop';
  const seen = new Set(['develop', 'main', 'HEAD', 'origin', branch]);
  const unfinished = git(
    'for-each-ref',
    '--sort=-committerdate',
    `--no-merged=${base}`,
    '--format=%(refname:short)%09%(committerdate:relative)%09%(subject)',
    'refs/heads',
    'refs/remotes/origin',
  )
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split('\t'))
    .map(([ref, when, subject]) => ({ ref, when, subject, name: ref.replace(/^origin\//, '') }))
    .filter(({ name }) => !name.startsWith('dependabot/') && !seen.has(name) && seen.add(name))
    .map((found) => ({ ...found, item: items.find((item) => item.branch === found.name) }))
    .filter(({ item }) => !resting(item));
  const taken = new Set(unfinished.map(({ item }) => item));
  // An item without a file is an old one that is finished, or one of a milestone that nobody has opened yet.
  const open = new Set(items.map((item) => item.id.split('.')[0]));
  const done = (wanted) =>
    open.has(wanted.split('.')[0]) && items.every((item) => item.id !== wanted || item.status === 'DONE');
  const ready = items.find(
    (item) =>
      !resting(item) && !taken.has(item) && (field(item.text, 'Needs').match(/M\d+\.\d+[a-z]?/g) ?? []).every(done),
  );

  if (unfinished.length > 0) {
    const lines = unfinished.map(({ ref, name, when, subject, item }) => {
      const text = item ? git('show', `${ref}:${item.file}`) || item.text : '';
      return `- git switch ${name}   (last saved ${when}: ${subject})${text && `\n  Next: ${next(text)}`}`;
    });
    show('Unfinished branches, the newest first. Go on with the first one', lines.join('\n'));
  } else if (running.length > 0) {
    show(`Go on with ${running[0].file}`, progress(running[0]));
  } else if (ready) {
    show('Start next', `${ready.file}\nBranch: ${ready.branch}`);
  } else {
    const waiting = items.filter((item) => !resting(item)).map((item) => `${item.id} waits for another\n`);
    const finished = items.every(({ status }) => status === 'DONE');
    show(
      finished ? 'Every work item is DONE' : 'No other work item can start',
      `${waiting.join('')}Open the next milestone: ${ITEMS}/README.md says how`,
    );
  }
}

const blocked = items.filter(({ status }) => status === 'BLOCKED');
if (blocked.length > 0) {
  show('Waits for Gordon', blocked.map(({ file, text }) => `${file}\n  Next: ${next(text)}`).join('\n'));
}

if (isRepository) {
  const behind = git('log', '--oneline', '..@{upstream}');
  show('Last commits', git('log', '-5', '--format=%h %ar: %s'));
  show("Not committed. This is the last agent's work: read it with git diff, and finish it", git('status', '--short'));
  show(
    'Not pushed',
    git('log', '--oneline', '@{upstream}..') || (git('rev-parse', '@{upstream}') ? '' : 'the whole branch'),
  );
  if (behind) show('Pushed by someone else. Run git pull first', behind);
  const pull = run('gh', ['pr', 'view', '--json', 'url,state,statusCheckRollup']);
  if (pull) {
    const { url, state, statusCheckRollup: checks } = JSON.parse(pull);
    const bad = checks.filter((check) =>
      ['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ERROR'].includes(check.conclusion || check.state),
    );
    const busy = checks.filter((check) => (check.status ?? 'COMPLETED') !== 'COMPLETED' || check.state === 'PENDING');
    const names = (list) => list.map((check) => check.name ?? check.context).join(', ');
    show('Pull request', `${url} (${state})\nFailed: ${names(bad) || 'none'}. Still running: ${names(busy) || 'none'}`);
  }
}

if (!existsSync(`${SPEC}/README.md`)) {
  show('The specification is missing', 'docs/delivery/setup/cloud-development.md, "When something doesn\'t work"');
} else if (existsSync(`${SPEC}/.git`)) {
  show('Not saved in the specification, which is its own repository', git('-C', SPEC, 'status', '--short', '--branch'));
}

const keys = {
  GitHub: 'GH_TOKEN',
  Supabase: 'SUPABASE_ACCESS_TOKEN',
  Vercel: 'VERCEL_TOKEN',
  Cloudflare: 'CLOUDFLARE_TOKEN',
};
show(
  'Keys on this computer',
  Object.entries(keys)
    .map(([name, key]) => `${name}: ${process.env[key] ? 'yes' : 'no'}`)
    .join(', '),
);
