# SQUADRA — Pilotage & Staffing

SQUADRA est l'outil interne de pilotage des consultants Softeam. Il centralise le suivi des missions, des TJM et des indicateurs financiers — une donnée qui manquait jusqu'ici et qui était éparpillée sans vue unifiée.

**Trois niveaux d'accès prévus**, choisis au lancement (panneau "Qui êtes-vous ?", pas une vraie authentification — usage local, de confiance) :
- **Manager** — vue globale de toute l'équipe, statistiques consolidées, suivi du pipeline, seul à gérer les référentiels (consultants, commerciaux)
- **Commercial** — vue restreinte à son portefeuille client (`data/commerciaux.json`, champ `clients`) : Gantt, Vue liste et Statistiques ne reflètent que les opportunités/prestations des clients qui lui sont attribués. Basculé automatiquement en Vue clients à la connexion (la restriction par client n'a pas de sens en Vue consultants)
- **Consultant** — accès à son propre profil et ses prestations uniquement

Vocation : être déployé à terme à l'échelle de tout Softeam.

## Fonctionnalités

- **Accueil** (ex-Statistiques, page d'ouverture) — une phrase qui résume la situation (consultants en mission et en intercontrat, prochaines fins et leur relais, tendance du CA), « À faire » (demandes en retard, candidats à relancer, fins sans relais, données manquantes — chaque ligne ouvre l'endroit où agir), 4 indicateurs clés, puis toutes les statistiques — voir [decisions/accueil-statistiques/](decisions/accueil-statistiques/)
- **Timeline Gantt** — visualisation des missions sur une fenêtre de 36 mois (1 an dans le passé, 2 ans dans le futur), navigable dans le temps (boutons, flèches clavier, défilement horizontal)
- **Vue liste** et **Gantt** partagent une bascule **Consultants ⇆ Clients** : regrouper l'affichage par consultant ou par client
- **Pipeline Opportunité** — suivi du besoin client avant qu'il ne devienne une mission : une opportunité peut avoir plusieurs candidatures en parallèle (un consultant par candidature), chacune avec son journal de pushs de book/CV et de soutenances. Une candidature gagnée devient automatiquement une prestation (client, dates, nature et TJM estimé repris s'ils étaient renseignés). Les opportunités encore ouvertes, avec des dates prévisionnelles, apparaissent aussi dans le Gantt sous forme de barre "pipeline" distincte des missions confirmées, et dans le graphique "CA en négociation" de l'Accueil si un TJM estimé est renseigné.
- **"Suivre la demande"** — fenêtre de suivi, même gabarit pour une opportunité et pour une prestation : le besoin (ou la prestation) en lecture à gauche, une carte par candidat (ou par consultant) à droite avec ses actions rapides enregistrées immédiatement (envoi, soutenance, résultat, perdue/gagnée ; prolonger, pause, reprise, sortie anticipée), puis les indicateurs (mêmes cartes que l'Accueil), les graphiques CA/staffing pour une prestation, et un journal filtrable par personne. La saisie du besoin reste dans la modale Opportunité (« Modifier le besoin ») — voir [decisions/refonte-modale-opportunite/](decisions/refonte-modale-opportunite/). Les réglages partagés par toute l'entité (nature, limite d'UO, pauses, commercial attaché) se modifient via "Réglages de la prestation", propagés à tous les consultants staffés sur le même besoin — voir [decisions/vue-prestation-macro-micro/](decisions/vue-prestation-macro-micro/).
- Filtres combinables par **statut** (En cours/En attente/Gagnées/Perdues, vocabulaire commun aux prestations et aux opportunités) et par **type** (Prestations/Opportunités)
- **Statistiques** (sur l'Accueil) — CA (confirmé et en négociation), taux d'occupation, marge, suivi financier, et indicateurs SLA / KPI / XLA (référentiel : [INDICATEURS.md](INDICATEURS.md))
- Le statut d'une prestation (En cours/Terminée) n'est jamais saisi à la main : calculé automatiquement à partir des dates, pour ne jamais rester désynchronisé de la réalité
- Suivi des entrées et sorties de consultants, avec badge visuel ("Arrive le…" / "Sortie le…") dans la sidebar et le Gantt tant que la date n'est pas passée
- Gestion des prolongations et sorties anticipées (sur les prestations)
- Suivi des révisions de TJM et du coût complet
- Données persistées localement, dans des fichiers JSON séparés de l'outil

## Lancer le projet

Prérequis : [Node.js](https://nodejs.org) installé, aucune autre dépendance. Première installation sur un nouvel ordinateur ? Voir [INSTALLATION.md](INSTALLATION.md).

```bash
node server.js
```

Puis ouvrir [http://localhost:3000](http://localhost:3000) dans un navigateur.

## Structure

```
├── index.html           # Structure HTML
├── main.js              # Logique applicative
├── server.js            # Serveur local (sert l'app + lit/écrit data/)
├── package.json
├── data/                 # Données locales (ignoré par Git, voir ci-dessous)
│   ├── consultants.json
│   ├── prestations.json
│   ├── opportunites.json
│   ├── candidatures.json
│   └── commerciaux.json
└── styles/
    ├── main.css         # Référence de l'ordre des fichiers (non chargé — index.html a un <link> par fichier)
    ├── tokens.css       # Variables de design (couleurs, radius…)
    ├── layout.css       # Structure générale
    ├── utilities.css    # Toast, états vides, scrollbar
    ├── atoms/           # Boutons, formulaires, badges, avatar
    ├── molecules/       # Nav, cards, groupes de formulaires
    └── organisms/       # Sidebar, topbar, modales, vues
```

## Données

Les données sont séparées de l'outil : elles vivent dans des fichiers JSON locaux, lus et écrits par `server.js`.

Ce dossier `data/` n'est **pas** suivi par Git (voir `.gitignore`) : seul l'outil est versionné. Au premier lancement, si `data/` est vide, un jeu de données de démonstration est généré automatiquement.

Le JSON ne supporte pas les commentaires : la documentation des champs vit ici plutôt que dans les fichiers eux-mêmes.

### `data/consultants.json`

Tableau de collaborateurs.

| Champ | Type | Description |
|---|---|---|
| `id` | string | Identifiant unique généré à la création, sert de clé de référence (ex: dans `consultantId` côté prestations). |
| `name` | string | Prénom et nom. |
| `role` | string | Intitulé de poste / expertise (ex: "Lead Développeuse"). |
| `dateEntree` | string (`YYYY-MM-DD`) | Date d'entrée dans l'entreprise. Obligatoire — sert à ne compter le consultant dans les stats (effectif, masse salariale) qu'à partir de ce mois-là. |
| `dateSortie` | string (`YYYY-MM-DD`) | Date de sortie de l'entreprise (optionnel, vide si toujours en poste). Le consultant sort des stats après ce mois-là. |
| `coutComplet` | number | Coût employeur complet de base, en €/jour travaillé (optionnel). Donnée interne, sert au calcul de marge. |
| `coutCompletRevisions` | array de `{ date, coutComplet }` | Historique des révisions du coût complet (optionnel) : à partir de chaque `date`, le nouveau `coutComplet` s'applique. La saisie peut se faire avant ou après la date d'effet. Chaque section de l'app (Gantt, Statistiques — masse salariale, tarif cible, marge) utilise la valeur applicable à la période qu'elle affiche, pas systématiquement la valeur du jour. |
| `absences` | array de `{ startDate, endDate, period? }` | Périodes "non travaillées" (optionnel) : `startDate`/`endDate` inclusifs (égales pour un seul jour), `period` optionnel (`matin` ou `apres-midi`, uniquement quand `startDate === endDate`) pour une demi-journée — absent = journée(s) complète(s). Saisie manuelle par le manager. Volontairement sans raison/type (congé, maladie…) : seul le fait "non travaillé" compte. Réduit le CA des missions (régie) de ce consultant sur les jours concernés (`periodData()`, voir `prestations.json` ci-dessous) — sans effet sur un forfait (prix fixé à l'avance) ni sur un projet interne (pas de CA). Si une absence individuelle et une pause de mission (`missionEvents` type `pause`) tombent sur le même jour, la perte de CA n'est comptée qu'une fois (pas de cumul). Voir [decisions/jours-travailles-ca/](decisions/jours-travailles-ca/). |

Tant que `dateEntree` est dans le futur, un badge "Arrive le…" s'affiche à côté du consultant (sidebar + Gantt). Si `dateSortie` est renseignée, un badge "Sortie le…" (ou "Sorti(e) le…" une fois la date passée) s'affiche de la même façon.

### `data/commerciaux.json`

Tableau de commerciaux (Business Developers), géré depuis la sidebar (section "Commerciaux", Manager uniquement).

| Champ | Type | Description |
|---|---|---|
| `id` | string | Identifiant unique généré à la création, sert de clé de référence (`commercialId` côté opportunités/prestations, et de profil dans le panneau de lancement). |
| `name` | string | Prénom et nom. |
| `clients` | array de string | Portefeuille client (optionnel) : noms de client tels que saisis dans le champ `client` des opportunités/prestations (comparaison insensible à la casse/espaces, voir `commercialOwnsClient()`). Sert à pré-remplir automatiquement le "commercial attaché" d'une opportunité/prestation quand le client correspond, et à restreindre l'affichage (Gantt/Vue liste/Statistiques en Vue clients) quand ce commercial est le profil connecté. |

### `data/prestations.json`

Tableau de missions/prestations, chacune rattachée à un consultant.

| Champ | Type | Description |
|---|---|---|
| `id` | string | Identifiant unique généré à la création. |
| `consultantId` | string | Référence vers `id` dans `consultants.json`. |
| `client` | string | Nom du client final. |
| `clientService` | string | Service/pôle chez le client (optionnel). |
| `nature` | string | `mission` (régie), `forfait` ou `projet_interne`. Change la façon dont `periodData()` calcule le CA : une mission est facturée au temps réellement travaillé (TJM × jours, réduits par les pauses/absences), un forfait a un prix fixé à l'avance (`prixForfait`, jamais réduit), un projet interne ne contribue jamais au CA (c'est un investissement, pas une vente). **Réglage d'entité** (voir `commercialId` ci-dessous) : propagé à tous les enregistrements qui partagent `client`+`clientService` via "Réglages de la prestation" dans "Suivre la demande" — plus modifiable directement dans la modale Prestation d'un consultant. |
| `titre` | string | Intitulé du profil/poste occupé sur cette mission (optionnel). Repris automatiquement de l'opportunité d'origine si une candidature est gagnée, comme le TJM estimé. |
| `startDate` | string (`YYYY-MM-DD`) | Date de début de la prestation. |
| `endDate` | string (`YYYY-MM-DD`) | Date de fin prévue initialement. |
| `missionEvents` | array de `{ id, type, date, resumeDate?, scope? }` | Historique des modifications de la mission : `type` = `prolongation` (nouvelle date de fin, `date` > `endDate`), `pause` (mission arrêtée temporairement, `resumeDate` optionnelle si la reprise n'est pas encore connue ; `scope: 'consultant'` = pause de ce seul consultant, posée depuis sa carte de suivi ou sa fiche — sans `scope`, pause commune à toute la prestation, gérée dans « Réglages de la prestation » et propagée à chaque consultant) ou `sortie_anticipee` (`date` < `endDate`). Plusieurs entrées possibles dans le temps (ex : prolongée une 1re fois, puis une 2e) — la plus récente entrée `prolongation`/`sortie_anticipee` fait foi pour la fin effective (`effectiveEnd()`) ; une `pause` n'affecte pas la fin, seulement le statut (`en_pause`) pendant sa fenêtre. **Le Gantt et le statut lisent cet historique. Les Statistiques réduisent désormais le CA d'une mission sur les jours couverts par une pause (voir `absences` ci-dessous pour la règle de non-cumul avec une absence individuelle) ; l'occupation continue de considérer une prestation en pause comme normalement active.** `prolongation`/`sortie_anticipee` restent propres à chaque consultant (modale Prestation)  ; une `pause` peut être **commune** (sans `scope` : décision côté client pour toute la prestation, propagée via "Réglages de la prestation", en lecture seule dans la modale Prestation) ou **individuelle** (`scope: 'consultant'`, posée depuis la carte de suivi ou la fiche du consultant, supprimable dans sa fiche) — décision du 2026-12-10, voir decisions/refonte-modale-opportunite/. |
| `tjm` | number | TJM (taux journalier moyen) initial, en €/jour. Uniquement pour une prestation `nature: 'mission'`. |
| `fte` | number | Taux d'occupation, de 1 à 5 (5 = temps plein, ex: 4 = 4 jours/5). |
| `tjmRevisions` | array de `{ date, tjm?, fte? }` | Historique des révisions de TJM et/ou taux d'occupation : à chaque `date`, le(s) champ(s) renseigné(s) (`tjm` et/ou `fte` — au moins un des deux) s'applique(nt) à partir de cette date. **Le TJM est utilisé partout dans les calculs (`currentTjm()`) ; le taux d'occupation révisé n'est affiché que dans la modale Prestation elle-même — le Gantt et les Statistiques continuent de lire `fte` à plat sur la prestation, pas l'historique.** Uniquement pour une mission — un forfait a un prix fixé une fois, pas révisé dans le temps. |
| `prixForfait` | number | Prix total convenu à l'avance, en €, pour l'ensemble de la prestation. Uniquement pour une prestation `nature: 'forfait'`. Contrairement au TJM d'une mission, ce prix n'est jamais réduit par une pause ou une absence individuelle — il est proratisé sur la durée totale de la prestation pour les besoins d'affichage par période dans les Statistiques (`periodData()`). |
| `notes` | string | Notes libres (contacts, informations utiles). |
| `opportuniteId` | string | Référence vers `id` dans `opportunites.json` (optionnel) : renseigné automatiquement quand la prestation naît d'une candidature gagnée, pour retrouver l'opportunité d'origine depuis la prestation. |
| `limiteUOAn` | number | Limite d'unités d'œuvre (jours) par an imposée par le client (optionnel, ex : 210/216/218 — vide si le client n'impose pas de limite). Repris automatiquement de l'opportunité d'origine si une candidature est gagnée, comme le TJM estimé. Non encore utilisé dans les calculs de CA/Statistiques — voir [decisions/jours-travailles-ca/](decisions/jours-travailles-ca/). **Réglage d'entité**, comme `nature` ci-dessus. |
| `commercialId` | string | Référence vers `id` dans `commerciaux.json` (optionnel) : commercial attaché à cette prestation. Pré-rempli automatiquement si `client` correspond au portefeuille d'un commercial (`commercialOwnsClient()`), repris de l'opportunité d'origine si une candidature est gagnée. **Réglage d'entité** : modifiable uniquement via "Réglages de la prestation" (propagé à tous les consultants staffés sur la même entité `client`+`clientService`), pas dans la modale Prestation d'un consultant. |

Pas de champ `status` : une prestation est toujours "En cours", "En pause" ou "Terminée", calculé à l'affichage à partir de `endDate`/`missionEvents` comparés à la date du jour — jamais stocké, donc jamais désynchronisé de la réalité.

### `data/opportunites.json`

Tableau des besoins client détectés (pipeline avant mission), indépendants de tout consultant précis — un besoin peut avoir plusieurs candidats en parallèle (voir `candidatures.json`).

| Champ | Type | Description |
|---|---|---|
| `id` | string | Identifiant unique généré à la création. |
| `client` | string | Nom du client. |
| `clientService` | string | Service/pôle chez le client (optionnel). |
| `titre` | string | Intitulé du poste/besoin (optionnel). |
| `createdAt` | string (`YYYY-MM-DD`) | Date de création, réglée automatiquement une seule fois — jamais modifiable ensuite, y compris en édition. |
| `receivedAt` | string (`YYYY-MM-DDTHH:MM`, heure locale) | Date et heure de **réception** de la demande client — distincte de `createdAt` (date de saisie dans SQUADRA). Obligatoire à la création ; absente des opportunités saisies avant l'ajout de ce champ. Point de départ de l'indicateur de réactivité des Statistiques (réception → 1er envoi de CV/book, objectif < 4 h calendaires, idéal ≤ 1 h 30 — voir `decisions/indicateurs-commerciaux/`). |
| `startDate` / `endDate` | string (`YYYY-MM-DD`) | Dates de mission prévisionnelles (optionnelles, indépendantes l'une de l'autre). Si les deux sont renseignées : reprises automatiquement dans la prestation si une candidature est gagnée, et utilisées pour tracer une barre "pipeline" dans le Gantt et dans le graphique "CA en négociation" des Statistiques, tant que le besoin reste `ouvert`. |
| `nature` | string | `mission` (régie), `forfait` ou `projet_interne` (optionnel — pas toujours connue dès la détection). |
| `tjm` | number | TJM estimé, en €/jour (optionnel). Avec `startDate`/`endDate`, sert à estimer le "CA en négociation" dans les Statistiques. |
| `fte` | number | Taux d'occupation estimé, de 3 à 5 (optionnel). |
| `limiteUOAn` | number | Limite d'unités d'œuvre (jours) par an imposée par le client (optionnel, ex : 210/216/218 — vide si le client n'impose pas de limite). Repris automatiquement sur la prestation si une candidature est gagnée, comme le TJM estimé. |
| `status` | string | `ouvert` (en cours), `pourvu` (une candidature a gagné) ou `abandonne`. |
| `commercialId` | string | Référence vers `id` dans `commerciaux.json` (optionnel) : commercial attaché à cette opportunité. Pré-rempli automatiquement si `client` correspond au portefeuille d'un commercial (`commercialOwnsClient()`), modifiable à la main. Verrouillé sur lui-même si le profil connecté est ce commercial. |

### `data/candidatures.json`

Tableau des candidatures : une ligne par couple (opportunité, consultant candidat).

| Champ | Type | Description |
|---|---|---|
| `id` | string | Identifiant unique généré à la création. |
| `opportuniteId` | string | Référence vers `id` dans `opportunites.json`. |
| `consultantId` | string | Référence vers `id` dans `consultants.json`. |
| `status` | string | `en_attente`, `gagnee` ou `perdue`. |
| `prestationId` | string | Référence vers `id` dans `prestations.json` (renseigné seulement quand `status` passe à `gagnee`). |
| `bookPushes` | array de `{ id, date, time }` | Journal des envois de CV/book au client (append-only, plusieurs envois le même jour possibles). `time` (`HH:MM`) est obligatoire pour tout nouvel envoi ; absent des envois saisis avant l'ajout de ce champ, qui sont alors exclus de l'indicateur de réactivité. |
| `soutenances` | array de `{ id, date, resultat, requestedAt, decidedAt }` | Journal des soutenances ; `date` = jour de l'entretien ; `resultat` : `en_attente`, `validee` ou `refusee` ; `requestedAt` (`YYYY-MM-DD`) = jour où le client a demandé la soutenance ; `decidedAt` = jour où il a rendu son résultat. Ces deux dates sont absentes des soutenances saisies avant leur ajout (exclues du délai de réponse client, voir INDICATEURS.md). |
| `refusedAt` | string (`YYYY-MM-DD`) | Jour où le client a refusé le candidat (saisi avec « Perdue »). Retiré si la candidature est remise en attente. |

Pour utiliser le projet sur une autre machine avec ses propres données, il suffit de copier tout le dossier du projet (y compris `data/`) — aucune installation autre que Node.js n'est nécessaire.
