# Holdet – hur går det för oss?

Gemensam, statisk dashboard för Holdets handbollsmästerskap. Inga API-anrop till Holdet görs från webbläsaren.

## Mästerskap

- **EM Damer 2026**: fryst slutdata från [originaldashboarden](https://martinhaggren.github.io/holdet-em2026-dam/), inklusive samtliga åtta omgångar och 64 verifierade matcher. Originalrepot används aldrig för skrivning.
- **VM Herrar 2027**: förberett, men inte aktiverat. Spel-ID, schema-ID, Holdet-länk, antal omgångar/matcher samt lag-ID och lagnamn behöver verifieras när uppgifterna finns. Inga påhittade ID:n används.

Välj mästerskap i dashboardens meny. Direktlänkar använder `?cup=em2026-dam` eller `?cup=vm2027-herr`. Ett aktivt mästerskap är förvalt, annars det senaste avslutade.

## Utveckling

Node.js 22 eller nyare.

```sh
npm ci
npm test
npm run serve
```

Öppna http://127.0.0.1:8080. Dashboarden är statisk; jsdom används enbart i tester.

## Lägga till ett mästerskap

1. Lägg till en post i `public/cups.mjs` med unik slug, titel och `status: 'upcoming'`.
2. När Holdet öppnar spelet: verifiera spelets och schemats ID, länken till spelet och det fullständiga antalet matcher/fantasyomgångar. Kontrollera att API:t har samma schema, matchsummering, spelarvärden och kaptenbonus som EM 2026. **Spel-ID och schema-ID är separata fält.**
3. Registrera alla fantasy-lags egna ID, visningsnamn och lagnamn. Sätt status till `active` först när konfigurationen är komplett.
4. Kör `node scripts/fetch-holdet.mjs --cup <slug>` eller starta workflow manuellt. Kontrollerad statistik sparas i `public/cups/<slug>/history.json`. Matchfönster för ett eventuellt framtida externt schema genereras från matchschemat i `match-windows.json`.
5. Arkivera efter sista verifierade omgången genom att ändra status till `archived`. Då slutar både uppdateringen och dashboardens periodiska läsning av den statiska datafilen; historiken ligger kvar versionshanterad.

Avslutningssektionen visas bara när samtliga förväntade matcher har både resultat och verifierade värden, och alla konfigurerade lag har historik för alla omgångar. Därmed kan ett tillfälligt komplett delresultat inte visas som slutresultat.

## Publicering och data

GitHub Pages: välj **Settings → Pages → Source: GitHub Actions**. Workflow `Update and publish Holdet dashboard` publicerar hela `public/` vid push till main utan kontakt med Holdet.

Manuell `workflow_dispatch` hämtar bara aktiva mästerskap. Ange slug eller lämna fältet tomt för alla aktiva. Med inga aktiva mästerskap är körningen en ren publicering. Verifierade snapshots sparas med en separat commit från Actions, utan force-push; gamla arkivfiler påverkas inte. Snapshotvalidering förhindrar att tidigare laghistorik eller verifierade matcher försvinner.

Inget GitHub-schedule eller externt cron är aktiverat i det nya repot. Den tidigare dashboardens cron, watchdog, repo och data berörs inte.

Hämtaren använder samma verifieringsstrategi som originalet, jämför matchernas scoring-summary med spelarnas omgångsvärden. Ett nytt spels API måste verifieras när det öppnar. API-paginering har ännu inte behövts i dam-EM; om Holdet introducerar den stoppas hämtningen hellre än att publicera en ofullständig datamängd.
