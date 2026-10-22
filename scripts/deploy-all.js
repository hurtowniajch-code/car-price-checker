/**
 * Deploy both boxes, in that order, because deploying only one is how the IVO queue stops.
 *
 * The main server runs the site; the ileoto worker runs the crawler and the IVO win pull.
 * The worker refuses to touch the consume-once IVO queue whenever its checkout is behind the
 * repo — a deliberate guard — so every backend deploy that skips it silently stops the daily
 * win pull until someone notices the e-mail. That happened three times in four days, which is
 * why this script exists: there is now one command, and it covers both.
 *
 *   node scripts/deploy-all.js            # both boxes
 *   node scripts/deploy-all.js --main     # main server only
 *   node scripts/deploy-all.js --worker   # worker only
 *   node scripts/deploy-all.js --no-frontend   # skip the slow Next.js build
 *
 * Assumes the branch is already pushed to origin/main.
 */

const { Client } = require('ssh2');
const { execFileSync } = require('child_process');

const MAIN = { host: '206.189.48.240', user: 'root', key: `${process.env.USERPROFILE || process.env.HOME}/.ssh/claude_deploy` };
// 2026-10-22: oba serwery tylko na klucz. Haslo roota zostalo wylaczone w sshd,
// bo port 22 lapal setki prob logowania na dobe.
const WORKER = { host: '209.38.221.144', user: 'root', key: `${process.env.USERPROFILE || process.env.HOME}/.ssh/claude_deploy` };

/** Files both boxes keep modified on purpose; a merge trips over them unless they are parked. */
const LOCAL_EDITS = [
  'backend/.env.production',
  'backend/before-login-submit.png',
  'backend/login-error.png',
  'backend/login-failed.png',
  'frontend/public/logo.png',
  'frontend/src/app/layout.tsx',
  'frontend/src/components/layout/Header.tsx',
].join(' ');

const args = process.argv.slice(2);
const only = args.includes('--main') ? 'main' : args.includes('--worker') ? 'worker' : 'both';
const withFrontend = !args.includes('--no-frontend');

function mainScript() {
  const frontend = withFrontend
    ? `cd ../frontend && NEXT_PUBLIC_API_URL=https://autazbelgii.com/api npm run build > /tmp/deploy-fe.log 2>&1 && echo "frontend: zbudowany" || { echo "frontend: BŁĄD, zobacz /tmp/deploy-fe.log"; tail -5 /tmp/deploy-fe.log; exit 1; }
pm2 restart samochody-frontend --update-env > /dev/null 2>&1`
    : 'echo "frontend: pominięty"';

  // The scraper's four DOM errors are expected; anything beyond them is worth seeing.
  return `set -e
cd /var/www/samochody
git stash push -q -m deploy-all -- ${LOCAL_EDITS} 2>/dev/null || true
git fetch -q origin && git merge --ff-only -q origin/main
git stash pop -q 2>/dev/null || true
echo "main: $(git log --oneline -1)"
cd backend
npx prisma generate > /dev/null 2>&1
echo "backend: $(npm run build 2>&1 | grep -cE 'error TS') błędów TS (4 = normalne)"
pm2 restart samochody-backend --update-env > /dev/null 2>&1
${frontend}
sleep 6
echo "strona: $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/) | api: $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5001/api/terms/version)"`;
}

function workerScript() {
  return `set -e
cd /opt/samochody-worker
git stash push -q -m deploy-all -- backend/before-login-submit.png backend/login-error.png backend/login-failed.png 2>/dev/null || true
git fetch -q origin && git merge --ff-only -q origin/main
git stash pop -q 2>/dev/null || true
echo "worker: $(git log --oneline -1)"
cd backend
npx prisma generate > /dev/null 2>&1
echo "worker build: $(NODE_OPTIONS=--max-old-space-size=3072 npm run build 2>&1 | grep -cE 'error TS') błędów TS (14 = znany dryf typów)"
pm2 restart samochody-worker --update-env > /dev/null 2>&1
sleep 8
grep -h SELFCHECK /root/.pm2/logs/samochody-worker-out.log | tail -1`;
}

function runOverSsh(target, script, label) {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    conn
      .on('ready', () => {
        conn.exec(script, (err, stream) => {
          if (err) return reject(err);
          stream.on('data', (d) => process.stdout.write(d));
          stream.stderr.on('data', (d) => process.stderr.write(d));
          stream.on('close', (code) => {
            conn.end();
            code === 0 ? resolve() : reject(new Error(`${label} zakończony kodem ${code}`));
          });
        });
      })
      .on('error', reject)
      .connect({
        host: target.host,
        port: 22,
        username: target.user,
        ...(target.pass ? { password: target.pass } : { privateKey: require('fs').readFileSync(target.key) }),
        readyTimeout: 20000,
      });
  });
}

(async () => {
  // Refuse to deploy what has not been pushed: the boxes pull from origin, not from here.
  // Checked against the repo being deployed — not the one this script happens to live in,
  // which is a different repo and whose state says nothing about the site.
  const SAMOCHODY_REPO = process.env.SAMOCHODY_REPO || 'C:/Users/rno/Desktop/samochody.be/test two';
  try {
    const unpushed = execFileSync('git', ['log', '--oneline', 'origin/main..HEAD'], {
      cwd: SAMOCHODY_REPO,
      encoding: 'utf8',
    }).trim();
    if (unpushed) {
      console.error(
        `Niewypchnięte commity w ${SAMOCHODY_REPO} — najpierw git push origin HEAD:main\n${unpushed}`
      );
      process.exit(1);
    }
  } catch (e) {
    console.warn(`(nie sprawdzono niewypchniętych commitów: ${e.message.split('\n')[0]})`);
  }

  if (only !== 'worker') {
    console.log('=== serwer główny ===');
    await runOverSsh(MAIN, mainScript(), 'main');
  }
  if (only !== 'main') {
    console.log('\n=== worker ileoto ===');
    await runOverSsh(WORKER, workerScript(), 'worker');
  }
  console.log('\ngotowe');
})().catch((e) => {
  console.error('\nDEPLOY NIEUDANY:', e.message);
  process.exit(1);
});
