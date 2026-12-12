// @ts-nocheck
// scripts/coolify-deploy runs against a stub `curl` on PATH that logs each
// request and answers from canned JSON, so no Coolify is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../scripts/coolify-deploy', import.meta.url));
const SHA = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const PIN = `PATCH /applications/app-uuid {"git_commit_sha":"${SHA}"}`;
const RESTORE = `PATCH /applications/app-uuid {"git_commit_sha":"${OLD}"}`;

const STUB_CURL = `#!/bin/bash
echo "$*" >> "$STUB_DIR/argv.log"
method=GET out=/dev/null data="" url=""
while [ $# -gt 0 ]; do
  case "$1" in
    -X) method=$2; shift 2 ;;
    -o) out=$2; shift 2 ;;
    -w|--resolve|--max-time) shift 2 ;;
    -d) data=$2; shift 2 ;;
    -H) [[ "$2" == @* ]] && cat "\${2#@}" >> "$STUB_DIR/headers.log"; shift 2 ;;
    http*) url=$1; shift ;;
    *) shift ;;
  esac
done
path=\${url#*/api/v1}
echo "$method $path $data" >> "$STUB_DIR/calls.log"
code=200
case "$method $path" in
  "GET /applications/"*) body='{"git_commit_sha":"${OLD}"}' ;;
  "PATCH /applications/"*) body='{"uuid":"x"}'; code=$PATCH_CODE ;;
  "POST /deploy") body=$DEPLOY_BODY; code=$DEPLOY_CODE ;;
  "GET /deployments/dep123")
    n=$(($(cat "$STUB_DIR/polls" 2>/dev/null || echo 0) + 1)); echo $n > "$STUB_DIR/polls"
    body=$(sed -n "\${n}p" "$STUB_DIR/polls.txt"); [ -n "$body" ] || body=$(tail -1 "$STUB_DIR/polls.txt")
    [ "$body" != HTTP500 ] || { body='{}'; code=500; } ;;
  *) body='{}'; code=404 ;;
esac
printf '%s' "$body" > "$out"
printf '%s' "$code"
`;

const deployment = (status, extra = {}) => JSON.stringify({ status, commit: SHA, ...extra });

function runDeploy({ polls = [deployment('finished')], patchCode = 200, deployCode = 200, deployBody = '{"deployments":[{"deployment_uuid":"dep123"}]}', args = ['app-uuid', SHA] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'coolify-deploy-'));
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '');
  try {
    writeFileSync(join(dir, 'curl'), STUB_CURL);
    chmodSync(join(dir, 'curl'), 0o755);
    writeFileSync(join(dir, 'polls.txt'), `${polls.join('\n')}\n`);
    const result = spawnSync(SCRIPT, args, {
      encoding: 'utf8',
      timeout: 20_000,
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, STUB_DIR: dir, PATCH_CODE: String(patchCode), DEPLOY_CODE: String(deployCode), DEPLOY_BODY: deployBody, COOLIFY_TOKEN: 'tok-secret', COOLIFY_POLL_SECONDS: '0' },
    });
    return { status: result.status, out: result.stdout + result.stderr, calls: read('calls.log').split('\n').filter(Boolean).map((line) => line.trimEnd()), headers: read('headers.log'), argv: read('argv.log') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('pins the commit, deploys and waits until the deployment finishes', () => {
  const { status, calls, out } = runDeploy({ polls: [deployment('queued'), deployment('in_progress'), deployment('finished')] });
  assert.equal(status, 0, out);
  assert.deepEqual(calls, [
    'GET /applications/app-uuid',
    PIN,
    'POST /deploy {"uuid":"app-uuid","force":false}',
    ...Array(3).fill('GET /deployments/dep123'),
  ]);
});

for (const ending of ['failed', 'cancelled-by-user']) {
  test(`restores the previous commit and fails when the deployment ends as ${ending}`, () => {
    const { status, calls } = runDeploy({ polls: [deployment('in_progress'), deployment(ending)] });
    assert.equal(status, 1);
    assert.equal(calls.at(-1), RESTORE);
  });
}

test('keeps the Coolify build log out of the public Actions log', () => {
  const logs = JSON.stringify([{ output: 'SESSION_SECRET=hunter2', hidden: false }]);
  const { out } = runDeploy({ polls: [deployment('failed', { logs })] });
  assert.doesNotMatch(out, /hunter2/);
  assert.match(out, /dep123/);
});

test('restores the previous commit when the deploy request is refused', () => {
  const { status, calls } = runDeploy({ deployCode: 500 });
  assert.equal(status, 1);
  assert.equal(calls.at(-1), RESTORE);
});

test('restores the previous commit when Coolify starts no deployment', () => {
  const { status, calls } = runDeploy({ deployBody: '{"deployments":[{"message":"nothing queued"}]}' });
  assert.equal(status, 1);
  assert.equal(calls.at(-1), RESTORE);
});

test('survives a failed status poll', () => {
  const { status, out } = runDeploy({ polls: ['HTTP500', 'HTTP500', deployment('finished')] });
  assert.equal(status, 0, out);
});

test('gives up after repeated failed polls and leaves the pin, as the outcome is unknown', () => {
  const { status, calls } = runDeploy({ polls: ['HTTP500'] });
  assert.equal(status, 1);
  assert.equal(calls.filter((call) => call.startsWith('PATCH')).length, 1);
});

test('fails when Coolify deployed a different commit', () => {
  const { status, out } = runDeploy({ polls: [deployment('finished', { commit: OLD })] });
  assert.equal(status, 1);
  assert.match(out, new RegExp(OLD));
});

test('stops before deploying when pinning is refused', () => {
  const { status, calls, out } = runDeploy({ patchCode: 403 });
  assert.equal(status, 1);
  assert.equal(calls.length, 2);
  assert.match(out, /403/);
});

test('sends the token through a header file, never argv or output', () => {
  const { headers, argv, out } = runDeploy();
  assert.match(headers, /Authorization: Bearer tok-secret/);
  assert.doesNotMatch(argv + out, /tok-secret/);
});

for (const args of [['app-uuid'], ['app-uuid', 'abc1234'], ['app-uuid', 'HEAD']]) {
  test(`rejects arguments without a full commit sha: ${args.join(' ')}`, () => {
    const { status, calls } = runDeploy({ args });
    assert.equal(status, 2);
    assert.deepEqual(calls, []);
  });
}
