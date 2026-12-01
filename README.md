# Warehouse Discord Bot

Bot Discord pour un serveur perso. Il poste automatiquement chaque nouvelle soirée du [Warehouse Nantes](https://www.warehouse-nantes.fr/event) dans un channel et prévient quand le scraping casse.

Spec : [`docs/specs/2026-12-01-bot-discord-warehouse-design.md`](docs/specs/2026-12-01-bot-discord-warehouse-design.md)

## Fonctionnement

- Toutes les 6 h (et une fois au démarrage), le bot lit `/event`, repère les slugs inconnus, lit leur page (JSON-LD `Event` + quelques éléments HTML) et poste un embed par event, dans l'ordre chronologique.
- **Premier lancement** : les events déjà en ligne sont enregistrés sans être postés. Pour les poster quand même : `POST_EXISTING_ON_FIRST_RUN=true` ou `node dist/index.js --post-existing`.
- Les events passés et les types listés dans `EXCLUDED_TYPES` sont enregistrés sans post.
- Le seed est terminé quand une passe complète a abouti : un redémarrage en plein seed le reprend en silence.
- Une page event qui reste illisible 3 cycles de suite est abandonnée, avec un message dans le channel d'alerte.
- Après **2 cycles en échec consécutifs** (site injoignable, 0 event, parsing cassé, aucun post Discord accepté), une alerte part dans `ALERT_CHANNEL_ID`. Un message « ✅ scraping OK » suit au retour à la normale.

## Likes

Chaque post de #warehouse a un bouton **❤️ N**. Un clic like l'event, un second clic retire le like. Les pseudos de ceux qui ont liké s'affichent au-dessus de la carte.

Le salon **#warehouse-likés** reprend la même carte pour chaque event liké par au moins une personne, triée par date (la plus proche en haut). Le bouton y fonctionne aussi. Une carte disparaît quand plus personne ne like l'event, ou une fois l'event passé (le bouton de #warehouse est alors désactivé).

## Setup Discord (une fois)

1. <https://discord.com/developers/applications> → **New Application** → onglet **Bot** → récupérer le token.
2. Aucun privileged intent à activer.
3. **OAuth2 → URL Generator** : scope `bot`, permissions `View Channel`, `Send Messages`, `Embed Links`, `Read Message History`.
4. Créer le salon **#warehouse-likés**. Dans #warehouse et #warehouse-likés, le bot a besoin de `View Channel`, `Send Messages`, `Embed Links` et `Read Message History` (pour copier la carte d'origine). Lien d'invitation avec ces permissions : `https://discord.com/oauth2/authorize?client_id=<ID_APPLICATION>&scope=bot&permissions=84992`.
5. Inviter le bot avec l'URL générée, puis copier les IDs de channel (mode développeur Discord → clic droit → *Copier l'identifiant*).

## Configuration

Copier `.env.example` en `.env` et le remplir.

| Variable | Obligatoire | Défaut | Rôle |
|---|---|---|---|
| `DISCORD_TOKEN` | oui | — | Token du bot |
| `EVENTS_CHANNEL_ID` | oui | — | Channel où poster les events |
| `LIKED_CHANNEL_ID` | oui | — | Salon #warehouse-likés |
| `ALERT_CHANNEL_ID` | non | = `EVENTS_CHANNEL_ID` | Channel des alertes |
| `CHECK_CRON` | non | `0 */6 * * *` | Fréquence |
| `EXCLUDED_TYPES` | non | *(vide)* | Types à ne pas poster, séparés par des virgules (ex. `Boum,Atelier Actives`) |
| `POST_EXISTING_ON_FIRST_RUN` | non | `false` | Poster les events existants au premier lancement |
| `DB_PATH` | non | `./data/bot.db` | Fichier SQLite |
| `TZ` | non | `Europe/Paris` | Timezone du process et du cron |
| `LOG_LEVEL` | non | `info` | Niveau de log pino |

## Développement

```bash
pnpm install
pnpm test          # tests (fixtures HTML, aucun appel réseau)
pnpm typecheck
pnpm dev           # lance le bot avec rechargement, lit .env
pnpm check:live    # lit le vrai site et parse 3 events, sans rien poster
pnpm fixtures:save <slug> [...]   # rafraîchit tests/fixtures/ depuis le site
```

Si le site change de structure, lancer `pnpm check:live`, rafraîchir les fixtures avec `pnpm fixtures:save`, puis ajuster `src/source/parse-*.ts` jusqu'à ce que les tests repassent.

## Déploiement (Docker)

```bash
cp .env.example .env   # puis remplir
docker compose up -d --build
docker compose logs -f
```

La base SQLite est dans le volume Docker nommé `bot-data` : elle survit aux redéploiements (`docker compose down -v` la supprime, et le prochain lancement refait un seed silencieux). Le conteneur redémarre tout seul (`restart: unless-stopped`) et s'arrête proprement sur SIGTERM.

Inspecter la base :

```bash
docker compose cp bot:/app/data/bot.db ./bot.db && sqlite3 ./bot.db "select slug, posted_at from events order by first_seen_at desc limit 10"
```
