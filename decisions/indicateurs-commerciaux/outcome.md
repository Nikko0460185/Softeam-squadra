# Outcome — Indicateurs commerciaux dans les Statistiques

Rôle de ce fichier : ce qui a été livré, une fois les décisions passées à l'exécution. Voir [evidence.md](evidence.md) et [options.md](options.md) pour le constat et les alternatives pesées.

## Ce qui a été fait (2026-12-10) — étape 1

**Modèle de données**
- `data/opportunites.json` : nouveau champ `receivedAt` (`YYYY-MM-DDTHH:MM`, heure locale) — réception de la demande, distincte de `createdAt` (saisie). Obligatoire à la création, facultatif en édition pour les opportunités antérieures.
- `data/candidatures.json` : `bookPushes[].time` (`HH:MM`) — obligatoire pour tout nouvel envoi de CV/book.

**Saisie** ([index.html](../../index.html), [main.js](../../main.js))
- Modale Opportunité : champ « Demande reçue le » (`datetime-local`) en tête des modalités ; refus d'une date future.
- Envois de CV/book : champ heure à côté de la date ; affichage « JJ/MM/AAAA à HH:MM ».

**Statistiques** — nouvelle section « Performance commerciale » (`buildCommercialPerformance()`), juste sous la bande d'indicateurs, sur 12 mois glissants, avec les mêmes filtres que le reste (consultant sélectionné, portefeuille du commercial connecté) :
- Réactivité réception → 1er envoi, en heures calendaires : part ≤ 1 h 30 / 1 h 30–4 h / > 4 h, part dans l'objectif, délai médian ; demandes non mesurables (sans heure de réception ou d'envoi) comptées à part, jamais estimées.
- Demandes en retard : opportunités ouvertes sans aucun envoi plus de 4 h après réception.
- Entonnoir : demandes → CV/book envoyé → soutenance → gagnées (taux par étape), réussite en soutenance, taux de gain sur affaires closes.
- Intercontrat à venir : missions en cours finissant dans les 90 jours, état couvert / en cours de placement / sans solution.

**Données de démo** (`seedDemo()`) : heures de réception et d'envoi ajoutées (un cas par tranche + une demande Orange en retard), pour illustrer la section sur une installation neuve. Les données existantes ne sont pas modifiées.

**Documentation** — `README.md` mis à jour (`receivedAt`, `bookPushes[].time`).

## Vérification

- `node --check main.js` : syntaxe valide.
- `fmtHeures()` testée hors navigateur sur 8 valeurs (30 min → 2 j 16 h).
- **Non vérifié dans le navigateur** au moment de l'écrit : rendu de la section, saisie des nouveaux champs, calculs sur données réelles.

## Ce qui a été fait (2026-12-10, suite) — référentiel SLA / KPI / XLA

- **`INDICATEURS.md`** créé à la racine : une fiche par indicateur (famille, définition, calcul, seuil/cible, fenêtre, données).
- **Statistiques** : la section devient « Indicateurs » (`buildIndicateurs()`, ex-`buildCommercialPerformance()`), en trois groupes étiquetés SLA / KPI / XLA (`.ind-tag`, styles/organisms/stats.css).
  - SLA : réactivité, demandes en retard, **taux d'intercontrat** (année civile, objectif 0, tolérance ≤ 3 %, projets internes et pauses client comptés en intercontrat, absences retirées), intercontrat à venir.
  - KPI : opportunités par mois (graphique des pics + totaux annuels), commerciaux les plus actifs (nombre d'opportunités), clients les plus actifs, missions, durée moyenne (prévue / réelle / renouvelées / jamais renouvelées), nature des profils, entonnoir.
  - XLA (sans notes) : renouvellement, sortie anticipée, clients récurrents, intercontrat vécu.
- Vérification : `node --check` OK ; calcul exécuté hors navigateur sur les données de démo (`seedDemo()`) dans un bac à sable — valeurs conformes aux cas construits (réactivité 60 %, médiane 3 h 10 ; entonnoir 6 → 5 → 4 → 1 ; pic en novembre). **Rendu visuel non vérifié dans le navigateur.**

## Reste à faire (étapes suivantes de la décision)

- Étape 2 : motif de perte (liste fermée à définir).
- Plus tard : pipeline pondéré, origine de l'opportunité, date de décision client.
