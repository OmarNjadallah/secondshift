import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasSecret, isInteractive, isLongRunning, riskOf, tokenize } from '../src/shell.js';

test('tokenize keeps quotes, substitutions and redirects whole', () => {
  assert.deepEqual(tokenize('git commit -m "fix the \\"cart\\"" && npm test'),
    ['git', 'commit', '-m', '"fix the \\"cart\\""', '&&', 'npm', 'test']);
  assert.deepEqual(tokenize('echo $(date +%s | cut -c1-3) 2>&1|cat'),
    ['echo', '$(date +%s | cut -c1-3)', '2>&1', '|', 'cat']);
  assert.deepEqual(tokenize('make >out.txt 2>/dev/null'), ['make', '>', 'out.txt', '2>', '/dev/null']);
});

test('risk: destructive commands are caught however they are spelled', () => {
  for (const c of ['rm -rf dist', '/bin/rm x', '\\rm x', 'command rm x', 'git -C app push --force', 'git push origin +main',
    'git reset --hard HEAD~1', 'npm publish', 'sudo ls', 'kubectl delete pod x', 'terraform apply', 'ls && rm x',
    'find . -name x | xargs rm -f', 'FOO=1 rm x', 'psql -c "DROP TABLE users"', 'docker compose down', 'sh -c "rm -rf x"']) {
    assert.equal(riskOf(c), 'danger', c);
  }
});

test('risk: only commands known to be read-only count as reads', () => {
  for (const c of ['git status', 'git fetch --all', 'gh pr list', 'git log | head -5', 'grep -rn TODO src 2>/dev/null', 'kubectl get pods 2>&1']) {
    assert.equal(riskOf(c), 'reads', c);
  }
  for (const c of ['npm test', 'git pull', 'echo hi > file', 'cat a >> b', 'cat $(make thing)', 'git branch new', 'cat x | sh', 'sort -o a b', 'make 2> log']) {
    assert.equal(riskOf(c), 'changes', c);
  }
});

test('commands that need a person, or never end, are recognised', () => {
  for (const c of ['vim a.js', 'git commit', 'git add -p', 'ssh box', 'python3']) assert.ok(isInteractive(tokenize(c)), c);
  for (const c of ['git commit -m "x"', 'git commit -am "x"', 'python3 build.py']) assert.ok(!isInteractive(tokenize(c)), c);
  for (const c of ['npm run dev', 'tail -f x.log', 'docker compose up', 'jest --watch']) assert.ok(isLongRunning(tokenize(c)), c);
  for (const c of ['docker compose up -d', 'npm run build', 'tail -5 x']) assert.ok(!isLongRunning(tokenize(c)), c);
});

test('secrets are recognised', () => {
  for (const c of ['export API_KEY=abcd1234', 'curl -H "Authorization: Bearer abc"', 'curl -u me:pass https://x.co',
    'psql postgres://me:hunter2@db/x', 'mysql -u root -phunter2', 'gh auth login --token ghp_abcdefgh12345678', 'x --password hunter2']) {
    assert.ok(hasSecret(c), c);
  }
  for (const c of ['git push -u origin main', 'curl https://x.co/a:b', 'npm test']) assert.ok(!hasSecret(c), c);
});

test('passwords in the many ways programs take them are recognised', () => {
  for (const c of ['PGPASSWORD=abc psql', 'export DB_PASS=hunter2', 'export KEY=abcdef12345', 'curl -H "X-Api-Key: abc123" x.co',
    'docker login -u me -p hunter2', 'echo hunter2 | docker login --password-stdin', 'heroku config:set STRIPE_KEY=abc123',
    'aws configure set aws_secret_access_key XYZ123', 'redis-cli -a hunter2 ping', 'unzip -P hunter2 a.zip', 'curl --user me:pw x.co',
    'npm config set //registry.npmjs.org/:_authToken abc123', 'kubectl create secret generic x --from-literal=a=b',
    'gh secret set X --body abc', 'vault kv put secret/x a=b', 'echo pw | sudo -S ls', 'mysqldump -u root -phunter2 shop']) assert.ok(hasSecret(c), c);
  for (const c of ['docker login', 'ssh -p 2222 login.example.com', 'sort --key=2 a.txt', 'npm test tokenizer.test.js', 'PGPASSWORD=$PW psql',
    'unzip a.zip', 'zip -r a.zip src', 'NODE_ENV=test npm test', 'git commit -m "add login page"', 'kubectl get secrets', 'gh secret list',
    'docker run -p 80:80 login-page', 'echo done | tee log', 'curl --user-agent x https://a.co/b:c']) assert.ok(!hasSecret(c), c);
});
