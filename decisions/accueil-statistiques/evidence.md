# Evidence — Accueil et indicateurs harmonisés

Rôle de ce fichier : ancrer la décision dans la réalité. Pas de solution ici, juste ce qu'on sait vraiment.

## Constat (code, vérifié le 2026-12-10)

- Trois endroits affichaient des indicateurs choisis séparément :
  - **Suivi d'opportunité** : Réactivité (SLA), Envois de CV/book, Soutenances, Délai de réponse client. Pensé à partir du référentiel INDICATEURS.md.
  - **Suivi de prestation** : reste de l'ancien écran (Nature & statut, Durée, Délai de réponse, Staffing, CA), en partie en doublon avec la colonne « La prestation » et l'en-tête. Doublons retirés le même jour, il restait Délai de réponse client et CA.
  - **Statistiques** : SLA, KPI et XLA complets (`buildIndicateurs()`), sous les indicateurs financiers du trimestre.
- L'application s'ouvrait sur la Timeline Gantt : un planning, pas une réponse à « où en est-on ? ».
- Les données nécessaires à une synthèse existent déjà : missions en cours et fins (`effectiveEnd()`), relais (même règle que l'intercontrat à venir), CA mensuel (`caAtDate()`), demandes en retard, candidats sans réponse (`bookPushes`, `soutenances`, `refusedAt`), opportunités sans `receivedAt`.

## Verbatims (conversation du 2026-12-10)

> « j'ai l'impression que les indicateurs des opportunités sont meilleurs que ceux des prestations et encore différents de statistiques. or dans statistiques il y a aussi des indicateurs pertinents. »

> « je me demande de manière plus globale si la première page de l'application ne devrait pas être statistiques avec un texte simple en introduction comme un texte en style hero "bonjour, vous avez actuellement X consultants en mission, le/les prochains à sortir de leur truc et truc dans X jours et X jours. le CA est en progression / stable / baisse depuis le dernier mois" »

## Validation

- Maquette HTML (artifact « Accueil SQUADRA », 2026-12-10) : « oui c'est bien ».
