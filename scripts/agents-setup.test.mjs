import assert from 'node:assert/strict';
import { test } from 'node:test';

import { codexSettings, opencodeSettings } from './agents-setup.mjs';

test("Codex's own settings stay, and doing it twice changes nothing more", () => {
  const before = `model = "some-model"\napproval_policy = "on-request"\n\n[projects."/other"]\ntrust_level = "trusted"\n`;
  const once = codexSettings(before, '/workspaces/credteller');
  assert.match(
    once,
    /^approval_policy = "never"\nsandbox_mode = "danger-full-access"\n\nmodel = "some-model"\n\n\[projects\."\/other"\]/,
  );
  assert.match(once, /\[projects\."\/workspaces\/credteller"\]\ntrust_level = "trusted"/);
  assert.equal(once.match(/approval_policy/g).length, 1);
  assert.equal(codexSettings(once, '/workspaces/credteller'), once);
});

test("OpenCode's own settings stay", () => {
  assert.deepEqual(opencodeSettings({ model: 'a/b', permission: { bash: 'ask' } }), {
    $schema: 'https://opencode.ai/config.json',
    model: 'a/b',
    permission: 'allow',
  });
});
