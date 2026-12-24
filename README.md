# Gnosis local release staging

Use Docker Compose v2 and Node 22. Run these from gnosis/ on a new machine. Keep the generated files private. Do not regenerate keys on an existing installation.

```powershell
node fresh-env.cjs
node validate.cjs
docker compose -p gnosis5clean -f compose.yml up -d --wait postgres redis
node init.cjs --empty
docker compose -p gnosis5clean -f compose.yml up -d --build --wait
node init.cjs --check --empty
```

Open http://127.0.0.1:18085 only for normal use. For subsequent starts use the same full Compose up command and node init.cjs --check without --empty after registration. The empty flag asserts there is no activity. It never clears data.

## Disposable local testing

```powershell
node fresh-env.cjs --test
$t = @('compose','--env-file','.env.test','-p','gnosis5test','-f','compose.test.yml')
docker @t up -d --wait postgres redis
node init.cjs --test --empty
docker @t up -d --build --wait
npm ci --prefix frontend --ignore-scripts --no-audit --no-fund
Push-Location frontend
npx playwright install chromium
Pop-Location
node tests/assets.cjs
node tests/acceptance41-account.cjs account
node tests/acceptance41-learn2.cjs learn
node tests/acceptance41-social3.cjs social
.\tests\run.ps1
```

Use port 18086 for manual testing. The regression runner interrupts test services and checks that the clean project is still empty. Run it before onboarding. Stop with docker @t stop and docker compose -p gnosis5clean -f compose.yml stop. Keep the private environment files with the corresponding volumes.

Only bank-reviewed JSON is seeded. questions/ is a preserved reference. Do not run legacy importers. The infrastructure and Kira trees are offline references pending security, cost and compatibility review. Never apply them as supplied.

For a fresh isolated checkout validation only, set GNOSIS_PORT to 18087, use Compose project gnosis51verify and pass --checkout --empty to init.cjs. Use an independent .env. Never reuse the clean volumes.
