# Bot Discord Warehouse — Design v1

> Spec de départ pour développer le bot. À placer dans `docs/specs/` du repo.
> Date : 2026-12-01

## 1. Contexte et intention

Le Warehouse est une boîte de nuit / salle de concert à Nantes (21 quai des Antilles). Il publie sa programmation sur son site officiel, sans flux RSS.

Objectif : un **bot Discord pour un serveur perso** qui poste automatiquement chaque nouvelle soirée du Warehouse dans un channel.

Aujourd'hui, un setup rss.app + MonitoRSS fait déjà le travail. Il le fait mal sur deux points : le format des posts n'est pas maîtrisé, et quand le scraping casse, plus rien n'arrive sans aucune alerte. Ce projet le remplace. C'est aussi un projet perso qu'on veut pouvoir faire évoluer plus tard vers des **interactions sur les events**. Celles-ci ne sont pas encore définies ; on peut imaginer des slash commands, des réactions « j'y vais » ou des rappels.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs v1**
- Détecter les nouveaux events publiés sur le site du Warehouse et poster un embed propre par event dans un channel.
- Tourner seul, en continu, sur un serveur perso (Docker).
- Alerter quand le scraping casse, au lieu d'échouer en silence.
- Structurer le code pour que les interactions futures se branchent sans refonte.

**Non-objectifs v1** (explicitement hors scope)
- Slash commands, boutons, réactions, rappels.
- Mettre à jour un post quand un event change (prix, sold out) ; gérer les events annulés ou supprimés.
- Autres salles que le Warehouse.
- Multi-serveur ou config par guild : **un seul serveur**, config en dur via `.env`.

**Anti-objectifs**
- Spammer le channel, par exemple en postant les ~50 events existants au premier lancement ou des doublons.
- Marteler le site du Warehouse.
- Sur-architecturer : pas de couches Clean Architecture / DDD à cette échelle (YAGNI).

## 3. Approches envisagées

| Approche | Pour | Contre |
|---|---|---|
| A. Script cron + webhook Discord | Le minimum, aucun process permanent | Il faudra créer un bot à côté quand l'interaction arrivera |
| **B. Bot discord.js (gateway) avec scheduler interne** ✅ | Les interactions futures se branchent directement ; hébergement déjà dispo | Un peu plus de setup (app Discord, token, process permanent) ; la connexion gateway ne sert pas en v1 |
| C. Bot HTTP-only (endpoint d'interactions + API REST) | Léger, aucune connexion permanente | Endpoint HTTPS public requis ; ne voit ni les réactions ni les messages, ce qui ferme des portes |

**Retenue : B.** Le projet vise l'interaction à terme, le surcoût par rapport à A est faible et l'hébergement existe.

## 4. Source de données (recon du 2026-12-01)

À re-vérifier sur le HTML brut au début du dev : ces constats viennent d'un rendu de page, pas du source HTML.

**Liste** : `https://www.warehouse-nantes.fr/event`
- Tous les events à venir sur une seule page (47 le 2026-12-01). Pas de pagination visible : **vérifier** qu'il n'y a pas de chargement dynamique ou de « voir plus » en JS.
- Chaque event pointe vers `/event/<slug>`.
- Le slug est **l'identifiant unique**. Attention, certains portent un suffixe (`gow-fast-1`, `...-a-nantes-2`) parce que le site réutilise les noms d'events récurrents. On s'en fiche, le slug complet reste unique.
- La liste affiche la date **sans l'année** et rarement la salle : prendre ces infos sur la page de l'event.
- Le site propose des filtres : **Type** (Soirée, Concert, Showcase, TDL, Boum, Atelier Actives, Autre), **Genre**, **Concept** (Club de Jour, Fuego, Versus, XPLICIT, Room 2, Solea…). Regarder si ces filtres passent par des query params exploitables.

**Page event** : `https://www.warehouse-nantes.fr/event/<slug>`
- Exemple observé (`trip-to-core-variatek-event`) :
  - Titre : `Trip To Core - Variatek event`
  - Date/heure : `jeudi 3 décembre 2026, de 23:59 à 05:30` (la fin tombe le lendemain)
  - Salle : `Room 2`
  - Type : `Soirée`
  - Genres : Acid, Frenchcore, Gabber, Mental, Uptempo
  - Plusieurs tarifs (5,99 € → 23,99 €, plus une ligne « Réservation : 0,00 € » à ignorer pour le prix mini)
  - Billetterie : ancre interne `#ticketing` sur la même page, donc l'URL de l'event fait office de lien billetterie.
- Meta Open Graph présentes : `og:title`, `og:description`, `og:image` (visuel en `.webp`).
- Pas de JSON-LD `Event` vu dans le rendu. **Vérifier dans le HTML brut** : s'il y en a, le parser en priorité, c'est bien plus stable que des sélecteurs CSS.
- Timezone des dates : `Europe/Paris`.

**Politesse**
- User-Agent identifiable, par exemple `WarehouseDiscordBot/1.0 (+contact)`.
- 1 fetch de la liste par cycle, puis seulement les pages des **nouveaux** slugs, avec ~1–2 s de pause entre deux fetchs.
- Fréquence par défaut : toutes les 6 h.

## 5. Fonctionnement

### Cycle de vérification (cron, par défaut `0 */6 * * *`)

1. Fetch de `/event` → liste de slugs.
2. **Garde-fou** : si le fetch échoue ou renvoie **0 slug**, le cycle est en échec. On ne touche pas à la base et on incrémente le compteur d'échecs (voir §7).
3. On calcule les nouveaux slugs (absents de la base).
4. Pour chaque nouveau slug : fetch de la page, parsing en `WarehouseEvent`, puis :
   - si le parsing échoue → log, on **ne marque pas** le slug, il sera retenté au prochain cycle ;
   - si l'event est passé ou exclu par la config (`EXCLUDED_TYPES`) → on l'enregistre comme vu, sans post ;
   - sinon on poste l'embed, puis on enregistre le slug **avec l'id du message Discord**. L'enregistrement se fait **après** un post réussi : si Discord échoue, l'event sera retenté.
5. On poste dans l'ordre chronologique des events.

### Premier lancement (base vide)

On **seed** : tous les events présents sont enregistrés comme vus, sans post (`posted_at = NULL`, `seeded = 1`). Un flag `--post-existing` (ou la variable `POST_EXISTING_ON_FIRST_RUN=true`) permet de les poster quand même.

### Au démarrage

Le bot se connecte, puis lance **un cycle immédiatement**, puis suit le cron.

## 6. Modèle

```ts
type WarehouseEvent = {
  slug: string;              // identifiant unique
  url: string;               // https://www.warehouse-nantes.fr/event/<slug>
  title: string;
  startsAt: Date;            // Europe/Paris
  endsAt: Date | null;       // peut tomber le lendemain
  room: string | null;       // "Room 1", "Room 2", "TDL"...
  type: string | null;       // "Soirée", "Concert", ...
  genres: string[];
  minPrice: number | null;   // en €, hors lignes à 0 €
  description: string | null;// og:description
  imageUrl: string | null;   // og:image
};
```

**SQLite** (`better-sqlite3`). Un JSON suffirait pour la v1, mais les interactions futures auront besoin d'une vraie base.

```sql
CREATE TABLE events (
  slug               TEXT PRIMARY KEY,
  title              TEXT NOT NULL,
  starts_at          TEXT NOT NULL,   -- ISO 8601
  type               TEXT,
  url                TEXT NOT NULL,
  discord_message_id TEXT,            -- NULL si seedé / exclu / passé
  seeded             INTEGER NOT NULL DEFAULT 0,
  first_seen_at      TEXT NOT NULL,
  posted_at          TEXT
);
```

## 7. Alerte en cas de panne

- Compteur d'échecs consécutifs, gardé en mémoire (il repart à 0 au redémarrage, c'est acceptable).
- À **2 échecs consécutifs** : un message dans `ALERT_CHANNEL_ID`, avec la cause (HTTP, 0 event, exception de parsing) et l'heure.
- Pas de nouvelle alerte tant que ça ne repasse pas au vert. Au retour à la normale : un message « ✅ scraping OK ».
- Un event isolé qui ne se parse pas → log `warn` seulement. Si **tous** les nouveaux events d'un cycle échouent au parsing, le cycle compte comme un échec.

## 8. Format du post

Embed discord.js :
- **title** : titre de l'event, cliquable vers `url`
- **description** : `og:description` (tronquée si besoin)
- **fields** (inline) :
  - 📅 Date : `<t:UNIX:F>` + `<t:UNIX:R>` (timestamps natifs Discord, affichés à l'heure locale de chacun)
  - 📍 Salle
  - 🏷️ Type
  - 🎶 Genres (joints par ` · `)
  - 🎟️ À partir de `X,XX €`
- **image** : `og:image`
- **footer** : `Warehouse Nantes`
- **color** : fixe, au choix

Si un champ manque, on omet le field ; on n'affiche jamais « null ».

## 9. Architecture

Trois modules à plat, plus l'entrée. La seule règle : `source` et `store` ne connaissent pas Discord, pour pouvoir brancher plus tard les commandes et interactions sur les mêmes briques.

```
src/
  index.ts          # bootstrap : config, client Discord, cron, cycle au démarrage
  config.ts         # lecture + validation du .env (zod)
  source/
    fetch.ts        # HTTP (UA, pause entre requêtes)
    parse-list.ts   # HTML liste → slugs
    parse-event.ts  # HTML event → WarehouseEvent
  store/
    db.ts           # SQLite, migrations simples
    events-repo.ts  # isKnown, markSeen, markPosted, isEmpty
  discord/
    client.ts       # création du client (intent Guilds)
    publish.ts      # WarehouseEvent → embed → channel
    alert.ts        # messages d'alerte
  check-cycle.ts    # orchestration d'un cycle (§5)
tests/
  fixtures/         # HTML réels sauvegardés (liste + quelques pages event)
```

## 10. Stack

- Node.js LTS, TypeScript, **pnpm**
- `discord.js` v14, intents : `Guilds` uniquement
- `cheerio` (parsing HTML)
- `node-cron`
- `better-sqlite3`
- `zod` (config)
- `vitest` (tests)
- Logs : `pino`, ou `console` structuré si c'est plus simple

## 11. Config (`.env`)

| Variable | Obligatoire | Défaut | Rôle |
|---|---|---|---|
| `DISCORD_TOKEN` | oui | — | Token du bot |
| `EVENTS_CHANNEL_ID` | oui | — | Channel où poster les events |
| `ALERT_CHANNEL_ID` | non | = `EVENTS_CHANNEL_ID` | Channel des alertes |
| `CHECK_CRON` | non | `0 */6 * * *` | Fréquence |
| `EXCLUDED_TYPES` | non | *(vide)* | Types à ne pas poster, séparés par des virgules (ex. `Boum,Atelier Actives`) |
| `POST_EXISTING_ON_FIRST_RUN` | non | `false` | Voir §5 |
| `DB_PATH` | non | `./data/bot.db` | Fichier SQLite |
| `TZ` | non | `Europe/Paris` | Timezone du process |

**Point encore ouvert** : par défaut tous les types sont postés. On ne sait pas encore s'il faut exclure Boum (13–17 ans), Atelier Actives, etc. dès le départ : c'est réglable via `EXCLUDED_TYPES`, sans toucher au code.

## 12. Setup Discord (une fois)

1. https://discord.com/developers/applications → New Application → onglet Bot → récupérer le token.
2. Aucun privileged intent à activer.
3. OAuth2 → URL Generator : scope `bot` ; permissions `View Channel`, `Send Messages`, `Embed Links`.
4. Inviter le bot sur le serveur, puis récupérer les IDs de channel (mode développeur Discord → clic droit → Copier l'identifiant).

## 13. Déploiement

- `Dockerfile` multi-stage (build TS → runtime Node slim). `better-sqlite3` est natif : builder dans la même image de base que le runtime.
- `docker-compose.yml` : `restart: unless-stopped`, `env_file: .env`, volume pour `./data` (persistance SQLite).
- Arrêt propre sur SIGTERM : stopper le cron, fermer le client Discord et la DB.

## 14. Tests

- **Parsing** (le plus important) : tests sur des fixtures HTML réelles sauvegardées depuis le site. Cas à couvrir : liste → slugs ; event complet ; event sans salle ni genres ; fin d'event le lendemain ; prix avec ligne à 0 €.
- **Cycle** : avec une source et un publisher factices. Cas à couvrir : seed au premier lancement ; seuls les nouveaux slugs sont postés ; 0 event → échec sans écriture ; post Discord en échec → slug non marqué ; type exclu → vu mais pas posté ; alerte au 2ᵉ échec consécutif, puis message de retour à la normale.
- Pas de test contre le vrai site en CI. À la place, un script manuel `pnpm check:live` qui fetch et parse sans poster, pour vérifier les sélecteurs.

## 15. Critères d'acceptation v1

- [ ] Au premier lancement, rien n'est posté et tous les events actuels sont en base.
- [ ] Un event ajouté sur le site apparaît dans le channel au cycle suivant, avec un embed complet.
- [ ] Aucun doublon après un redémarrage du conteneur.
- [ ] Si le site est injoignable ou change de structure, une alerte arrive au 2ᵉ cycle en échec.
- [ ] Les types listés dans `EXCLUDED_TYPES` ne sont pas postés.
- [ ] Le bot tourne en Docker et la base survit aux redéploiements.

## 16. Laissé au choix du développeur

- Sélecteurs CSS exacts, ou JSON-LD s'il existe.
- Parsing des dates françaises (`jeudi 3 décembre 2026, de 23:59 à 05:30`) : à la main ou via une lib (date-fns + locale fr, Luxon…).
- Lint et format, structure exacte du repo, couleur de l'embed.

## 17. Pistes post-v1 (pour mémoire, ne pas implémenter)

- `/warehouse prochaines [type|genre]` : liste des prochaines dates.
- Réactions ou bouton « j'y vais » avec liste des participants, ce qui justifie `discord_message_id` en base.
- Rappel la veille pour les events où des gens ont dit « j'y vais ».
- Édition du post si sold out ou si l'event change.
- Rôles à ping par genre (techno, house…).
