// Checks the documents: every link between files works, every flow (F1…) and rule (R1…) of the product specification is
// built in exactly one milestone, and every Figma screen in a work item. Run with `pnpm docs:check`; CI runs it on every
// pull request, but without the specification, which has its own private repository. So run it here too.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SPEC = path.join(ROOT, 'docs/mvp-spec');
const SKIP = new Set(['node_modules', '.git', '.venv', '.next', '.turbo', 'build']);

export function links(markdown) {
  const text = markdown.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
  return [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).filter((to) => !/^(https?:|mailto:|#)/.test(to));
}

export const headings = (markdown, letter) =>
  [...markdown.matchAll(new RegExp(`^## (${letter}\\d+)\\.`, 'gm'))].map((m) => m[1]);

/** The ids after **Builds:** in a milestone. "F40 to F43" counts all four. */
export function builds(markdown) {
  const line = /^\*\*Builds:\*\*(.*)$/m.exec(markdown)?.[1] ?? '';
  return [...line.matchAll(/([FR])(\d+)(?: to \1(\d+))?/g)].flatMap(([, letter, from, to]) =>
    Array.from({ length: Number(to ?? from) - Number(from) + 1 }, (_, i) => `${letter}${Number(from) + i}`),
  );
}

export function coverage(wanted, milestones) {
  const places = new Map(wanted.map((id) => [id, []]));
  const problems = [];
  for (const [name, ids] of milestones) {
    for (const id of ids) {
      if (places.has(id)) places.get(id).push(name);
      else problems.push(`${name} builds ${id}, which is not in the specification`);
    }
  }
  for (const [id, names] of places) {
    if (names.length !== 1) problems.push(`${id} is in ${names.length === 0 ? 'no milestone' : names.join(' and ')}`);
  }
  return problems;
}

function markdownFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (SKIP.has(entry.name)) return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return markdownFiles(full);
    return entry.name.endsWith('.md') ? [full] : [];
  });
}

function main() {
  const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
  const problems = [];
  const specified = existsSync(path.join(SPEC, 'README.md'));
  const files = markdownFiles(ROOT);
  for (const file of files) {
    for (const to of links(readFileSync(file, 'utf8'))) {
      const target = path.resolve(path.dirname(file), decodeURIComponent(to.split('#')[0]));
      if (!specified && target.startsWith(SPEC + path.sep)) continue;
      if (!existsSync(target)) problems.push(`${path.relative(ROOT, file)}: ${to} leads nowhere`);
    }
  }
  const roadmap = path.join(ROOT, 'docs/delivery/roadmap');
  const milestones = readdirSync(roadmap)
    .filter((name) => /^m\d+\.md$/.test(name) && statSync(path.join(roadmap, name)).isFile())
    .map((name) => [name.replace('.md', '').toUpperCase(), builds(read(`docs/delivery/roadmap/${name}`))]);
  const wanted = specified
    ? [
        ...headings(read('docs/mvp-spec/04-user-flows.md'), 'F'),
        ...headings(read('docs/mvp-spec/05-network-rules.md'), 'R'),
      ]
    : [];
  if (specified) problems.push(...coverage(wanted, milestones));
  else console.log("The specification isn't in this copy, so its links, flows and rules were not checked.");
  const rows = milestones.map(([name]) => read(`docs/delivery/roadmap/${name.toLowerCase()}.md`)).join('\n');
  const screens = JSON.parse(read('design/figma/steps.json')).pages.flatMap(({ page, steps }) =>
    steps.map(({ step, item }) => ({ name: `${page} ${step}`, item })),
  );
  for (const { name, item } of screens) {
    if (!item || !rows.includes(`| ${item} |`)) problems.push(`the screen ${name} is in no work item`);
  }
  for (const problem of problems) console.error(problem);
  console.log(
    `${files.length} documents, ${wanted.length} flows and rules, ${screens.length} screens, ${problems.length} problems.`,
  );
  if (problems.length > 0 || (specified && wanted.length === 0)) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
