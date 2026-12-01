# Likes sur les events — Design

> Date : 2026-12-01 · S'appuie sur la v1 (`docs/specs/2026-12-01-bot-discord-warehouse-design.md`, branche `feat/v1`, PR #1).
> Ce qui vient de l'utilisateur est écrit tel quel. Ce qui relève d'un choix de Claude est marqué **[choix Claude]**.

## 1. Intention

Le bot poste aujourd'hui chaque event du Warehouse dans `#warehouse`. Plusieurs personnes partagent le serveur. Elles veulent pouvoir **liker** les events qui les intéressent, puis **retrouver tous les events likés dans un autre salon**, avec pour chaque event le nombre de likes et **qui** a liké.

C'est la piste « bouton j'y vais » du §17 de la spec v1, sous la forme précisée par l'utilisateur.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Un bouton **❤️ N** sous chaque post d'event : un clic like, un nouveau clic retire le like. Chaque personne a ses propres likes.
- Le nombre de likes et les **noms** de ceux qui ont liké sont visibles par tout le monde, sur le post.
- Un deuxième salon, **`#warehouse-likés`**, contient tous les events likés par au moins une personne.
- Dans ce salon, chaque event a **exactement la même carte** que dans `#warehouse` : même embed, même bouton, mêmes noms.
- Le bouton fonctionne des deux côtés : liker depuis l'un ou l'autre salon met à jour les deux cartes.
- Les cartes de `#warehouse-likés` sont **rangées par date d'event**, la plus proche en haut.
- Une carte **disparaît** de `#warehouse-likés` quand l'event n'a plus aucun like, ou quand l'event est **passé**.
- Les posts déjà publiés dans `#warehouse` (les 47 actuels) reçoivent aussi le bouton.

**Non-objectifs**
- Une vue « mes likes » personnelle. L'utilisateur a été clair : « pas besoin de voir ses propres likes, il faut voir tous les likes ».
- Un salon « events du mois en cours » : idée évoquée puis remplacée par les likes.
- Slash commands, rappels la veille, rôles par genre.
- Modifier `#warehouse` au-delà de l'ajout du bouton et de la ligne des noms. Il reste le fil complet, events passés compris.

**Anti-objectifs**
- Perdre des likes, par exemple au redémarrage du conteneur ou quand un post est reposté.
- Créer des doublons ou des cartes orphelines dans `#warehouse-likés`, comme une carte encore là alors que plus personne ne like l'event.
- Rendre le bouton lent ou en échec : un clic doit toujours recevoir une réponse de Discord, sinon l'utilisateur voit « Échec de l'interaction ».

## 3. Ce qui a été décidé

### Le post (identique dans les deux salons)
- Le message contient, de haut en bas :
  1. une ligne de texte **`❤️ Pseudo1, Pseudo2, …`** **au-dessus de l'embed**, dans le contenu texte du message. Elle utilise les **pseudos du serveur** (display name) **[choix Claude]**, écrits en texte simple et non en mentions, pour ne notifier personne **[choix Claude]**. Cette ligne est absente s'il n'y a aucun like ;
  2. l'**embed v1 actuel, inchangé** ;
  3. un **bouton** `❤️ N`, où N est le nombre de likes. À 0, le bouton affiche `❤️ 0` **[choix Claude]**.
- Placement validé par l'utilisateur (option A). Discord affiche toujours les boutons en bas d'un message : on ne peut pas mettre de texte sous un bouton. Les noms vont donc au-dessus de la carte.
- Conséquence : un clic ne modifie que le **texte** et le **bouton** du message, jamais l'embed. L'embed n'est (re)construit qu'au moment de poster une carte dans `#warehouse-likés`.

### Comportement du bouton
- Un clic d'une personne qui n'a pas encore liké ajoute son like ; un clic d'une personne qui a déjà liké le retire.
- Après chaque clic, **les deux cartes** de l'event sont mises à jour : celle de `#warehouse` et celle de `#warehouse-likés` si elle existe. Le compteur et les noms changent.
- Premier like d'un event → sa carte apparaît dans `#warehouse-likés`. Dernier like retiré → sa carte est supprimée.

### Ordre dans `#warehouse-likés`
- Les cartes sont triées par date de début, la plus proche en haut. Lire le salon de haut en bas suit donc le calendrier.
- Discord ne permet pas d'insérer un message entre deux autres. Quand un event doit se placer avant des cartes existantes, le bot **supprime puis reposte** les cartes qui doivent venir après, dans l'ordre. **[choix Claude, montré à l'utilisateur et accepté]** Conséquence connue : les messages « sautent » visuellement à ce moment-là.

### Events passés
- Dans `#warehouse-likés`, la carte d'un event est supprimée une fois l'event passé, avec la même règle qu'en v1 : `endsAt ?? startsAt` antérieur à maintenant.
- Le nettoyage se fait **à chaque cycle** **[choix Claude]**, ce qui donne au pire 6 h de retard en prod. Les likes restent en base.
- Dans `#warehouse`, les posts passés restent. Leur bouton est **désactivé** une fois l'event passé, pour qu'on ne like plus un event terminé **[choix Claude]**.

### Données
- Pour poster la carte d'un event dans `#warehouse-likés`, il faut son embed complet : soit on le copie depuis le message `#warehouse`, soit on le reconstruit à partir de champs stockés en base. C'est au constructeur de choisir, mais le résultat doit être identique à la carte de `#warehouse`.
- La base doit connaître `ends_at` pour appliquer la règle « passé ». La v1 ne le stocke pas : on ajoute la colonne, avec repli sur `starts_at` pour les lignes existantes **[choix Claude]**.
- Les likes sont stockés en base SQLite (nouvelle migration) : qui a liké quoi, et quand.
- Les events doivent mémoriser l'id du message dans `#warehouse` (déjà fait en v1 : `discord_message_id`) **et** l'id de leur carte dans `#warehouse-likés` quand elle existe.
- Les events seedés n'ont pas de `discord_message_id` : il n'y a rien à liker pour eux, ce qui est normal.

### Configuration
- Nouvelle variable obligatoire **`LIKED_CHANNEL_ID`**, l'ID de `#warehouse-likés` **[choix Claude : obligatoire, la feature n'a pas de sens sans elle]**.
- Permissions du bot dans `#warehouse-likés` : `View Channel`, `Send Messages`, `Embed Links`, `Read Message History`, ce dernier pour retrouver et supprimer ses propres cartes. Il n'a pas besoin de `Manage Messages`, puisqu'il ne supprime que ses propres messages.

### Les 47 posts existants
- Au démarrage de la version avec likes, le bot **modifie** chaque post déjà publié dans `#warehouse` (ceux qui ont un `discord_message_id`) pour y ajouter le bouton `❤️ 0`. Cette opération ne se fait qu'une fois **[choix Claude]**.

## 4. Contraintes

- La règle v1 reste valable : `source/` et `store/` ne connaissent pas Discord.
- Intents : `Guilds` suffit pour recevoir les clics sur les boutons. Aucun privileged intent n'est nécessaire.
- Un clic doit être acquitté auprès de Discord en moins de 3 s. Le travail plus long (réordonner `#warehouse-likés`) se fait après l'acquittement.
- Des clics peuvent arriver pendant un cycle de scraping ou pendant un réordonnancement. Les mises à jour de `#warehouse-likés` ne doivent pas s'entremêler : on les traite une par une.
- Au redémarrage, la base fait foi. Le contenu de `#warehouse-likés` doit pouvoir être reconstruit depuis la base, par exemple si quelqu'un supprime une carte à la main.
- Tests : la logique de likes et de rangement de `#warehouse-likés` est testable sans Discord, avec des fakes, comme `check-cycle` en v1.

## 5. Laissé au constructeur

- Le schéma exact des tables et la migration.
- Le format du `custom_id` du bouton. Il doit permettre de retrouver l'event après un redémarrage, par exemple `like:<slug>` (attention à la limite de 100 caractères de Discord).
- La façon de réconcilier `#warehouse-likés` avec la base : réordonnancement minimal, ou reconstruction des cartes à partir de la première carte mal placée.
- Le module où vit la logique : dans `discord/`, ou bien la partie pure (calcul de l'ordre voulu à partir de la base) à part et testée.
- La gestion des pseudos : les stocker au moment du like ou les relire à l'affichage. Si quelqu'un quitte le serveur, son like reste compté, avec son dernier pseudo connu.

## 6. Critères d'acceptation

- [ ] Chaque post de `#warehouse`, y compris les 47 existants, a un bouton `❤️ N`.
- [ ] Je like un event → le bouton passe à `❤️ 1`, mon pseudo apparaît, et la carte complète apparaît dans `#warehouse-likés` à sa place chronologique.
- [ ] Une 2ᵉ personne like le même event depuis `#warehouse-likés` → `❤️ 2` et les deux pseudos s'affichent **sur les deux cartes**.
- [ ] Je retire mon like → le compteur baisse partout. Au dernier like retiré, la carte quitte `#warehouse-likés`.
- [ ] Je like un event plus proche que ceux déjà dans `#warehouse-likés` → il apparaît au-dessus d'eux.
- [ ] Après un redémarrage du conteneur, les likes, compteurs et noms sont intacts et les boutons fonctionnent toujours.
- [ ] Une fois l'event passé, sa carte disparaît de `#warehouse-likés` au cycle suivant, et son bouton dans `#warehouse` est désactivé.
- [ ] Aucun clic ne produit « Échec de l'interaction ».
