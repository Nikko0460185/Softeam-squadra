# Evidence — Indicateurs commerciaux dans les Statistiques (réactivité, conversion, risque)

Rôle de ce fichier : ancrer la décision dans la réalité. Pas de solution ici, juste ce qu'on sait vraiment.

## Constat technique (code, vérifié le 2026-12-10)

- La vue Statistiques mesure aujourd'hui surtout **l'argent et le staffing** : CA (prévisionnel vs accumulé, évolution, répartition par client), TJM moyen, taux d'occupation, staffing prévisionnel vs réel, échéances à 90 jours. Aucun indicateur de vitesse ni de conversion commerciale.
- Les délais de réponse existent déjà, mais **seulement dossier par dossier** dans « Suivre la demande » : `computeGroupDelaiReponse()` ([main.js](../../main.js), ~l. 3910) et `computeDelaiReponse()` (~l. 4460) calculent la moyenne envoi → soutenance et soutenance → démarrage pour **une** opportunité / un groupe de prestations. Rien n'est agrégé sur une période, ni transformé en taux.
- Données disponibles sans nouvelle saisie :
  - **Opportunité** : `createdAt`, `status` (`ouvert` | `pourvu` | `abandonne`), `client`, `clientService`, commercial attaché, `nature`, `startDate`/`endDate`, TJM et taux d'occupation estimés.
  - **Candidature** (un consultant sur une opportunité) : `opportuniteId`, `consultantId`, `status` (`en_attente` | `gagnee` | `perdue`), `bookPushes[{date}]` (envois de CV/book), `soutenances[{date, resultat}]` (`en_attente` | `validee` | `refusee`), `prestationId` quand elle est gagnée.
  - **Prestation** : dates, TJM / prix forfait, `nature`, lien vers la candidature gagnée donc vers l'opportunité d'origine.
- Données **absentes** : motif de perte, date de décision du client (une soutenance a un résultat mais pas de date de réponse), date de réception réelle du besoin, origine de l'opportunité.

## Verbatims (conversation du 2026-12-10)

> "dans les stats, je pense qu'on ne mesure pas assez les bonnes infos."

> "on mesure les délais de réponse entre date d'entrée de l'opportunité, la date d'envoi du CV et la date de soutenance mais du coup on ne fait pas de taux de réactivité, de performance en conversion."

> "et sûrement qu'on oublie [des choses]. que proposerais-tu ?"

### Précisions du 2026-12-10 (suite) — l'objectif de réactivité est en heures

> "l'objectif est de répondre en 4h. réception de la demande (≠ de la date de saisie dans Squadra) [→] envoi du CV ou du BOOK doit être inférieur à 4h. idéalement en 1h30"

> "après le commercial a ses objectifs mais on ne les trace pas ici."

> (consultant en fin de mission avec une candidature en attente) → « en cours de placement » : 3 états couvert / en cours de placement / sans solution.

Conséquences vérifiées dans le code :
- L'opportunité n'a **pas de date de réception** : `createdAt` est la date de saisie (et c'est une date seule, sans heure).
- `bookPushes[].date` est une **date seule**, sans heure.
- → Le délai réception → envoi en heures **n'est pas calculable aujourd'hui**. Il faut deux nouvelles saisies : date + heure de réception sur l'opportunité, heure sur chaque envoi de CV/book.
- L'hypothèse 1 ci-dessous est confirmée par l'utilisateur : la date de saisie ne vaut pas date de réception.

### Précisions du 2026-12-10 (suite) — familles SLA / KPI / XLA

> "cet indicateur est un SLA. il y en a d'autres dans ce que nous avons créé, tu peux les ranger ainsi dans les données du projet. il nous faut aussi les KPI et les XLA"

> (référentiel) "Un fichier INDICATEURS.md et des étiquettes dans les Statistiques → oui"

> (XLA) "pas de notes, ce n'est pas le lieu." Exemples donnés : "Nombre d'opportunités, Nombre de missions, Les commerciaux les plus actifs, les clients les plus actifs, les durées moyennes avec et sans renouvellements, la nature des profils"

> (XLA mesurés par les comportements : renouvellement, sortie anticipée, fidélité client, intercontrat vécu) → "oui"

> (commercial le plus actif) "le nombre d'opportunités par mois / an et avec un graphique pour montrer les pics de période de demandes"

> (intercontrat) "l'objectif 0, pas plus de 3 % par an."

Constat technique (vérifié le 2026-12-10) : les renouvellements et sorties anticipées sont déjà enregistrés (`prestations[].missionEvents`, types `prolongation` et `sortie_anticipee`, fin initiale = `endDate`) ; titre de profil (`titre`), `nature`, `client` et `commercialId` existent sur missions et opportunités. `titre` est un texte libre (« PO » ≠ « Product Owner »).

## Hypothèses non vérifiées

1. `createdAt` est la date de **saisie** dans SQUADRA, pas forcément la date de **réception** du besoin client. Si la saisie est tardive, le délai de positionnement (création → 1er CV) sera sous-estimé.
2. Le délai le plus parlant pour piloter la réactivité est celui qui dépend de l'équipe (création → 1er CV envoyé), pas ceux qui dépendent du client (envoi → soutenance, décision).
3. Les taux de conversion historiques peuvent servir à pondérer le pipeline (probabilité de gain selon l'étape atteinte), plutôt que des pourcentages fixés à la main.
4. Tant que `data/` est en démo (`seedDemo()`), les taux calculés n'ont pas de valeur de pilotage — seulement de vérification du calcul. Non vérifié ici (règle projet : ne pas lire `data/*.json` une fois rempli de vraies données).

## Ce qu'on ne sait pas encore

- ~~Seuil d'une opportunité « dormante »~~ → remplacé par l'objectif réception → envoi < 4 h (idéal 1 h 30), voir ci-dessus.
- ~~Heures calendaires ou ouvrées ?~~ → **calendaires**, tranché le 2026-12-10 : « vendredi 17 h → lundi 9 h » = 64 h, « donc l'objectif est raté ».
- ~~Horizons d'intercontrat~~ → **une seule liste, 3 mois avant la date de sortie** (2026-12-10).
- Que compter pour une opportunité avec plusieurs envois : le **premier** envoi (réactivité) — probable, à confirmer.
- Période de référence des taux (mois, trimestre, année glissante ?) — probablement la même que le sélecteur de période existant des Statistiques.
- Pour l'intercontrat à venir : horizons voulus (30 / 60 / 90 jours ?) et si une candidature `en_attente` suffit à considérer le consultant « couvert ».
- Liste fermée de motifs de perte à proposer (prix, profil, délai, internalisation, autre ?) — à définir avec l'utilisateur avant l'étape 2.
