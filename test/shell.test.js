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

test('passwords in fish, database, directory and package commands are recognised', () => {
  for (const c of ['set -x API_TOKEN abc123', 'set -gx DB_PASS hunter2', 'set -Ux OPENAI_API_KEY "abcdef"', 'mongosh -u me -p hunter2',
    'mongodump -u me -phunter2', 'twine upload -u me -p hunter2 dist/x.whl', 'sqlcmd -S db -U sa -P hunter2', 'ldapsearch -D cn=me -w hunter2',
    'smbclient //nas/share -U me%hunter2', 'http -a me:hunter2 x.co', 'https --auth me:hunter2 x.co', 'keytool -list -storepass hunter2',
    'echo "machine x.co login me password hunter2" >> ~/.netrc', 'ansible-vault encrypt_string hunter2',
    'security add-generic-password -a me -s x -w hunter2', 'fly secrets set A=b']) assert.ok(hasSecret(c), c);
  for (const c of ['set -x EDITOR vim', 'set -gx PATH ~/bin $PATH', 'set -x API_TOKEN $OTHER', 'set -x API_TOKEN (op read x)', 'set -e', 'set -euo pipefail',
    'mongosh -u me -p', 'mongosh mydb --port 27017', 'twine upload dist/x.whl', 'ldapsearch -x -W -b dc=x', 'smbclient //nas/share -U me',
    'http GET x.co/a:b', 'curl https://x.co -a b:c', 'keytool -list', 'security find-identity -v -p codesigning', 'fly secrets list',
    'git commit -m "set -up token docs"', 'set -x MONKEY banana']) assert.ok(!hasSecret(c), c);
});

test('risk: deleting and publishing is caught in the everyday tools too', () => {
  for (const c of ['vercel --prod', 'npx vercel --prod', 'netlify deploy --prod', 'fly deploy', 'firebase deploy --only hosting', 'npx wrangler deploy',
    'gcloud run deploy api', 'cdk deploy', 'sls remove', 'npm run deploy', 'yarn deploy', 'make deploy', 'pnpm run deploy:prod', 'npm run release',
    'gh release create v1', 'docker push me/app', 'docker buildx build --push .', 'poetry publish', 'uv publish', 'bun publish', 'npx changeset publish',
    'npm unpublish x', 'heroku releases:rollback', 'git push heroku main', 'eas submit', 'git push origin -d old', 'git tag -d v1', 'git branch -d x', 'gh api -X DELETE repos/a/b', 'curl -X DELETE x.co/1',
    'curl -XDELETE x.co/1', 'http DELETE x.co/1', 'rsync -a --delete a/ b/', 'gsutil rm gs://b/x', 'dropdb shop', 'redis-cli flushall', 'rails db:drop',
    'bundle exec rails db:reset', 'npx prisma migrate reset', 'php artisan migrate:fresh', 'supabase db reset', 'unlink x', 'doas rm x', 'crontab -r',
    'docker compose up -d --remove-orphans', 'docker rm x', 'npm publish --tag add x']) {
    assert.equal(riskOf(c), 'danger', c);
  }
});

test('risk: a deleting command is found behind other programs, in quotes and in loops', () => {
  for (const c of ['bash -c "rm x"', "sh -c 'git push -f'", 'ssh box "rm x"', 'ssh box rm x', 'find . | xargs rm', 'ls | xargs -n 1 rm', '(rm x)', '{ rm x; }',
    'for f in *; do rm $f; done', 'if true; then rm x; fi', '! rm x', 'echo $(rm x)', 'echo "`rm x`"', 'eval "npm publish"', 'timeout 5 rm x']) {
    assert.equal(riskOf(c), 'danger', c);
  }
});

test('risk: ordinary work does not ask first', () => {
  for (const c of ['npm test', 'npm run build', 'npm install deploy-tools', 'yarn add publish x', 'docker run --rm app npm test', 'npm run lint', 'git push -u origin dev', 'git push', 'git push origin feature/deploy', 'git push origin fix-d',
    'git commit -m "remove the rm step"', 'git commit -m "deploy: publish later"', 'git tag v1', 'git branch new', 'docker build -t shop .', 'docker compose up -d',
    'kubectl rollout restart deploy/shop', 'curl https://x.co', 'npx jest', 'npx prisma migrate dev', 'rsync -a a/ b/', 'cd deploy', 'vercel dev',
    'pip install rm', 'node scripts/build.js']) {
    assert.notEqual(riskOf(c), 'danger', c);
  }
  assert.equal(riskOf('git log | head -5'), 'reads');
});
