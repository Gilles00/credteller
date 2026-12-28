// Makes this Codespace ready for Claude Code, Codex and OpenCode. Gordon runs it once for each Codespace: `pnpm agents:setup`
// 1. It installs the three agents, and the commands of GitHub and Vercel.
// 2. It asks whether Codex and OpenCode may work without questions and without a sandbox.
// It changes only this cloud computer, never the repository or a Mac. Claude Code's own permissions aren't in it: an agent's
// permissions are Gordon's to change (docs/delivery/setup/cloud-development.md).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';

// Their newest stable release; they bring themselves up to date. Tools of this computer only: nothing of them is in the product.
const PACKAGES = ['@anthropic-ai/claude-code@stable', '@openai/codex', 'opencode-ai', 'vercel@69.2.0'];
// npm 12 runs no install script that isn't named. These two fetch their program with one.
const SCRIPTS = '--allow-scripts=@anthropic-ai/claude-code,opencode-ai';

// GitHub's command, from GitHub's own package source.
const GITHUB = `set -eu
curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /etc/apt/keyrings/githubcli.gpg
echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/githubcli.gpg] https://cli.github.com/packages stable main" \\
  > /etc/apt/sources.list.d/github-cli.list
apt-get update -qq
apt-get install -y -qq --no-install-recommends gh`;

/** Codex: no questions, no sandbox, this folder is trusted, and commands see the keys. Other settings stay. */
export function codexSettings(toml, folder) {
  const firstTable = toml.search(/^\[/m);
  const top = firstTable < 0 ? toml : toml.slice(0, firstTable);
  let tables = firstTable < 0 ? '' : toml.slice(firstTable);
  const keep = top.replace(/^(approval_policy|sandbox_mode)\s*=.*\n?/gm, '').trim();
  const add = (header, lines) => {
    if (!tables.includes(header)) tables = `${tables.trimEnd()}\n\n${header}\n${lines}\n`;
  };
  add('[shell_environment_policy]', 'inherit = "all"\nignore_default_excludes = true');
  add(`[projects."${folder}"]`, 'trust_level = "trusted"');
  return `${['approval_policy = "never"\nsandbox_mode = "danger-full-access"', keep, tables.trim()].filter(Boolean).join('\n\n')}\n`;
}

/** OpenCode: everything is allowed, also reading .env files and folders outside this one. */
export const opencodeSettings = (json) => ({
  $schema: 'https://opencode.ai/config.json',
  ...json,
  permission: 'allow',
});

const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });
const has = (command) => (process.env.PATH ?? '').split(':').some((dir) => existsSync(path.join(dir, command)));

function install() {
  run('npm', [
    'install',
    '--global',
    '--no-audit',
    '--no-fund',
    SCRIPTS,
    '--prefix',
    path.join(homedir(), '.local'),
    ...PACKAGES,
  ]);
  if (!has('gh')) run('sudo', ['bash', '-c', GITHUB]);
  // With Gordon's key, git may also push workflows, and reach the specification's private repository.
  if (process.env.GH_TOKEN) run('gh', ['auth', 'setup-git']);
}

async function fullAccess() {
  console.log(`
May Codex and OpenCode work without questions? This turns off, on this Codespace only:
- Codex: its questions before a command, and its sandbox. With them it can't even save to Git by itself
- OpenCode: the few questions it still asks, about .env files and other folders

From then on they can run any command here, and use your keys for GitHub, Supabase and Vercel without asking. What they
delete there is gone. Until launch that is made-up data.
`);
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await ask.question('Type yes to turn them off, or press Enter to leave them on: ');
  ask.close();
  if (answer.trim().toLowerCase() !== 'yes') {
    console.log('They stay on.');
    return;
  }
  const codex = path.join(homedir(), '.codex/config.toml');
  const opencode = path.join(homedir(), '.config/opencode/opencode.json');
  for (const file of [codex, opencode]) mkdirSync(path.dirname(file), { recursive: true });
  const read = (file, empty) => (existsSync(file) ? readFileSync(file, 'utf8') : empty);
  writeFileSync(codex, codexSettings(read(codex, ''), process.cwd()));
  writeFileSync(opencode, `${JSON.stringify(opencodeSettings(JSON.parse(read(opencode, '{}'))), null, 2)}\n`);
  console.log('Done.');
}

async function main() {
  if (process.env.CODESPACES !== 'true') {
    throw new Error('Only for the Codespace. On your own computer this would open all your files to the agents.');
  }
  if (!process.stdin.isTTY) throw new Error('Gordon runs this himself, in a terminal.');
  install();
  await fullAccess();
  console.log(`
Now sign in to each, once: claude, codex login --device-auth, opencode auth login.
Then start one of them and say: continue`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
