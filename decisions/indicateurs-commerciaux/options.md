# Options — Indicateurs commerciaux dans les Statistiques

Rôle de ce fichier : structurer la décision. A-t-on vraiment pesé les alternatives ? Voir [evidence.md](evidence.md) pour ce qu'on sait du problème.

## Option 0 — Ne rien construire

Garder les Statistiques financières telles quelles ; les délais restent consultables dossier par dossier dans « Suivre la demande ».

- **Pour** : zéro effort, zéro risque sur les calculs existants.
- **Contre** : aucune vue d'ensemble de la réactivité ni de l'efficacité commerciale ; impossible de savoir si l'équipe s'améliore, ni où elle perd des affaires.

## Option 1 — Réactivité (sans nouvelle saisie)

- **Délai de positionnement** : création de l'opportunité → 1er CV envoyé (`createdAt` → premier `bookPushes[].date`). Seul délai qui dépend entièrement de l'équipe.
- Délais existants **agrégés** sur la période : envoi → soutenance, soutenance → démarrage (moyenne et médiane).
- **Cycle complet** : création de l'opportunité → démarrage de la prestation.
- **Opportunités dormantes** : ouvertes depuis plus de N jours sans aucun CV envoyé (alerte, pas une moyenne).

- **Pour** : répond directement au verbatim ; réutilise la logique de `computeDelaiReponse()`.
- **Contre** : biais possible si `createdAt` ≠ date de réception (hypothèse 1).

## Option 2 — Conversion (sans nouvelle saisie)

- **Entonnoir** : opportunités → avec ≥ 1 CV envoyé → avec soutenance → gagnées, avec le taux de passage à chaque étape.
- **Taux de réussite en soutenance** (validées / soutenances) et **taux de gain** (gagnées / (gagnées + perdues)).
- **Effort par gain** : nombre moyen de CV envoyés par opportunité gagnée.
- Ventilations par commercial, client, nature, consultant.

- **Pour** : répond à « performance en conversion » ; toutes les données existent.
- **Contre** : peu significatif sur de petits volumes — afficher les effectifs à côté des taux.

## Option 3 — Pipeline pondéré

CA potentiel des opportunités ouvertes × probabilité de gain selon l'étape atteinte, probabilités issues des taux de l'Option 2.

- **Pour** : prévision plus réaliste que le CA pipeline brut actuel.
- **Contre** : dépend de l'Option 2 et d'un historique suffisant ; à faire après.

## Option 4 — Risque de staffing (sans nouvelle saisie)

- **Intercontrat à venir** : consultants dont la mission finit dans 30 / 60 / 90 jours sans candidature en cours.
- **Délai de re-staffing** : jours entre la fin d'une mission et le début de la suivante.

- **Pour** : anticipe la perte de CA la plus coûteuse (un consultant sans mission).
- **Contre** : règle « couvert / non couvert » à préciser (evidence.md, inconnues).

## Option 5 — Nouvelles saisies

- **Motif de perte** sur une candidature perdue / opportunité abandonnée (liste fermée).
- **Date de décision du client** sur une soutenance.
- **Date de réception du besoin** sur l'opportunité (si différente de la saisie).
- **Origine de l'opportunité** (client existant, réseau, appel d'offres…).

- **Pour** : le motif de perte est le seul moyen de savoir *pourquoi* on perd.
- **Contre** : saisie supplémentaire pour l'équipe ; nouveaux champs, UI et README à mettre à jour.

## Décision retenue

Décidé le 2026-12-10 (accord de l'utilisateur sur la recommandation) :

1. **D'abord, sans nouvelle saisie** : Option 2 (entonnoir de conversion + taux), Option 1 restreinte au **délai de positionnement + opportunités dormantes**, Option 4 restreinte à l'**intercontrat à venir**.
2. **Ensuite** : Option 5 restreinte au **motif de perte**.
3. **Plus tard** : Option 3 (pipeline pondéré), le reste de l'Option 1 et de l'Option 5, une fois les premiers indicateurs éprouvés.

Restent à trancher avant implémentation : seuil « dormante », horizons d'intercontrat, règle « couvert », liste des motifs de perte (voir evidence.md).

### Révision du 2026-12-10 (suite) — réactivité mesurée en heures

Précisions de l'utilisateur (evidence.md) : l'objectif est **réception de la demande → envoi du CV/book < 4 h, idéalement 1 h 30**. Conséquences sur la décision :

- L'Option 1 change de nature : le « délai de positionnement » se mesure depuis la **réception** (pas la saisie) et **en heures**. Il passe donc avant le reste et entraîne une partie de l'Option 5 dès l'étape 1 :
  - nouveau champ **date + heure de réception** sur l'opportunité (`receivedAt`, distinct de `createdAt`) ;
  - **heure** ajoutée à chaque envoi de CV/book (`bookPushes[].date` → date + heure).
- Indicateurs de réactivité retenus : **part des demandes traitées en ≤ 1 h 30 / ≤ 4 h / > 4 h**, délai médian, et **alerte** sur les opportunités ouvertes sans envoi plus de 4 h après réception (remplace la notion de « dormante » en jours).
- Les objectifs propres au commercial (délai de saisie) ne sont **pas** suivis dans SQUADRA.
- Règle « couvert » tranchée : 3 états — couvert / en cours de placement (candidature en attente) / sans solution.
- Tranchés ensuite (2026-12-10) : délai en **heures calendaires** (week-end et nuits comptent) ; intercontrat = **une seule liste**, consultants dont la mission se termine **dans les 3 mois**.
- Les opportunités saisies avant l'ajout de `receivedAt` n'ont pas d'heure de réception : elles sont exclues de l'indicateur (pas de valeur inventée).

### Révision du 2026-12-10 (suite) — référentiel SLA / KPI / XLA

Décidé avec l'utilisateur :
- **Référentiel** : fichier `INDICATEURS.md` à la racine (une fiche par indicateur : famille, définition, calcul, seuil/cible, données) + **étiquette SLA / KPI / XLA** sur chaque carte des Statistiques, cartes regroupées par famille.
- **SLA** : réactivité (< 4 h, idéal 1 h 30) ; **intercontrat** (objectif 0, tolérance ≤ 3 % par an).
- **KPI** : nombre d'opportunités (par mois / an, graphique des pics de demande, classement des commerciaux par nombre d'opportunités) ; nombre de missions ; clients les plus actifs ; durée moyenne des missions (prévue / réelle avec renouvellements / sans renouvellement) ; nature des profils ; taux de l'entonnoir.
- **XLA, sans notes** (« ce n'est pas le lieu ») — mesurés par les comportements : taux de renouvellement, taux de sortie anticipée, fidélité client, intercontrat vécu par consultant.
- Option « notes de satisfaction en fin de mission » : **écartée**.

## Comparaison rapide

| Option | Effort | Nouvelle saisie | Répond au verbatim | Priorité |
|---|---|---|---|---|
| 0 — Rien | Nul | Non | Non | — |
| 1 — Réactivité | Faible/Moyen | Non | Oui (réactivité) | 1 (partielle) |
| 2 — Conversion | Moyen | Non | Oui (conversion) | 1 |
| 3 — Pipeline pondéré | Moyen | Non | Indirectement | 3 |
| 4 — Risque de staffing | Faible/Moyen | Non | Complément | 1 (partielle) |
| 5 — Nouvelles saisies | Moyen/Élevé | Oui | Complément (le « pourquoi ») | 2 (motif de perte) |
